import { applyUiOps, UiBlock, uiActions, type MessagePart, type UiOp, type UiPart } from "@bibubots/shared";
import { z } from "zod";
import { rewriteParts } from "../services/ui-actions.js";
import { shortRef } from "../util.js";
import { fail, mainConversation, ok, type Handler } from "./tool-ctx.js";

const Blocks = z.array(UiBlock).min(1).max(20);

/** Validate model-written blocks; errors are written for the bot. */
function checkBlocks(raw: unknown[], verb: string): { ok: true; blocks: UiPart["blocks"] } | { ok: false; error: string } {
  const parsed = Blocks.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 8).map((x) => `blocks.${x.path.join(".")}: ${x.message}`);
    return { ok: false, error: `Karte ungültig, nichts ${verb}:\n${issues.join("\n")}\nPrüfe die Felder gegen den Katalog in der Beschreibung von send_ui.` };
  }
  const ids = [...uiActions(parsed.data).keys()];
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Karte ungültig: Aktions-IDs (Buttons, Formulare, Einträge) müssen eindeutig sein." };
  return { ok: true, blocks: parsed.data };
}

/** send_ui (new card) and update_ui (change a card in place). */
export const UI_HANDLERS: Record<string, Handler> = {
  async send_ui(ctx, i: { text?: string; blocks: unknown[]; live?: boolean; replyTo?: string }) {
    const conversationId = await mainConversation(ctx);
    if (!conversationId || ctx.b.taskId) return fail("send_ui gibt es nur im Chat.");
    const c = checkBlocks(i.blocks, "gesendet");
    if (!c.ok) return fail(c.error);
    const res = await ctx.core.orchestrator.sendMessage({
      userId: ctx.b.userId,
      botId: ctx.bot.id,
      sessionKey: ctx.b.sessionKey,
      conversationId,
      text: i.text ?? "",
      ...(i.replyTo ? { replyTo: i.replyTo } : {}),
      extra: [{ type: "ui", blocks: c.blocks, ...(i.live ? { live: true } : {}) }],
    });
    const ref = shortRef(res.messageId);
    const wait = uiActions(c.blocks).size
      ? ` Tippt die Person etwas an, bekommst du eine [System]-Notiz.${i.live ? ` Halte die Karte dann mit update_ui (message „${ref}“) aktuell.` : ""}`
      : "";
    return ok(`Karte gesendet (${ref}).${wait}${res.note}`);
  },

  async update_ui(ctx, i: { message: string; blocks?: unknown[]; ops?: UiOp[]; text?: string; reopen?: boolean; live?: boolean }) {
    const conversationId = await mainConversation(ctx);
    const msg = i.message.trim().startsWith("msg_")
      ? await ctx.core.chat.messageRow(i.message.trim())
      : conversationId
        ? await ctx.core.chat.resolveMessageRef(conversationId, i.message)
        : null;
    const conv = msg ? await ctx.core.chat.conversationById(msg.conversationId) : undefined;
    if (!msg || !conv || conv.userId !== ctx.b.userId) return fail(`Nachricht „${i.message}“ nicht gefunden.`);
    if (msg.authorKind !== "bot" || msg.authorId !== ctx.bot.id) return fail("Du kannst nur deine eigenen Karten ändern.");
    const parts = msg.parts as MessagePart[];
    const part = parts.find((p): p is Extract<MessagePart, { type: "ui" }> => p.type === "ui");
    if (!part) return fail(`${shortRef(msg.id)} hat keine Karte.`);

    const changes = i.blocks !== undefined || i.ops?.length || i.text !== undefined || i.reopen !== undefined || i.live !== undefined;
    if (!changes) return ok(`Karte ${shortRef(msg.id)}${part.live ? " (live)" : ""}${part.response ? `, beantwortet: ${part.response.label}` : ""}:\n${JSON.stringify(part.blocks)}`);
    if (i.blocks && i.ops?.length) return fail("Entweder blocks oder ops, nicht beides.");

    let blocks = part.blocks;
    if (i.blocks || i.ops?.length) {
      let raw: unknown[] = i.blocks ?? part.blocks;
      if (i.ops?.length) {
        const applied = applyUiOps(part.blocks, i.ops);
        if (!applied.ok) return fail(`${applied.error} Nichts geändert. Lies die Karte mit update_ui (nur message), um die Pfade zu sehen.`);
        raw = applied.blocks;
      }
      const c = checkBlocks(raw, "geändert");
      if (!c.ok) return fail(c.error);
      blocks = c.blocks;
    }
    const live = i.live ?? part.live;
    const next: UiPart = {
      type: "ui",
      blocks,
      ...(live ? { live: true } : {}),
      ...(part.response && !i.reopen && !live ? { response: part.response } : {}),
      ...(part.last && live ? { last: part.last } : {}),
      updatedAt: new Date().toISOString(),
    };
    // The first ui part is the card; `text` replaces the bubble text (first text part, others dropped).
    const rewrite = (ps: MessagePart[]): MessagePart[] => {
      const card = ps.findIndex((p) => p.type === "ui");
      let out = ps.map((p, n) => (n === card ? next : p));
      if (i.text === undefined) return out;
      const first = out.findIndex((p) => p.type === "text");
      out = out.filter((p, n) => p.type !== "text" || n === first);
      if (first >= 0) return i.text.trim() ? out.map((p) => (p.type === "text" ? { ...p, text: i.text! } : p)) : out.filter((p) => p.type !== "text");
      return i.text.trim() ? [{ type: "text", text: i.text }, ...out] : out;
    };
    await rewriteParts(ctx.core, msg, ctx.b.userId, rewrite);
    return ok(`Karte ${shortRef(msg.id)} aktualisiert.`);
  },
};
