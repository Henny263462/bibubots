import type { MessagePart, ToolContent, ToolGroup, ToolResult } from "@bibubots/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Core } from "../core.js";
import { bots, skills } from "../db/schema.js";
import { ScreenService } from "../services/screens.js";
import { textOf, toBot, type BotRow, type TaskRow } from "../services/serialize.js";
import { berlinTime, HttpError, shortRef, truncate } from "../util.js";
import type { LeaseState } from "../services/lease.js";

export interface Binding {
  tokenId: string;
  userId: string;
  botId: string | null;
  sessionKey: string;
  conversationId: string | null;
  taskId: string | null;
  mode: "native" | "meta";
}

export interface ToolCtx {
  core: Core;
  b: Binding;
  bot: BotRow;
}

type Handler = (ctx: ToolCtx, input: any) => Promise<ToolResult>;

export const ok = (text: string): ToolResult => ({ isError: false, content: [{ type: "text", text }] });
export const fail = (text: string): ToolResult => ({ isError: true, content: [{ type: "text", text }] });
const json = (v: unknown): ToolResult => ok(JSON.stringify(v, null, 2));

async function mainConversation(ctx: ToolCtx): Promise<string | null> {
  if (ctx.b.conversationId) return ctx.b.conversationId;
  return (await ctx.core.chat.directConversation(ctx.bot.id))?.id ?? null;
}

async function notice(ctx: ToolCtx, kind: string, text: string, undo?: Parameters<Core["undo"]["notice"]>[0]["undo"]) {
  await ctx.core.undo.notice({
    userId: ctx.b.userId,
    conversationId: await mainConversation(ctx),
    botId: ctx.bot.id,
    kind,
    text,
    // Attaches to the running answer of this session (if any) instead of a separate message.
    sessionKey: ctx.b.taskId ? null : ctx.b.sessionKey,
    ...(undo ? { undo } : {}),
  });
}

async function ownTask(ctx: ToolCtx, taskId: string): Promise<TaskRow> {
  const t = await ctx.core.tasks.get(ctx.b.userId, taskId);
  if (t.botId !== ctx.bot.id) throw new HttpError(403, "Dieser Auftrag gehört einem anderen Bot.");
  return t;
}

async function boxTool(ctx: ToolCtx, tool: string, args: Record<string, unknown>, needsScreen: boolean): Promise<ToolResult> {
  const holder = ScreenService.holderOf(ctx.b);
  let display: number;
  if (needsScreen) {
    const held = await ctx.core.screens.screenHeldBy(ctx.bot.id, holder.id);
    if (!held) return fail("Du hast den Bildschirm gerade nicht. Fordere ihn zuerst mit screen_request an.");
    display = held.display;
    await ctx.core.screens.touch(held.id);
  } else {
    display = await ctx.core.screens.displayFor(ctx.bot, holder.id);
  }
  const res = await ctx.core.boxes.callForBot(ctx.bot, "tool.exec", { tool, args, botId: ctx.bot.id, display, tabKey: holder.id }, 120_000);
  return { isError: res.isError, content: res.content as ToolContent[] };
}

async function firecrawl(core: Core, path: string, body: unknown): Promise<any> {
  const s = (await core.settings.instance()).firecrawl;
  if (s.mode === "off") throw new HttpError(400, "Die Websuche ist auf dieser Instanz ausgeschaltet.");
  const base = s.mode === "cloud" ? "https://api.firecrawl.dev" : s.url.replace(/\/$/, "");
  if (!base) throw new HttpError(400, "Firecrawl ist nicht eingerichtet (URL fehlt).");
  if (s.mode === "cloud" && !s.apiKey) throw new HttpError(400, "Firecrawl Cloud braucht einen API-Key.");
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(s.apiKey ? { authorization: `Bearer ${s.apiKey}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string; data?: unknown } | null;
  if (!res.ok || data?.success === false) throw new HttpError(502, `Firecrawl-Fehler: ${data?.error ?? res.status}`);
  return data?.data;
}

function describeHolder(st: LeaseState): string {
  const h = st.holder;
  if (h.kind === "none") return "frei";
  if (h.kind === "human") return "vom Menschen übernommen";
  if (h.kind === "session") return "Haupt-Chat";
  return `Auftrag ${h.id}`;
}

export const HANDLERS: Record<string, Handler> = {
  // ---------------- chat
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

  // ---------------- bots
  async bots_list(ctx) {
    const list = await ctx.core.bots.list(ctx.b.userId);
    return json(list.map((b) => ({ id: b.id, name: b.name, role: b.role, status: b.status, description: b.description, toolGroups: b.toolGroups })));
  },

  async bots_create(ctx, i) {
    const { bot } = await ctx.core.bots.create(
      ctx.b.userId,
      { ...i, harness: i.harness ?? ctx.bot.harness, model: i.model ?? (i.harness && i.harness !== ctx.bot.harness ? undefined : ctx.bot.model) },
      { createdByBotId: ctx.bot.id, capGroups: ctx.bot.toolGroups as ToolGroup[] },
    );
    await notice(ctx, "bot.created", `Neuer Bot „${bot.name}“ angelegt.`, { kind: "bot.archive", botId: bot.id });
    return ok(`Bot „${bot.name}“ angelegt (id ${bot.id}, Werkzeuge: ${bot.toolGroups.join(", ")}).`);
  },

  async bots_update_self(ctx, i: { name?: string; description?: string; appearance?: object }) {
    const before = { name: ctx.bot.name, description: ctx.bot.description, appearance: ctx.bot.appearance };
    const updated = await ctx.core.bots.update(ctx.b.userId, ctx.bot.id, {
      ...(i.name !== undefined ? { name: i.name } : {}),
      ...(i.description !== undefined ? { description: i.description } : {}),
      ...(i.appearance !== undefined ? { appearance: i.appearance } : {}),
    });
    const what = [i.name !== undefined && "Name", i.description !== undefined && "Beschreibung", i.appearance !== undefined && "Aussehen"].filter(Boolean).join(", ");
    await notice(ctx, "profile.updated", `${updated.name} hat ${what || "das Profil"} geändert.`, { kind: "bot.restore", botId: ctx.bot.id, before });
    return ok("Profil geändert.");
  },

  /** Only reached after the human approved (see gateway). */
  async bots_update_instructions(ctx, i: { instructions: string; reason: string }) {
    await ctx.core.db.update(bots).set({ instructions: i.instructions, updatedAt: new Date() }).where(eq(bots.id, ctx.bot.id));
    const fresh = await ctx.core.bots.byId(ctx.bot.id);
    if (fresh) ctx.core.hub.publish(ctx.b.userId, { type: "bot.updated", bot: toBot(fresh) });
    await notice(ctx, "instructions.updated", `${ctx.bot.name} hat neue Anweisungen (freigegeben).`);
    return ok("Anweisungen geändert. Sie gelten ab der nächsten Runde.");
  },

  // ---------------- tasks
  async task_options(ctx) {
    const settings = await ctx.core.settings.instance();
    const auth = ctx.core.harness.cached(ctx.b.userId);
    const harnesses = settings.harnesses
      .filter((h) => h.enabled)
      .map((h) => ({
        id: h.id,
        label: h.label,
        status: auth.find((a) => a.harness === h.id)?.status ?? "unknown",
        models: ctx.core.harness.cachedModels(ctx.b.userId, h.id).map((m) => m.id),
      }));
    return json({
      harnesses,
      yourHarness: ctx.bot.harness,
      yourModel: ctx.bot.model,
      limits: { maxTasks: settings.limits.maxTasksPerUser, running: await ctx.core.tasks.activeCount(ctx.b.userId), budgetSeconds: settings.limits.taskBudgetSeconds },
    });
  },

  async task_start(ctx, i) {
    const convId = await mainConversation(ctx);
    if (!convId) return fail("Kein Chat für den Auftrag.");
    const task = await ctx.core.tasks.start({ userId: ctx.b.userId, bot: ctx.bot, conversationId: convId, callerTaskId: ctx.b.taskId }, i);
    return ok(`Auftrag „${task.title}“ gestartet (id ${task.id}, ${task.harness}/${task.model}). Das Ergebnis kommt als [System]-Nachricht.`);
  },

  async task_status(ctx, i: { taskId: string }) {
    const t = await ownTask(ctx, i.taskId);
    return json({ id: t.id, title: t.title, status: t.status, harness: t.harness, model: t.model, lastOutput: t.lastOutput, result: t.result, startedAt: t.startedAt, endedAt: t.endedAt });
  },

  async task_list(ctx, i: { status: "active" | "all" }) {
    const list = await ctx.core.tasks.list(ctx.b.userId, { botId: ctx.bot.id, status: i.status });
    return json(list.map((t) => ({ id: t.id, title: t.title, status: t.status, harness: t.harness, createdAt: t.createdAt })));
  },

  async task_message(ctx, i: { taskId: string; text: string }) {
    await ownTask(ctx, i.taskId);
    await ctx.core.tasks.message(ctx.b.userId, i.taskId, i.text);
    return ok("Nachricht an den Auftrag übergeben.");
  },

  async task_cancel(ctx, i: { taskId: string }) {
    await ownTask(ctx, i.taskId);
    const t = await ctx.core.tasks.cancel(ctx.b.userId, i.taskId, "Vom Bot abgebrochen.");
    return ok(`Auftrag ${t.id}: ${t.status}.`);
  },

  // ---------------- memory
  async memory_search(ctx, i: { query: string; scope: "bot" | "shared" | "all"; limit: number }) {
    const rows = await ctx.core.memory.search(ctx.b.userId, ctx.bot.id, i.query, i.scope, i.limit);
    if (!rows.length) return ok("Nichts gefunden.");
    return ok(rows.map((m) => `- ${m.id}${m.botId ? "" : " (gemeinsam)"}: ${m.content}${m.tags.length ? ` [${m.tags.join(", ")}]` : ""}`).join("\n"));
  },

  async memory_save(ctx, i: { content: string; tags: string[]; shared: boolean }) {
    const row = await ctx.core.memory.create(ctx.b.userId, i.shared ? null : ctx.bot.id, i.content, i.tags);
    await notice(ctx, "memory.saved", `Gemerkt: ${truncate(i.content, 120)}`, { kind: "memory.delete", id: row.id });
    return ok(`Gespeichert (${row.id}).`);
  },

  async memory_delete(ctx, i: { id: string }) {
    const row = await ctx.core.memory.get(ctx.b.userId, i.id);
    if (row.botId && row.botId !== ctx.bot.id) return fail("Diese Erinnerung gehört einem anderen Bot.");
    await ctx.core.memory.delete(ctx.b.userId, i.id);
    await notice(ctx, "memory.deleted", `Vergessen: ${truncate(row.content, 120)}`, { kind: "memory.restore", row });
    return ok("Gelöscht.");
  },

  // ---------------- routines
  async routine_list(ctx) {
    const list = await ctx.core.routines.list(ctx.b.userId);
    return json(list.map((r) => ({ id: r.id, botId: r.botId, name: r.name, cron: r.cron, prompt: r.prompt, enabled: r.enabled, nextRunAt: r.nextRunAt })));
  },

  async routine_create(ctx, i: { name: string; cron: string; prompt: string; botId?: string }) {
    const row = await ctx.core.routines.create(ctx.b.userId, { botId: i.botId ?? ctx.bot.id, name: i.name, cron: i.cron, prompt: i.prompt, enabled: true });
    await notice(ctx, "routine.created", `Routine „${row.name}“ angelegt (${row.cron}).`, { kind: "routine.delete", id: row.id });
    return ok(`Routine angelegt (${row.id}), nächster Lauf: ${row.nextRunAt ? berlinTime(row.nextRunAt) : "–"}.`);
  },

  async routine_update(ctx, i: { id: string; name?: string; cron?: string; prompt?: string; enabled?: boolean }) {
    const before = await ctx.core.routines.get(ctx.b.userId, i.id);
    const { id, ...patch } = i;
    const row = await ctx.core.routines.update(ctx.b.userId, id, patch);
    await notice(ctx, "routine.updated", `Routine „${row.name}“ geändert${row.enabled ? "" : " (pausiert)"}.`, { kind: "routine.restore", row: before });
    return ok("Routine geändert.");
  },

  async routine_delete(ctx, i: { id: string }) {
    const row = await ctx.core.routines.delete(ctx.b.userId, i.id);
    await notice(ctx, "routine.deleted", `Routine „${row.name}“ gelöscht.`, { kind: "routine.restore", row });
    return ok("Routine gelöscht.");
  },

  // ---------------- skills
  async skill_list(ctx) {
    const list = await ctx.core.skills.list(ctx.b.userId, ctx.bot.id);
    return json(list.map((s) => ({ id: s.id, name: s.name, description: s.description, shared: !s.botId })));
  },

  async skill_save(ctx, i: { name: string; description: string; body: string; shared: boolean }) {
    const { row, previous } = await ctx.core.skills.upsert(ctx.b.userId, i.shared ? null : ctx.bot.id, i.name, i.description, i.body);
    await notice(
      ctx,
      "skill.saved",
      `Skill „${row.name}“ ${previous ? "aktualisiert" : "gespeichert"}.`,
      previous ? { kind: "skill.restore", row: previous } : { kind: "skill.delete", id: row.id },
    );
    return ok(`Skill „${row.name}“ gespeichert.`);
  },

  async skill_delete(ctx, i: { name: string }) {
    const [own] = await ctx.core.db
      .select()
      .from(skills)
      .where(and(eq(skills.userId, ctx.b.userId), eq(skills.botId, ctx.bot.id), eq(skills.name, i.name)));
    const [shared] = own
      ? [undefined]
      : await ctx.core.db
          .select()
          .from(skills)
          .where(and(eq(skills.userId, ctx.b.userId), isNull(skills.botId), eq(skills.name, i.name)));
    const row = own ?? shared;
    if (!row) return fail("Skill nicht gefunden.");
    await ctx.core.skills.delete(ctx.b.userId, row.id);
    await notice(ctx, "skill.deleted", `Skill „${row.name}“ gelöscht.`, { kind: "skill.restore", row });
    return ok("Skill gelöscht.");
  },

  // ---------------- screen lease
  async screen_request(ctx, i: { reason: string; minutes: number }) {
    const holder = ScreenService.holderOf(ctx.b);
    const r = await ctx.core.screens.request(ctx.bot, holder, i.reason);
    if (r.result === "granted") return ok(`Bildschirm :${r.screen.display} gehört dir. Gib ihn mit screen_release frei, wenn du fertig bist.`);
    if (r.result === "queued") return ok(`Bildschirm belegt. Du stehst auf Platz ${r.position ?? "?"} der Warteschlange. Versuche screen_request später erneut.`);
    return ok("Bildschirm belegt. Der Haupt-Bot entscheidet gerade. Versuche screen_request gleich erneut.");
  },

  async screen_release(ctx) {
    await ctx.core.screens.releaseHolder(ctx.bot, ScreenService.holderOf(ctx.b).id);
    return ok("Bildschirm freigegeben.");
  },

  async screen_status(ctx) {
    const rows = await ctx.core.screens.rowsForBot(ctx.bot.id);
    if (!rows.length) return ok("Noch kein Bildschirm eingerichtet.");
    return ok(
      rows
        .map((r) => {
          const st = r.state as LeaseState;
          const queue = st.queue.map((q) => q.id).join(", ") || "–";
          const conflicts = st.conflicts.map((q) => q.id).join(", ") || "–";
          return `:${r.display} (${r.kind === "main" ? "Haupt" : "Zusatz"}): ${describeHolder(st)}; wartend: ${queue}; Konflikte: ${conflicts}`;
        })
        .join("\n"),
    );
  },

  async screen_assign(ctx, i: { taskId: string }) {
    await ownTask(ctx, i.taskId);
    await ctx.core.screens.assign(ctx.bot, i.taskId);
    return ok(`Bildschirm an ${i.taskId} übergeben.`);
  },

  async screen_queue(ctx, i: { taskId: string }) {
    await ownTask(ctx, i.taskId);
    await ctx.core.screens.enqueue(ctx.bot, i.taskId);
    return ok(`${i.taskId} wartet auf den Bildschirm.`);
  },

  async screen_open_extra(ctx, i: { taskId: string }) {
    await ownTask(ctx, i.taskId);
    const row = await ctx.core.screens.openExtra(ctx.bot, i.taskId);
    return ok(`Zusatzbildschirm :${row.display} für ${i.taskId} geöffnet.`);
  },

  // ---------------- web
  async web_search(ctx, i: { query: string; limit: number }) {
    const data = await firecrawl(ctx.core, "/v2/search", { query: i.query, limit: i.limit });
    const web = (Array.isArray(data) ? data : (data?.web ?? [])) as { url?: string; title?: string; description?: string }[];
    if (!web.length) return ok("Keine Treffer.");
    return ok(web.map((w, n) => `${n + 1}. ${w.title ?? "(ohne Titel)"}\n   ${w.url ?? ""}\n   ${truncate(w.description ?? "", 300)}`).join("\n"));
  },

  async web_scrape(ctx, i: { url: string }) {
    const data = await firecrawl(ctx.core, "/v2/scrape", { url: i.url, formats: ["markdown"], onlyMainContent: true });
    const md = (data?.markdown as string | undefined) ?? "";
    const title = (data?.metadata?.title as string | undefined) ?? i.url;
    return ok(`# ${title}\n\n${truncate(md, 30_000) || "(kein Inhalt)"}`);
  },

  // ---------------- notify
  async notify_user(ctx, i: { title: string; body: string; urgent: boolean }) {
    const conversationId = await mainConversation(ctx);
    await ctx.core.push.send(
      ctx.b.userId,
      {
        title: `${ctx.bot.name}: ${i.title}`,
        body: i.body,
        category: "message",
        data: { botId: ctx.bot.id, ...(conversationId ? { conversationId } : {}) },
      },
      { urgent: i.urgent, force: true },
    );
    return ok("Benachrichtigung gesendet.");
  },
};

export { boxTool };
