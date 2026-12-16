import fs from "node:fs/promises";
import {
  MCP_SERVER_NAME,
  SILENT,
  botDir,
  type BotEvent,
  type BoxEvent,
  type HarnessDef,
  type MessagePart,
  type TurnStartParams,
} from "@bibubots/shared";
import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { BoxRef } from "../box/manager.js";
import type { Core } from "../core.js";
import { attachments, bots, harnessSessions, memories, messages, usage, users } from "../db/schema.js";
import { newId } from "../ids.js";
import { deferred, errorMessage, logger, truncate, type Deferred } from "../util.js";
import { buildContextPack, buildSystemPrompt, formatMessageLine, type NamedMessage } from "./prompt.js";
import { textOf, type BotRow, type ConversationRow, type MessageRow } from "./serialize.js";
import { decideWake } from "./wake.js";

const log = logger("orchestrator");

export type RunKind = "main" | "task" | "oneshot";

export interface RunResult {
  reason: "completed" | "interrupted" | "error" | "limit";
  text: string;
  messageId: string | null;
  error: string | null;
}

export interface Run {
  runId: string;
  kind: RunKind;
  userId: string;
  botId: string | null;
  boxId: string;
  harness: HarnessDef;
  model: string;
  conversationId: string | null;
  taskId: string | null;
  sessionKey: string;
  /** Highest message id included as input (main sessions). */
  syncedUpTo: string | null;
  message: MessageRow | null;
  parts: MessagePart[];
  textKeys: Map<string, number>;
  thinkingKeys: Map<string, number>;
  toolCalls: Map<string, number>;
  /** Parts whose text is withheld because it may become exactly [[silent]]. */
  held: Set<number>;
  finalText: string | null;
  error: string | null;
  interrupted: boolean;
  ended: boolean;
  lastEventAt: number;
  chain: Promise<void>;
  done: Deferred<RunResult>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  watchdog: ReturnType<typeof setInterval> | null;
}

interface MainSession {
  key: string;
  userId: string;
  botId: string;
  conversationId: string;
  pendingWake: boolean;
  systemInputs: string[];
  runId: string | null;
  starting: boolean;
  offlineNotified: boolean;
}

const MAIN_IDLE_TIMEOUT_MS = 20 * 60_000;
const TOOL_OUTPUT_MAX = 4000;

export function stripSilent(text: string): string {
  return text.split(SILENT).join("").trim();
}

/** Turns messages into harness turns, streams BotEvents into chat messages, runs tasks and one-shots. */
export class Orchestrator {
  readonly runs = new Map<string, Run>();
  private sessions = new Map<string, MainSession>();

  constructor(private core: Core) {
    core.boxes.onEvent((box, evt) => this.onBoxEvent(box, evt));
    core.boxes.onState((box, online) => {
      if (online) void this.onBoxOnline(box);
      else this.onBoxOffline(box);
    });
  }

  // ---------------------------------------------------------------- sessions

  private sessionFor(userId: string, botId: string, conversationId: string): MainSession {
    const key = `${botId}:${conversationId}`;
    let s = this.sessions.get(key);
    if (!s) {
      s = { key, userId, botId, conversationId, pendingWake: false, systemInputs: [], runId: null, starting: false, offlineNotified: false };
      this.sessions.set(key, s);
    }
    return s;
  }

  isBotBusy(botId: string): boolean {
    for (const r of this.runs.values()) if (r.botId === botId && !r.ended && r.kind === "main") return true;
    return false;
  }

  isConversationBusy(conversationId: string): boolean {
    for (const s of this.sessions.values()) if (s.conversationId === conversationId && (s.runId || s.starting)) return true;
    return false;
  }

  /** A new message (user or bot) in a conversation: decide who wakes up. */
  async onNewMessage(conv: ConversationRow, msg: MessageRow, mentions: string[] = []): Promise<string[]> {
    if (msg.taskId) return [];
    const members = await this.core.chat.botMembers(conv.id);
    if (members.length === 0) return [];
    const settings = await this.core.settings.instance();
    const recent = await this.core.db
      .select({ authorKind: messages.authorKind, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), isNull(messages.taskId), ne(messages.authorKind, "system")))
      .orderBy(desc(messages.id))
      .limit(60);
    const since = Date.now() - 60_000;
    const botMessagesLastMinute = recent.filter((m) => m.authorKind === "bot" && m.createdAt.getTime() >= since).length;
    let consecutive = 0;
    for (const m of recent) {
      if (m.authorKind === "user") break;
      consecutive++;
    }
    let replyToAuthor: { kind: string; id: string | null } | null = null;
    if (msg.replyToId) {
      const r = await this.core.chat.messageRow(msg.replyToId);
      if (r) replyToAuthor = { kind: r.authorKind, id: r.authorId };
    }
    const cs = (conv.settings ?? {}) as { wakeMode?: "mention" | "all" };
    const result = decideWake({
      kind: conv.kind as "direct" | "group",
      wakeMode: cs.wakeMode ?? "mention",
      directBotId: conv.botId,
      bots: members.map((b) => ({ id: b.id, name: b.name })),
      author: { kind: msg.authorKind as "user" | "bot" | "system", id: msg.authorId },
      text: textOf(msg.parts as MessagePart[]),
      mentions,
      replyToAuthor,
      botMessagesLastMinute,
      consecutiveBotMessages: consecutive,
      limits: {
        perMinute: settings.limits.groupBotMessagesPerMinute,
        maxConsecutive: settings.limits.groupMaxConsecutiveBotMessages,
      },
    });
    if (result.blocked) log.info(`loop protection (${result.blocked}) in ${conv.id}: no bot woken`);
    for (const botId of result.botIds) await this.wake(conv.userId, botId, conv.id, msg.authorKind === "user");
    return result.botIds;
  }

  /** Wake a bot's session for a conversation (new messages to read). */
  async wake(userId: string, botId: string, conversationId: string, fromHuman = false) {
    const s = this.sessionFor(userId, botId, conversationId);
    s.offlineNotified = false;
    if (s.runId && fromHuman && (await this.trySteer(s))) return;
    s.pendingWake = true;
    void this.pump(s);
  }

  /** System event into the bot's main session (task result, routine, screen conflict, bot DM). */
  async systemInput(userId: string, botId: string, text: string, conversationId?: string) {
    const convId = conversationId ?? (await this.core.chat.directConversation(botId))?.id;
    if (!convId) return;
    const s = this.sessionFor(userId, botId, convId);
    s.systemInputs.push(text);
    void this.pump(s);
  }

  /** Harnesses with `supportsSteer` take new input during a running turn; others queue it. */
  private async trySteer(s: MainSession): Promise<boolean> {
    const run = s.runId ? this.runs.get(s.runId) : undefined;
    if (!run || run.ended || !run.harness.supportsSteer) return false;
    try {
      const fresh = await this.newMessagesFor(s, run.syncedUpTo, false);
      if (fresh.length === 0) return true;
      const text = (await this.nameMessages(s.userId, fresh)).map((m) => formatMessageLine(m)).join("\n");
      const res = await this.core.boxes.call(run.boxId, "turn.steer", { runId: run.runId, text: `Neue Nachricht(en):\n${text}` });
      if (res.accepted) {
        run.syncedUpTo = fresh[fresh.length - 1]!.id;
        return true;
      }
    } catch (e) {
      log.debug(`steer failed: ${errorMessage(e)}`);
    }
    return false;
  }

  private async pump(s: MainSession) {
    if (s.runId || s.starting) return;
    if (!s.pendingWake && s.systemInputs.length === 0) return;
    s.starting = true;
    let run: Run | undefined;
    try {
      run = await this.startMainTurn(s);
    } catch (e) {
      log.error(`turn start failed for ${s.key}`, e);
    } finally {
      s.starting = false;
    }
    // The run may have ended while we were still starting; its done-handler could not pump then.
    if (run?.ended && !s.runId) void this.pump(s);
  }

  /** Messages after the session cursor that this bot has not seen (others' messages, oldest first). */
  private async newMessagesFor(s: MainSession, cursor: string | null, includeOwn: boolean): Promise<MessageRow[]> {
    const conds = [eq(messages.conversationId, s.conversationId), isNull(messages.taskId), ne(messages.status, "streaming")];
    if (cursor) conds.push(gt(messages.id, cursor));
    if (!includeOwn) conds.push(or(ne(messages.authorKind, "bot"), ne(messages.authorId, s.botId))!);
    const rows = await this.core.db
      .select()
      .from(messages)
      .where(and(...conds))
      .orderBy(desc(messages.id))
      .limit(cursor ? 50 : 20);
    return rows.reverse();
  }

  private async nameMessages(userId: string, rows: MessageRow[]): Promise<NamedMessage[]> {
    const botIds = [...new Set(rows.filter((r) => r.authorKind === "bot" && r.authorId).map((r) => r.authorId!))];
    const botNames = new Map<string, string>();
    if (botIds.length) {
      const bs = await this.core.db.select({ id: bots.id, name: bots.name }).from(bots).where(inArray(bots.id, botIds));
      for (const b of bs) botNames.set(b.id, b.name);
    }
    const [u] = await this.core.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
    return rows.map((row) => ({
      row,
      authorName:
        row.authorKind === "user"
          ? (u?.name ?? "Person")
          : row.authorKind === "bot"
            ? `${botNames.get(row.authorId ?? "") ?? "Bot"} (Bot)`
            : "System",
    }));
  }

  private async harnessSessionRow(botId: string, sessionKey: string, harness: string) {
    const [row] = await this.core.db
      .select()
      .from(harnessSessions)
      .where(and(eq(harnessSessions.botId, botId), eq(harnessSessions.sessionKey, sessionKey), eq(harnessSessions.harness, harness)));
    return row;
  }

  private async saveHarnessSession(run: Run, patch: { nativeSessionId?: string; lastSyncedMessageId?: string | null }) {
    if (!run.botId) return;
    const existing = await this.harnessSessionRow(run.botId, run.sessionKey, run.harness.id);
    if (existing) {
      await this.core.db
        .update(harnessSessions)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(harnessSessions.id, existing.id));
    } else {
      await this.core.db
        .insert(harnessSessions)
        .values({
          id: newId("hss"),
          userId: run.userId,
          botId: run.botId,
          conversationId: run.conversationId,
          taskId: run.taskId,
          sessionKey: run.sessionKey,
          harness: run.harness.id,
          nativeSessionId: patch.nativeSessionId ?? null,
          lastSyncedMessageId: patch.lastSyncedMessageId ?? null,
        })
        .onConflictDoNothing();
    }
  }

  private async memoryExcerpt(userId: string, botId: string, limit = 15) {
    return this.core.db
      .select()
      .from(memories)
      .where(and(eq(memories.userId, userId), or(isNull(memories.botId), eq(memories.botId, botId))))
      .orderBy(desc(memories.updatedAt))
      .limit(limit);
  }

  private async userName(userId: string) {
    const [u] = await this.core.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
    return u?.name ?? "deiner Person";
  }

  private async startMainTurn(s: MainSession): Promise<Run | undefined> {
    if (await this.core.settings.killed(s.userId)) {
      s.pendingWake = false;
      s.systemInputs = [];
      return;
    }
    const bot = await this.core.bots.byId(s.botId);
    const conv = await this.core.chat.conversationById(s.conversationId);
    if (!bot || bot.archivedAt || !conv || conv.deletedAt) {
      s.pendingWake = false;
      s.systemInputs = [];
      return;
    }
    const harness = await this.core.settings.harness(bot.harness);
    if (!harness || !harness.enabled) {
      s.pendingWake = false;
      s.systemInputs = [];
      await this.postSystem(conv, `${bot.name} kann gerade nicht arbeiten: Harness „${bot.harness}“ ist nicht verfügbar.`);
      return;
    }
    const box = await this.core.boxes.boxForBot(bot);
    try {
      await this.core.boxes.ensureOnline(box, this.core.config.boxWaitMs);
    } catch {
      if (!s.offlineNotified) {
        s.offlineNotified = true;
        await this.postSystem(conv, `Die Box von ${bot.name} ist gerade nicht erreichbar. Ich mache weiter, sobald sie wieder online ist.`);
      }
      return; // keep pendingWake; retried on box online
    }

    // Harness session: resume or start fresh with a context pack.
    const hs = await this.harnessSessionRow(bot.id, conv.id, harness.id);
    const otherRows = await this.core.db
      .select()
      .from(harnessSessions)
      .where(and(eq(harnessSessions.botId, bot.id), eq(harnessSessions.sessionKey, conv.id)));
    const stale = hs ? otherRows.some((r) => r.harness !== harness.id && r.updatedAt > hs.updatedAt) : false;
    let cursor: string | null = hs?.lastSyncedMessageId ?? null;
    if (!hs) {
      const synced = otherRows.map((r) => r.lastSyncedMessageId).filter((x): x is string => Boolean(x)).sort();
      cursor = synced[synced.length - 1] ?? null;
      if (!cursor) {
        const [lastOwn] = await this.core.db
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.conversationId, conv.id), eq(messages.authorKind, "bot"), eq(messages.authorId, bot.id), isNull(messages.taskId)))
          .orderBy(desc(messages.id))
          .limit(1);
        cursor = lastOwn?.id ?? null;
      }
    }
    const fresh = s.pendingWake ? await this.newMessagesFor(s, cursor, stale) : [];
    const sys = s.systemInputs.splice(0);
    s.pendingWake = false;
    if (fresh.length === 0 && sys.length === 0) return;

    const named = await this.nameMessages(s.userId, fresh);
    const promptLines: string[] = [];
    if (named.length === 1 && named[0]!.row.authorKind === "user" && conv.kind === "direct" && sys.length === 0) {
      const m = named[0]!;
      promptLines.push(`(Nachricht ${m.row.id} von ${m.authorName}${m.row.replyToId ? `, Antwort auf ${m.row.replyToId}` : ""})`);
      promptLines.push(textOf(m.row.parts as MessagePart[]) || "(ohne Text)");
      for (const p of m.row.parts as MessagePart[]) if (p.type === "attachment") promptLines.push(`[Anhang: ${p.name}]`);
    } else if (named.length) {
      promptLines.push(conv.kind === "group" ? `Neue Nachrichten in der Gruppe „${conv.title}“:` : "Neue Nachrichten:");
      for (const m of named) promptLines.push(formatMessageLine(m));
    }
    for (const t of sys) promptLines.push(`[System] ${t}`);

    // Attachments → box inbox.
    const images: string[] = [];
    const files: string[] = [];
    for (const m of fresh) {
      for (const p of m.parts as MessagePart[]) {
        if (p.type !== "attachment") continue;
        try {
          const target = await this.copyAttachment(box.id, bot.id, p.attachmentId, s.userId);
          if (!target) continue;
          (p.mime.startsWith("image/") ? images : files).push(target);
        } catch (e) {
          log.warn(`attachment copy failed: ${errorMessage(e)}`);
        }
      }
    }
    if (files.length) promptLines.push(`Dateien liegen hier: ${files.join(", ")}`);

    let contextPack: string | undefined;
    if (!hs?.nativeSessionId) {
      const before = await this.core.db
        .select()
        .from(messages)
        .where(and(eq(messages.conversationId, conv.id), isNull(messages.taskId), ...(fresh[0] ? [ne(messages.id, fresh[0].id)] : [])))
        .orderBy(desc(messages.id))
        .limit(21);
      const history = before.reverse().filter((m) => !fresh.some((f) => f.id === m.id)).slice(-20);
      if (history.length || conv.summary) {
        let fileList: string[] = [];
        try {
          const res = await this.core.boxes.call(box.id, "files.list", { path: botDir(bot.id) }, 5_000);
          fileList = res.entries.filter((e) => e.name !== "tasks").map((e) => (e.dir ? `${e.name}/` : e.name));
        } catch {
          // optional
        }
        contextPack = buildContextPack({
          summary: conv.summary,
          history: await this.nameMessages(s.userId, history),
          memories: await this.memoryExcerpt(s.userId, bot.id, 20),
          files: fileList,
        });
      }
    }

    const run = await this.launch({
      kind: "main",
      bot,
      harness,
      boxId: box.id,
      conversationId: conv.id,
      taskId: null,
      sessionKey: conv.id,
      cwd: botDir(bot.id),
      prompt: { text: promptLines.join("\n"), images, files },
      resumeSessionId: hs?.nativeSessionId ?? undefined,
      contextPack,
      conversation: conv,
      syncedUpTo: fresh.length ? fresh[fresh.length - 1]!.id : cursor,
    });
    if (!run) return;
    s.runId = run.runId;
    s.offlineNotified = false;
    void run.done.promise.then(() => {
      if (s.runId !== run.runId) return;
      s.runId = null;
      void this.pump(s);
    });
    return run;
  }

  private async copyAttachment(boxId: string, botId: string, attachmentId: string, userId: string): Promise<string | null> {
    const [att] = await this.core.db.select().from(attachments).where(and(eq(attachments.id, attachmentId), eq(attachments.userId, userId)));
    if (!att) return null;
    const data = await fs.readFile(att.path);
    const safe = att.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80) || "datei";
    const target = `${botDir(botId)}/inbox/${att.id}-${safe}`;
    await this.core.boxes.call(boxId, "files.write", { path: target, base64: data.toString("base64") }, 120_000);
    return target;
  }

  /** Create the run, MCP token and call turn.start. Returns null if the box rejected it. */
  async launch(opts: {
    kind: "main" | "task";
    bot: BotRow;
    harness: HarnessDef;
    model?: string;
    effort?: string | null;
    boxId: string;
    conversationId: string;
    taskId: string | null;
    sessionKey: string;
    cwd: string;
    prompt: { text: string; images: string[]; files: string[] };
    resumeSessionId?: string;
    contextPack?: string;
    conversation?: ConversationRow;
    budgetSeconds?: number;
    /** Prompt cursor; set before turn.start so a fast turn.end persists it. */
    syncedUpTo?: string | null;
  }): Promise<Run | null> {
    const { bot, harness } = opts;
    const userId = bot.userId;
    const mode = harness.nativeToolSearch ? "native" : "meta";
    const token = await this.core.gateway.issueToken({
      userId,
      botId: bot.id,
      sessionKey: opts.sessionKey,
      conversationId: opts.conversationId,
      taskId: opts.taskId,
      mode,
    });
    const colleagues = await this.core.bots.list(userId);
    const systemPrompt = buildSystemPrompt({
      bot,
      userName: await this.userName(userId),
      colleagues,
      memories: await this.memoryExcerpt(userId, bot.id),
      kind: opts.kind,
      metaTools: mode === "meta",
      conversation: opts.conversation ? { kind: opts.conversation.kind, title: opts.conversation.title } : null,
    });
    let display: number | undefined;
    if (bot.toolGroups.includes("browser") || bot.toolGroups.includes("screen")) {
      display = (await this.core.screens.ensureMain(bot).catch(() => null))?.display;
    }
    const skills = await this.core.skills.forBot(bot);
    const run = this.register({
      kind: opts.kind,
      userId,
      botId: bot.id,
      boxId: opts.boxId,
      harness,
      model: opts.model ?? bot.model,
      conversationId: opts.conversationId,
      taskId: opts.taskId,
      sessionKey: opts.sessionKey,
    });
    run.syncedUpTo = opts.syncedUpTo ?? null;
    const params: TurnStartParams = {
      runId: run.runId,
      botId: bot.id,
      sessionKey: opts.sessionKey,
      harness,
      model: opts.model ?? bot.model,
      ...((opts.effort ?? bot.effort) ? { effort: (opts.effort ?? bot.effort) as TurnStartParams["effort"] } : {}),
      cwd: opts.cwd,
      systemPrompt,
      ...(opts.contextPack ? { contextPack: opts.contextPack } : {}),
      prompt: opts.prompt,
      ...(opts.resumeSessionId ? { resumeSessionId: opts.resumeSessionId } : {}),
      mcp: { url: `${this.core.config.coreInternalUrl}/mcp`, token, mode },
      skills: skills.map((s) => ({ name: s.name, description: s.description, body: s.body })),
      ...(display !== undefined ? { display } : {}),
      permission: "ask",
      ...(opts.budgetSeconds ? { budgetSeconds: opts.budgetSeconds } : {}),
    };
    if (opts.kind === "main" && opts.conversationId) {
      await this.core.bots.setStatus(bot, "thinking");
      this.core.hub.publish(userId, { type: "bot.activity", conversationId: opts.conversationId, botId: bot.id, activity: "thinking" });
    }
    try {
      const res = await this.core.boxes.call(opts.boxId, "turn.start", params, 60_000);
      if (!res.accepted) throw new Error("Die Box hat die Runde abgelehnt.");
    } catch (e) {
      this.fail(run, errorMessage(e));
      return run;
    }
    return run;
  }

  private register(r: Pick<Run, "kind" | "userId" | "botId" | "boxId" | "harness" | "model" | "conversationId" | "taskId" | "sessionKey">): Run {
    const run: Run = {
      ...r,
      runId: newId("run"),
      syncedUpTo: null,
      message: null,
      parts: [],
      textKeys: new Map(),
      thinkingKeys: new Map(),
      toolCalls: new Map(),
      held: new Set(),
      finalText: null,
      error: null,
      interrupted: false,
      ended: false,
      lastEventAt: Date.now(),
      chain: Promise.resolve(),
      done: deferred<RunResult>(),
      persistTimer: null,
      watchdog: null,
    };
    if (r.kind === "main") {
      run.watchdog = setInterval(() => {
        if (Date.now() - run.lastEventAt > MAIN_IDLE_TIMEOUT_MS) this.fail(run, "Zeitüberschreitung: keine Rückmeldung vom Harness.");
      }, 60_000);
      run.watchdog.unref?.();
    }
    this.runs.set(run.runId, run);
    return run;
  }

  /** End a run from core side (box gone, start failed, timeout). */
  fail(run: Run, message: string) {
    if (run.ended) return;
    run.error = message;
    this.enqueue(run, () => this.finish(run, "error"));
  }

  private enqueue(run: Run, fn: () => Promise<void>) {
    run.chain = run.chain.then(fn).catch((e) => log.error(`run ${run.runId} handler failed`, e));
  }

  // ---------------------------------------------------------------- box events

  private onBoxEvent(box: BoxRef, evt: BoxEvent) {
    switch (evt.type) {
      case "run.event": {
        const run = this.runs.get(evt.runId);
        if (!run || run.boxId !== box.boxId) return;
        run.lastEventAt = Date.now();
        this.enqueue(run, () => this.handleEvent(run, evt.event));
        return;
      }
      case "login.prompt":
      case "login.done":
        this.core.harness.onLoginEvent(box, evt);
        return;
      case "screen.activity":
        void this.core.screens.onActivity(box.boxId, evt.display);
        return;
    }
  }

  private async onBoxOnline(box: BoxRef) {
    for (const s of this.sessions.values()) {
      if (s.userId === box.userId && (s.pendingWake || s.systemInputs.length)) void this.pump(s);
    }
    await this.core.tasks.onBoxOnline(box).catch((e) => log.warn("task resume failed", e));
    void this.core.harness.refresh(box.userId).catch(() => {});
  }

  private onBoxOffline(box: BoxRef) {
    for (const run of this.runs.values()) {
      if (run.boxId === box.boxId && !run.ended) this.fail(run, "Verbindung zur Box getrennt.");
    }
  }

  private ensureMessage = async (run: Run): Promise<MessageRow | null> => {
    if (run.kind === "oneshot" || !run.conversationId) return null;
    if (run.message) return run.message;
    run.message = await this.core.chat.createMessage({
      conversationId: run.conversationId,
      userId: run.userId,
      taskId: run.taskId,
      author: { kind: "bot", id: run.botId },
      parts: [],
      status: "streaming",
      silentPreview: true,
    });
    return run.message;
  };

  private schedulePersist(run: Run) {
    if (run.persistTimer || !run.message) return;
    run.persistTimer = setTimeout(() => {
      run.persistTimer = null;
      if (!run.message || run.ended) return;
      void this.core.db
        .update(messages)
        .set({ parts: this.visibleParts(run) })
        .where(eq(messages.id, run.message.id))
        .catch(() => {});
    }, 1500);
    run.persistTimer.unref?.();
  }

  /** Parts with withheld [[silent]] prefixes blanked. */
  private visibleParts(run: Run): MessagePart[] {
    return run.parts.map((p, i) => (run.held.has(i) && p.type === "text" ? { ...p, text: "" } : p));
  }

  private publishUpdated(run: Run) {
    if (!run.message) return;
    this.core.hub.publish(run.userId, {
      type: "message.updated",
      message: {
        id: run.message.id,
        conversationId: run.message.conversationId,
        taskId: run.message.taskId,
        author: { kind: "bot", id: run.botId },
        replyToId: null,
        parts: this.visibleParts(run),
        reactions: [],
        status: run.ended ? "done" : "streaming",
        createdAt: run.message.createdAt.toISOString(),
      },
    });
  }

  private setActivity(run: Run, activity: "thinking" | "working" | "idle") {
    if (run.kind !== "main" || !run.botId || !run.conversationId) return;
    this.core.hub.publish(run.userId, { type: "bot.activity", conversationId: run.conversationId, botId: run.botId, activity });
  }

  private async handleEvent(run: Run, ev: BotEvent) {
    if (run.ended) return;
    switch (ev.type) {
      case "text.delta":
      case "thinking.delta": {
        const isText = ev.type === "text.delta";
        if (run.kind === "oneshot") {
          if (isText) this.appendText(run, ev.messageKey, ev.text, true);
          return;
        }
        const msg = await this.ensureMessage(run);
        if (!msg) return;
        const { index, publish } = this.appendText(run, ev.messageKey, ev.text, isText);
        if (publish !== null && publish.length > 0) {
          this.core.hub.publish(run.userId, {
            type: "message.delta",
            conversationId: msg.conversationId,
            messageId: msg.id,
            partIndex: index,
            partType: isText ? "text" : "thinking",
            text: publish,
          });
        }
        this.schedulePersist(run);
        return;
      }
      case "text.done": {
        const idx = run.textKeys.get(ev.messageKey);
        if (idx === undefined) {
          if (ev.text) {
            this.appendText(run, ev.messageKey, ev.text, true);
            if (run.kind !== "oneshot") {
              await this.ensureMessage(run);
              this.publishUpdated(run);
            }
          }
          return;
        }
        const part = run.parts[idx];
        if (part?.type === "text") part.text = ev.text;
        if (run.held.has(idx) && !this.maySilent(ev.text)) run.held.delete(idx);
        if (run.kind !== "oneshot") this.publishUpdated(run);
        return;
      }
      case "tool.start": {
        if (run.kind === "oneshot") return;
        await this.ensureMessage(run);
        run.parts.push({ type: "tool", callId: ev.callId, tool: ev.tool, title: ev.title || ev.tool, input: ev.input, status: "running" });
        run.toolCalls.set(ev.callId, run.parts.length - 1);
        this.publishUpdated(run);
        this.schedulePersist(run);
        if (run.kind === "main" && run.botId) {
          await this.core.bots.setStatus({ id: run.botId, userId: run.userId }, "working");
          this.setActivity(run, "working");
        }
        if (run.kind === "task" && run.taskId) void this.core.tasks.touchOutput(run.taskId, `▶ ${ev.title || ev.tool}`);
        return;
      }
      case "tool.update": {
        const idx = run.toolCalls.get(ev.callId);
        const part = idx !== undefined ? run.parts[idx] : undefined;
        if (part?.type !== "tool") return;
        part.output = truncate(`${part.output ?? ""}${ev.output}`, TOOL_OUTPUT_MAX);
        this.schedulePersist(run);
        return;
      }
      case "tool.end": {
        const idx = run.toolCalls.get(ev.callId);
        const part = idx !== undefined ? run.parts[idx] : undefined;
        if (part?.type !== "tool") return;
        part.status = ev.status;
        if (ev.output !== undefined) part.output = truncate(ev.output, TOOL_OUTPUT_MAX);
        this.publishUpdated(run);
        this.schedulePersist(run);
        return;
      }
      case "plan":
      case "file.change":
        return;
      case "approval.request": {
        await this.handleHarnessApproval(run, ev);
        return;
      }
      case "usage": {
        if (!run.botId) return;
        await this.core.db.insert(usage).values({
          id: newId("use"),
          userId: run.userId,
          botId: run.botId,
          taskId: run.taskId,
          runId: run.runId,
          harness: run.harness.id,
          model: run.model,
          inputTokens: ev.inputTokens ?? null,
          outputTokens: ev.outputTokens ?? null,
          costUsd: ev.costUsd ?? null,
          limits: ev.limits ?? null,
        });
        return;
      }
      case "session": {
        if (run.kind === "oneshot") return;
        await this.saveHarnessSession(run, { nativeSessionId: ev.nativeSessionId });
        return;
      }
      case "error": {
        run.error = ev.message;
        if (!ev.retryable) log.warn(`run ${run.runId} error: ${ev.message}`);
        return;
      }
      case "turn.end": {
        if (ev.finalText && ![...run.textKeys.keys()].length) {
          this.appendText(run, "final", ev.finalText, true);
        }
        run.finalText = ev.finalText ?? null;
        await this.finish(run, ev.reason);
        return;
      }
    }
  }

  /** True while the text could still turn out to be exactly [[silent]]. */
  private maySilent(text: string): boolean {
    const t = text.trim();
    return t.length === 0 || (t.length <= SILENT.length && SILENT.startsWith(t));
  }

  /** Append streamed text; returns what may be published now (withholds a possible [[silent]]). */
  private appendText(run: Run, key: string, text: string, isText: boolean): { index: number; publish: string | null } {
    const map = isText ? run.textKeys : run.thinkingKeys;
    let index = map.get(key);
    if (index === undefined) {
      run.parts.push(isText ? { type: "text", text: "" } : { type: "thinking", text: "" });
      index = run.parts.length - 1;
      map.set(key, index);
      if (isText) run.held.add(index);
    }
    const part = run.parts[index]!;
    if (part.type !== "text" && part.type !== "thinking") return { index, publish: null };
    part.text += text;
    if (!isText) return { index, publish: text };
    if (run.held.has(index)) {
      if (this.maySilent(part.text)) return { index, publish: null };
      run.held.delete(index);
      return { index, publish: part.text };
    }
    return { index, publish: text };
  }

  private async handleHarnessApproval(run: Run, ev: Extract<BotEvent, { type: "approval.request" }>) {
    const answer = (decision: "allow" | "deny", message?: string) =>
      this.core.boxes
        .call(run.boxId, "approval.answer", { runId: run.runId, requestId: ev.requestId, decision, ...(message ? { message } : {}) })
        .catch((e) => log.warn(`approval.answer failed: ${errorMessage(e)}`));
    // Our own gateway tools are checked by the gateway itself.
    if (ev.tool.startsWith(`mcp__${MCP_SERVER_NAME}__`) || ev.tool.startsWith(`${MCP_SERVER_NAME}.`) || ev.tool.startsWith(`${MCP_SERVER_NAME}__`)) {
      await answer("allow");
      return;
    }
    if (!run.botId) {
      await answer("deny", "Keine Werkzeuge in dieser Sitzung.");
      return;
    }
    if (await this.core.settings.killed(run.userId)) {
      await answer("deny", "Not-Aus ist aktiv.");
      return;
    }
    const outcome = await this.core.approvals.request({
      userId: run.userId,
      botId: run.botId,
      taskId: run.taskId,
      conversationId: run.conversationId,
      sessionKey: run.sessionKey,
      source: "harness",
      tool: `harness:${ev.tool}`,
      input: ev.input,
      summary: ev.summary,
      risk: ev.risk,
      runId: run.runId,
      requestId: ev.requestId,
    });
    await this.core.audit({
      userId: run.userId,
      botId: run.botId,
      taskId: run.taskId,
      kind: "harness",
      tool: `harness:${ev.tool}`,
      input: ev.input,
      outcome: outcome.decision === "ask" ? "asked" : outcome.decision,
    });
    if (outcome.decision === "allow") await answer("allow");
    else if (outcome.decision === "deny") await answer("deny", "Durch eine Regel abgelehnt.");
  }

  /** Called by ApprovalService when a human decided a harness approval. */
  async answerHarnessApproval(runId: string, requestId: string, decision: "allow" | "deny", message?: string) {
    const run = this.runs.get(runId);
    if (!run || run.ended) return;
    try {
      await this.core.boxes.call(run.boxId, "approval.answer", { runId, requestId, decision, ...(message ? { message } : {}) });
    } catch (e) {
      log.warn(`approval.answer failed: ${errorMessage(e)}`);
    }
    if (run.kind === "main" && run.botId) await this.core.bots.setStatus({ id: run.botId, userId: run.userId }, "working");
  }

  // ---------------------------------------------------------------- finishing

  private async finish(run: Run, reason: RunResult["reason"]) {
    if (run.ended) return;
    run.ended = true;
    if (run.persistTimer) clearTimeout(run.persistTimer);
    if (run.watchdog) clearInterval(run.watchdog);
    this.runs.delete(run.runId);
    await this.core.approvals.cancelForRun(run.runId).catch(() => {});
    if (run.interrupted && reason !== "error") reason = "interrupted";
    const allText = run.parts
      .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join("\n");
    const visible = stripSilent(allText);
    let messageId: string | null = null;
    try {
      if (run.kind === "oneshot") {
        // nothing persisted
      } else if (run.kind === "main") {
        messageId = await this.finishMainMessage(run, reason, visible);
      } else {
        messageId = await this.finishTaskMessage(run, reason);
      }
      if (run.kind !== "oneshot" && run.botId) {
        await this.saveHarnessSession(run, run.kind === "main" ? { lastSyncedMessageId: run.syncedUpTo } : {});
      }
      if (run.kind === "main" && run.botId) {
        const waiting = await this.core.approvals.hasPending(run.botId);
        await this.core.bots.setStatus({ id: run.botId, userId: run.userId }, run.error && !visible ? "error" : waiting ? "waiting" : "idle");
        this.setActivity(run, "idle");
      }
    } catch (e) {
      log.error(`finishing run ${run.runId} failed`, e);
    }
    run.done.resolve({ reason, text: run.kind === "main" ? visible : allText.trim() || run.finalText || "", messageId, error: run.error });
  }

  private async finishMainMessage(run: Run, reason: RunResult["reason"], visible: string): Promise<string | null> {
    const conv = run.conversationId ? await this.core.chat.conversationById(run.conversationId) : undefined;
    if (!conv) return null;
    const parts = run.parts
      .filter((p) => p.type !== "text" || stripSilent(p.text).length > 0)
      .map((p) => (p.type === "text" ? { ...p, text: stripSilent(p.text) } : p));
    if (run.error && reason !== "interrupted") {
      parts.push({ type: "text", text: `⚠️ ${run.error}` });
    }
    const hasContent = visible.length > 0 || (run.error && reason !== "interrupted");
    if (!hasContent) {
      if (run.message) await this.core.chat.deleteMessage(run.message, run.userId);
      return null;
    }
    let row = run.message;
    const status = run.error && !visible ? "error" : "done";
    if (row) {
      row = await this.core.chat.updateMessage(row, { parts, status }, run.userId);
    } else {
      row = await this.core.chat.createMessage({
        conversationId: conv.id,
        userId: run.userId,
        author: { kind: "bot", id: run.botId },
        parts,
        status,
        silentPreview: true,
      });
    }
    await this.core.chat.touchConversation(conv.id, parts);
    if (!this.core.hub.isFocused(run.userId, conv.id) && visible) {
      const bot = run.botId ? await this.core.bots.byId(run.botId) : undefined;
      const muted = Boolean((conv.settings as { muted?: boolean } | null)?.muted);
      if (!muted) void this.core.push.botMessage(run.userId, bot?.name ?? "Bot", visible, conv.id).catch(() => {});
    }
    // Bot → bot in groups (with loop protection).
    if (visible && conv.kind === "group") void this.onNewMessage(conv, row).catch((e) => log.warn("wake after bot message failed", e));
    void this.core.summaries.maybeUpdate(conv.id).catch(() => {});
    return row.id;
  }

  private async finishTaskMessage(run: Run, reason: RunResult["reason"]): Promise<string | null> {
    if (run.error) run.parts.push({ type: "text", text: `⚠️ ${run.error}` });
    if (!run.message && run.parts.length === 0) return null;
    const status = run.error ? "error" : "done";
    if (run.message) {
      await this.core.chat.updateMessage(run.message, { parts: run.parts, status }, run.userId);
      return run.message.id;
    }
    if (!run.conversationId) return null;
    const row = await this.core.chat.createMessage({
      conversationId: run.conversationId,
      userId: run.userId,
      taskId: run.taskId,
      author: { kind: "bot", id: run.botId },
      parts: run.parts,
      status,
    });
    void reason;
    return row.id;
  }

  private async postSystem(conv: ConversationRow, text: string) {
    await this.core.chat.createMessage({
      conversationId: conv.id,
      userId: conv.userId,
      author: { kind: "system", id: null },
      parts: [{ type: "text", text }],
    });
  }

  // ---------------------------------------------------------------- control

  async interruptRun(run: Run) {
    if (run.ended) return;
    run.interrupted = true;
    try {
      await this.core.boxes.call(run.boxId, "turn.interrupt", { runId: run.runId }, 10_000);
    } catch {
      this.fail(run, "Abgebrochen.");
      return;
    }
    // If the adapter never sends turn.end, close it ourselves.
    const timer = setTimeout(() => {
      if (!run.ended) this.enqueue(run, () => this.finish(run, "interrupted"));
    }, 15_000);
    timer.unref?.();
  }

  /** Stop button: interrupt all bot turns in a conversation and drop queued input. */
  async stopConversation(conversationId: string) {
    for (const s of this.sessions.values()) {
      if (s.conversationId !== conversationId) continue;
      s.pendingWake = false;
      s.systemInputs = [];
    }
    // Look up runs directly: a turn that is still starting has no session runId yet.
    for (const run of [...this.runs.values()]) {
      if (run.kind === "main" && run.conversationId === conversationId) await this.interruptRun(run);
    }
  }

  async stopBot(botId: string) {
    for (const s of this.sessions.values()) {
      if (s.botId !== botId) continue;
      s.pendingWake = false;
      s.systemInputs = [];
    }
    for (const run of [...this.runs.values()]) if (run.botId === botId && run.kind === "main") await this.interruptRun(run);
  }

  /** Kill switch: stop all runs (and tasks) of a user, or of everyone when userId is null. */
  async killAll(userId: string | null) {
    for (const s of this.sessions.values()) {
      if (userId && s.userId !== userId) continue;
      s.pendingWake = false;
      s.systemInputs = [];
    }
    for (const run of [...this.runs.values()]) {
      if (userId && run.userId !== userId) continue;
      await this.interruptRun(run);
    }
    await this.core.tasks.cancelAll(userId, "Not-Aus");
  }

  /** One-off turn without a bot (drafts, summaries). Returns the final text. */
  async oneShot(opts: { userId: string; systemPrompt: string; prompt: string; timeoutMs: number; harnessId?: string; model?: string; botId?: string }): Promise<string> {
    const settings = await this.core.settings.instance();
    const harness = settings.harnesses.find((h) => h.id === (opts.harnessId ?? settings.defaultHarness) && h.enabled);
    if (!harness) throw new Error("Kein Harness verfügbar.");
    const box = await this.core.boxes.boxRow(opts.userId, null);
    await this.core.boxes.ensureOnline(box, 10_000);
    const sessionKey = `oneshot_${newId("run").slice(4)}`;
    const token = await this.core.gateway.issueToken({ userId: opts.userId, botId: null, sessionKey, conversationId: null, taskId: null, mode: "meta" });
    const run = this.register({
      kind: "oneshot",
      userId: opts.userId,
      botId: null,
      boxId: box.id,
      harness,
      model: opts.model ?? "default",
      conversationId: null,
      taskId: null,
      sessionKey,
    });
    const timer = setTimeout(() => {
      if (!run.ended) void this.interruptRun(run);
    }, opts.timeoutMs);
    timer.unref?.();
    try {
      const res = await this.core.boxes.call(
        box.id,
        "turn.start",
        {
          runId: run.runId,
          botId: opts.botId ?? "oneshot",
          sessionKey,
          harness,
          model: opts.model ?? "default",
          cwd: "/home/bibu/oneshot",
          systemPrompt: opts.systemPrompt,
          prompt: { text: opts.prompt, images: [], files: [] },
          mcp: { url: `${this.core.config.coreInternalUrl}/mcp`, token, mode: "meta" },
          skills: [],
          permission: "ask",
        },
        30_000,
      );
      if (!res.accepted) throw new Error("abgelehnt");
    } catch (e) {
      this.fail(run, errorMessage(e));
    }
    const result = await run.done.promise;
    clearTimeout(timer);
    if (result.error && !result.text) throw new Error(result.error);
    return result.text;
  }

  /** Startup: bot messages left streaming by a crash are closed, bot status reset. */
  async recover() {
    const streaming = await this.core.db.select().from(messages).where(eq(messages.status, "streaming"));
    for (const m of streaming) {
      const parts = (m.parts as MessagePart[]) ?? [];
      if (!textOf(parts)) {
        await this.core.db.delete(messages).where(eq(messages.id, m.id));
      } else {
        await this.core.db
          .update(messages)
          .set({ status: "error", parts: [...parts, { type: "text", text: "⚠️ Unterbrochen (Server-Neustart)." }] })
          .where(eq(messages.id, m.id));
      }
    }
    await this.core.db.update(bots).set({ status: "idle" }).where(and(ne(bots.status, "idle"), isNull(bots.archivedAt)));
  }

  shutdown() {
    for (const r of this.runs.values()) {
      if (r.watchdog) clearInterval(r.watchdog);
      if (r.persistTimer) clearTimeout(r.persistTimer);
    }
  }
}
