import type { MessagePart } from "@bibubots/shared";
import { importBotFiles } from "../services/bot-files.js";
import { textOf } from "../services/serialize.js";
import { berlinTime, errorMessage, shortRef, truncate } from "../util.js";
import { fail, mainConversation, ok, type Handler } from "./tool-ctx.js";
import { UI_HANDLERS } from "./ui-tools.js";

/** Chat tools: send_message (reply, optionally with files), chat_react, chat_send (other chats / bots), chat_history. */
export const CHAT_HANDLERS: Record<string, Handler> = {
  ...UI_HANDLERS,
  async send_message(ctx, i: { text: string; replyTo?: string; files?: string[] }) {
    const conversationId = await mainConversation(ctx);
    if (!conversationId || ctx.b.taskId) return fail("send_message gibt es nur im Chat. Für andere Chats nimm chat_send.");
    let extra: MessagePart[] = [];
    if (i.files?.length) {
      try {
        extra = await importBotFiles(ctx.core, ctx.bot, i.files);
      } catch (e) {
        return fail(`Anhang: ${errorMessage(e)} Nichts gesendet.`);
      }
    }
    if (!i.text.trim() && !extra.length) return fail("Leere Nachricht: schick Text, Dateien oder gar nichts.");
    const res = await ctx.core.orchestrator.sendMessage({
      userId: ctx.b.userId,
      botId: ctx.bot.id,
      sessionKey: ctx.b.sessionKey,
      conversationId,
      text: i.text,
      ...(i.replyTo ? { replyTo: i.replyTo } : {}),
      extra,
    });
    const files = extra.length ? ` Mit ${extra.length === 1 ? "1 Datei" : `${extra.length} Dateien`}.` : "";
    return ok(`Gesendet (${shortRef(res.messageId)}).${files}${res.note}`);
  },

  async chat_react(ctx, i: { messageId: string; emoji: string }) {
    const here = await mainConversation(ctx);
    const msg = i.messageId.startsWith("msg_")
      ? await ctx.core.chat.messageRow(i.messageId)
      : here
        ? await ctx.core.chat.resolveMessageRef(here, i.messageId)
        : null;
    const conv = msg ? await ctx.core.chat.conversationById(msg.conversationId) : undefined;
    if (!msg || !conv || conv.userId !== ctx.b.userId || !(await ctx.core.chat.isBotMember(conv.id, ctx.bot.id))) {
      return fail("Nachricht nicht gefunden.");
    }
    await ctx.core.chat.toggleReaction(msg, { kind: "bot", id: ctx.bot.id }, i.emoji, ctx.b.userId);
    return ok(`Reaktion ${i.emoji} gesetzt.`);
  },

  async chat_send(ctx, i: { to: { kind: "bot" | "conversation"; id: string }; text: string; replyToId?: string }) {
    let conv;
    if (i.to.kind === "bot") {
      if (i.to.id === ctx.bot.id) return fail("Du kannst dir nicht selbst schreiben.");
      const target = await ctx.core.bots.get(ctx.b.userId, i.to.id).catch(() => null);
      if (!target) return fail("Bot nicht gefunden.");
      conv = await ctx.core.chat.directConversation(target.id);
      if (!conv) return fail("Der Bot hat keinen Chat.");
    } else {
      conv = await ctx.core.chat.conversationById(i.to.id);
      if (!conv || conv.userId !== ctx.b.userId || conv.deletedAt) return fail("Chat nicht gefunden.");
      if (!(await ctx.core.chat.isBotMember(conv.id, ctx.bot.id))) return fail("Du bist in diesem Chat kein Mitglied.");
    }
    let replyToId: string | null = null;
    if (i.replyToId) {
      const target = await ctx.core.chat.resolveMessageRef(conv.id, i.replyToId);
      if (!target) return fail(`Nachricht ${i.replyToId} zum Zitieren nicht gefunden (nur Nachrichten aus diesem Chat).`);
      replyToId = target.id;
    }
    const msg = await ctx.core.chat.createMessage({
      conversationId: conv.id,
      userId: ctx.b.userId,
      author: { kind: "bot", id: ctx.bot.id },
      replyToId,
      parts: [{ type: "text", text: i.text }],
    });
    const woken = await ctx.core.orchestrator.onNewMessage(conv, msg);
    const note = i.to.kind === "bot" && woken.length === 0 ? " (Schutz vor Endlosschleifen: der Empfänger wird gerade nicht geweckt.)" : "";
    return ok(`Gesendet (${shortRef(msg.id)}).${note}`);
  },

  async chat_history(ctx, i: { conversationId?: string; limit: number; before?: string }) {
    const convId = i.conversationId ?? (await mainConversation(ctx));
    if (!convId) return fail("Kein Chat.");
    const conv = await ctx.core.chat.conversationById(convId);
    if (!conv || conv.userId !== ctx.b.userId || !(await ctx.core.chat.isBotMember(conv.id, ctx.bot.id))) return fail("Chat nicht gefunden.");
    const rows = await ctx.core.chat.recentMessages(conv.id, 200);
    const filtered = (i.before ? rows.filter((r) => r.id < i.before!) : rows).slice(-i.limit);
    const names = new Map((await ctx.core.bots.list(ctx.b.userId)).map((b) => [b.id, b.name]));
    const lines = filtered.map((r) => {
      const who = r.authorKind === "user" ? "Person" : r.authorKind === "bot" ? `${names.get(r.authorId ?? "") ?? "Bot"}` : "System";
      const quote = r.replyToId ? ` (Antwort auf ${shortRef(r.replyToId)})` : "";
      return `[${shortRef(r.id)} · ${berlinTime(r.createdAt)}] ${who}${quote}: ${truncate(textOf(r.parts as MessagePart[]) || "(ohne Text)", 1500)}`;
    });
    return ok(lines.join("\n") || "Keine Nachrichten.");
  },

};
