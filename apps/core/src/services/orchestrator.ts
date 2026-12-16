import fs from "node:fs/promises";
import {
  MCP_SERVER_NAME,
  SILENT,
  SPLIT,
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
import { deferred, errorMessage, logger, shortRef, truncate, type Deferred } from "../util.js";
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
  /** Current chat bubble; main runs may produce several (split marker or text → tool). */
  bubble: Bubble;
  bubbles: Bubble[];
  toolCalls: Map<string, { bubble: Bubble; index: number }>;
  /** Possible partial [[split]] at the end of a text delta, per message key. */
  splitCarry: Map<string, string>;
  /** Raw streamed text per message key (to reconcile text.done). */
  rawText: Map<string, string>;
  /** Message that woke the bot; quoted by the first bubble when `force` or no longer the latest. */
  replyTrigger: { id: string; force: boolean } | null;
  finalText: string | null;
  error: string | null;
  interrupted: boolean;
  ended: boolean;
  lastEventAt: number;
  chain: Promise<void>;
  done: Deferred<RunResult>;
  watchdog: ReturnType<typeof setInterval> | null;
}

/** One bot chat message produced by a run. */
export interface Bubble {
  message: MessageRow | null;
  parts: MessagePart[];
  textKeys: Map<string, number>;
  thinkingKeys: Map<string, number>;
  /** Text parts withheld while they may still become a marker ([[silent]], [[reply:#ref]]). */
  held: Set<number>;
  replyToId: string | null;
  sealed: boolean;
  /** Visible text after closing ("" if deleted/empty). */
  visible: string;
  persistTimer: ReturnType<typeof setTimeout> | null;
}

const newBubble = (): Bubble => ({
  message: null,
  parts: [],
  textKeys: new Map(),
  thinkingKeys: new Map(),
  held: new Set(),
  replyToId: null,
  sealed: false,
  visible: "",
  persistTimer: null,
});

const REPLY_PREFIX = "[[reply:";
const REPLY_RE = /^\s*\[\[reply:\s*#?([A-Za-z0-9_]{3,40})\s*\]\]\s*/;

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

/** Remove control markers ([[silent]], [[split]]) from bot text. */
export function stripMarkers(text: string): string {
  return stripSilent(text.split(SPLIT).join(""));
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
      .select({ authorKind: messages.authorKind, authorId: messages.authorId, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), isNull(messages.taskId), ne(messages.authorKind, "system")))
      .orderBy(desc(messages.id))
      .limit(60);
    // A turn may post several bubbles: adjacent messages of the same bot count as one.
    const turns = recent.filter((m, i) => !(m.authorKind === "bot" && recent[i - 1]?.authorKind === "bot" && recent[i - 1]?.authorId === m.authorId));
    const since = Date.now() - 60_000;
    const botMessagesLastMinute = turns.filter((m) => m.authorKind === "bot" && m.createdAt.getTime() >= since).length;
    let consecutive = 0;
    for (const m of turns) {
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
      promptLines.push(`(Nachricht ${shortRef(m.row.id)} von ${m.authorName}${m.row.replyToId ? `, Antwort auf ${shortRef(m.row.replyToId)}` : ""})`);
      promptLines.push(textOf(m.row.parts as MessagePart[]) || "(ohne Text)");
      for (const p of m.row.parts as MessagePart[]) if (p.type === "attachment") promptLines.push(`[Anhang: ${p.name}]`);
    } else if (named.length) {
      promptLines.push(conv.kind === "group" ? `Neue Nachrichten in der Gruppe „${conv.title}“:` : "Neue Nachrichten:");
      for (const m of named) promptLines.push(formatMessageLine(m));
    }
    for (const t of sys) promptLines.push(`[System] ${t}`);

    // Quote the waking message when it is ambiguous what the answer refers to.
    const fromOthers = fresh.filter((m) => (m.authorKind === "user" || m.authorKind === "bot") && !(m.authorKind === "bot" && m.authorId === bot.id));
    const trigger = fromOthers[fromOthers.length - 1];
    const replyTrigger = trigger ? { id: trigger.id, force: conv.kind === "group" || fromOthers.length > 1 } : null;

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
      replyTrigger,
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
    replyTrigger?: { id: string; force: boolean } | null;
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
    run.replyTrigger = opts.replyTrigger ?? null;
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
    const bubble = newBubble();
    const run: Run = {
      ...r,
      runId: newId("run"),
      syncedUpTo: null,
      bubble,
      bubbles: [bubble],
      toolCalls: new Map(),
      splitCarry: new Map(),
      rawText: new Map(),
      replyTrigger: null,
      finalText: null,
      error: null,
      interrupted: false,
      ended: false,
      lastEventAt: Date.now(),
      chain: Promise.resolve(),
      done: deferred<RunResult>(),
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

  // ---------------------------------------------------------------- bubbles

  /** Create the chat message for a bubble on first content (status streaming). */
  private async ensureMessage(run: Run, b: Bubble = run.bubble): Promise<MessageRow | null> {
    if (run.kind === "oneshot" || !run.conversationId) return null;
    if (b.message) return b.message;
    if (run.kind === "main" && b === run.bubbles[0] && !b.replyToId && run.replyTrigger) {
      b.replyToId = (await this.shouldQuote(run.conversationId, run.replyTrigger)) ? run.replyTrigger.id : null;
    }
    b.message = await this.core.chat.createMessage({
      conversationId: run.conversationId,
      userId: run.userId,
      taskId: run.taskId,
      author: { kind: "bot", id: run.botId },
      replyToId: b.replyToId,
      parts: [],
      status: "streaming",
      silentPreview: true,
    });
    return b.message;
  }

  /** Quote when forced (group / several new messages) or the trigger is no longer the latest message. */
  private async shouldQuote(conversationId: string, trigger: { id: string; force: boolean }): Promise<boolean> {
    if (trigger.force) return true;
    const [latest] = await this.core.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), isNull(messages.taskId), ne(messages.authorKind, "system")))
      .orderBy(desc(messages.id))
      .limit(1);
    return Boolean(latest && latest.id !== trigger.id);
  }

  private schedulePersist(b: Bubble) {
    if (b.persistTimer || !b.message || b.sealed) return;
    b.persistTimer = setTimeout(() => {
      b.persistTimer = null;
      if (!b.message || b.sealed) return;
      void this.core.db
        .update(messages)
        .set({ parts: this.visibleParts(b) })
        .where(eq(messages.id, b.message.id))
        .catch(() => {});
    }, 1500);
    b.persistTimer.unref?.();
  }

  /** Parts with withheld marker prefixes blanked. */
  private visibleParts(b: Bubble): MessagePart[] {
    return b.parts.map((p, i) => (b.held.has(i) && p.type === "text" ? { ...p, text: "" } : p));
  }

  /** Final parts of a bubble: markers stripped, empty text parts dropped. */
  private finalParts(b: Bubble): MessagePart[] {
    return b.parts
      .map((p) => (p.type === "text" ? { ...p, text: stripMarkers(p.text) } : p))
      .filter((p) => p.type !== "text" || p.text.length > 0);
  }

  private publishUpdated(run: Run, b: Bubble = run.bubble) {
    if (!b.message) return;
    this.core.hub.publish(run.userId, {
      type: "message.updated",
      message: {
        id: b.message.id,
        conversationId: b.message.conversationId,
        taskId: b.message.taskId,
        author: { kind: "bot", id: run.botId },
        replyToId: b.replyToId,
        parts: b.sealed ? this.finalParts(b) : this.visibleParts(b),
        reactions: [],
        status: b.sealed ? "done" : "streaming",
        createdAt: b.message.createdAt.toISOString(),
      },
    });
  }

  private bubbleHasText(b: Bubble): boolean {
    return b.parts.some((p, i) => p.type === "text" && !b.held.has(i) && stripMarkers(p.text).length > 0);
  }

  /**
   * Close a bubble: persist final parts (status) or delete it when it has neither visible text nor steps.
   * Returns the stored row (null if deleted / never created).
   */
  private async closeBubble(run: Run, b: Bubble, status: "done" | "error"): Promise<MessageRow | null> {
    if (b.persistTimer) clearTimeout(b.persistTimer);
    b.persistTimer = null;
    for (const i of [...b.held]) await this.releaseHeld(run, b, i, false);
    b.sealed = true;
    const parts = this.finalParts(b);
    const visible = textOf(parts).trim();
    const hasSteps = parts.some((p) => p.type !== "text");
    if (!visible && !hasSteps) {
      if (b.message) await this.core.chat.deleteMessage(b.message, run.userId);
      b.message = null;
      return null;
    }
    b.visible = visible;
    let row: MessageRow;
    if (b.message) {
      row = await this.core.chat.updateMessage(b.message, { parts, status }, run.userId);
    } else {
      row = await this.core.chat.createMessage({
        conversationId: run.conversationId!,
        userId: run.userId,
        taskId: run.taskId,
        author: { kind: "bot", id: run.botId },
        replyToId: b.replyToId,
        parts,
        status,
        silentPreview: true,
      });
    }
    b.message = row;
    if (run.kind === "main" && run.conversationId) await this.core.chat.touchConversation(run.conversationId, parts);
    return row;
  }

  /** Finish the current bubble (main runs) and continue in a new one. */
  private async seal(run: Run) {
    const b = run.bubble;
    await this.closeBubble(run, b, "done");
    run.bubble = newBubble();
    run.bubbles.push(run.bubble);
  }

  /** Persist a change to an already closed bubble (e.g. a parallel tool ended after the split). */
  private async refreshClosed(run: Run, b: Bubble) {
    if (!b.message) return;
    b.message = await this.core.chat.updateMessage(b.message, { parts: this.finalParts(b) }, run.userId);
  }

  // ---------------------------------------------------------------- text streaming

  /** Text delta through the [[split]] handling (marker may be cut across deltas). */
  private async onText(run: Run, key: string, delta: string) {
    run.rawText.set(key, (run.rawText.get(key) ?? "") + delta);
    let buf = (run.splitCarry.get(key) ?? "") + delta;
    run.splitCarry.delete(key);
    for (;;) {
      const i = buf.indexOf(SPLIT);
      if (i < 0) break;
      await this.appendVisible(run, key, buf.slice(0, i), true);
      if (run.kind === "main") await this.seal(run);
      else await this.appendVisible(run, key, "\n\n", true);
      buf = buf.slice(i + SPLIT.length);
    }
    for (let k = Math.min(buf.length, SPLIT.length - 1); k > 0; k--) {
      if (SPLIT.startsWith(buf.slice(-k))) {
        run.splitCarry.set(key, buf.slice(-k));
        buf = buf.slice(0, -k);
        break;
      }
    }
    if (buf) await this.appendVisible(run, key, buf, true);
  }

  /** Flush withheld partial split markers (they were plain text after all). */
  private async flushCarry(run: Run, key?: string) {
    for (const [k, rest] of [...run.splitCarry]) {
      if (key !== undefined && k !== key) continue;
      run.splitCarry.delete(k);
      await this.appendVisible(run, k, rest, true);
    }
  }

  /** Append to the current bubble and publish what may be shown now. */
  private async appendVisible(run: Run, key: string, text: string, isText: boolean) {
    if (!text) return;
    const b = run.bubble;
    if (run.kind === "oneshot") {
      this.appendText(b, key, text, isText);
      return;
    }
    const msg = await this.ensureMessage(run, b);
    if (!msg) return;
    const { index, publish } = this.appendText(b, key, text, isText);
    let out = publish;
    if (out === null && isText && b.held.has(index) && !this.markerPending(this.partText(b, index), run.kind === "main" && this.isFirstText(b, index))) {
      out = await this.releaseHeld(run, b, index, true);
    }
    if (out !== null && out.length > 0) {
      this.core.hub.publish(run.userId, {
        type: "message.delta",
        conversationId: msg.conversationId,
        messageId: msg.id,
        partIndex: index,
        partType: isText ? "text" : "thinking",
        text: out,
      });
    }
    this.schedulePersist(b);
  }

  private partText(b: Bubble, i: number): string {
    const p = b.parts[i];
    return p && (p.type === "text" || p.type === "thinking") ? p.text : "";
  }

  private isFirstText(b: Bubble, index: number): boolean {
    return b.parts.findIndex((p) => p.type === "text") === index;
  }

  /** True while the text could still turn out to be a marker: exactly [[silent]] or a leading [[reply:#ref]]. */
  private markerPending(text: string, allowReply: boolean): boolean {
    const t = text.trimStart();
    if (t.length === 0) return true;
    if (t.trimEnd().length <= SILENT.length && SILENT.startsWith(t.trimEnd())) return true;
    if (allowReply) {
      if (t.length < REPLY_PREFIX.length && REPLY_PREFIX.startsWith(t)) return true;
      if (t.startsWith(REPLY_PREFIX) && !t.includes("]]") && t.length < 64) return true;
    }
    return false;
  }

  /**
   * Stop withholding a text part: apply a leading [[reply:#ref]] (sets the bubble's replyToId) and
   * return the text to publish now.
   */
  private async releaseHeld(run: Run, b: Bubble, index: number, publishReply: boolean): Promise<string> {
    b.held.delete(index);
    const part = b.parts[index];
    if (part?.type !== "text") return "";
    const m = REPLY_RE.exec(part.text);
    if (m && run.kind === "main" && run.conversationId && this.isFirstText(b, index)) {
      part.text = part.text.slice(m[0].length);
      const target = await this.core.chat.resolveMessageRef(run.conversationId, m[1]!);
      if (target && target.id !== b.replyToId) {
        b.replyToId = target.id;
        if (b.message) {
          await this.core.db.update(messages).set({ replyToId: target.id }).where(eq(messages.id, b.message.id));
          b.message = { ...b.message, replyToId: target.id };
          if (publishReply) this.publishUpdated(run, b);
        }
      }
    }
    return part.text;
  }

  /** Append streamed text to a bubble; returns what may be published now (withholds possible markers). */
  private appendText(b: Bubble, key: string, text: string, isText: boolean): { index: number; publish: string | null } {
    const map = isText ? b.textKeys : b.thinkingKeys;
    let index = map.get(key);
    if (index === undefined) {
      text = text.replace(/^\s+/, "");
      if (!text) return { index: -1, publish: null };
      b.parts.push(isText ? { type: "text", text: "" } : { type: "thinking", text: "" });
      index = b.parts.length - 1;
      map.set(key, index);
      if (isText) b.held.add(index);
    }
    const part = b.parts[index]!;
    if (part.type !== "text" && part.type !== "thinking") return { index, publish: null };
    part.text += text;
    if (!isText) return { index, publish: text };
    // Withheld parts are released by the caller once they cannot become a marker anymore.
    if (b.held.has(index)) return { index, publish: null };
    return { index, publish: text };
  }

  /** Text of all bubbles of a run (markers stripped). */
  private runText(run: Run): string {
    return run.bubbles
      .flatMap((b) => b.parts)
      .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
      .map((p) => stripMarkers(p.text))
      .filter(Boolean)
      .join("\n");
  }

  /** Before a new step (tool, thinking) in a main run: a bubble with finished text is closed first. */
  private async beforeStep(run: Run) {
    await this.flushCarry(run);
    if (run.kind === "main" && this.bubbleHasText(run.bubble)) await this.seal(run);
  }

  // ---------------------------------------------------------------- live notices (undo)

  /** Append a notice to the running main-session answer of this bot/session. Returns the message id or null. */
  async attachNotice(botId: string, sessionKey: string, part: MessagePart): Promise<string | null> {
    const run = [...this.runs.values()].find((r) => r.kind === "main" && r.botId === botId && r.sessionKey === sessionKey && !r.ended);
    if (!run) return null;
    const d = deferred<string | null>();
    this.enqueue(run, async () => {
      if (run.ended) return d.resolve(null);
      await this.flushCarry(run);
      const b = run.bubble;
      const msg = await this.ensureMessage(run, b);
      if (!msg) return d.resolve(null);
      b.parts.push(part);
      this.publishUpdated(run, b);
      this.schedulePersist(b);
      d.resolve(msg.id);
    });
    void run.done.promise.then(() => d.resolve(null));
    return d.promise;
  }

  /** Change parts of a message that a running turn still holds in memory. False if no run holds it. */
  async patchLiveMessage(messageId: string, fn: (p: MessagePart) => MessagePart): Promise<boolean> {
    for (const run of this.runs.values()) {
      for (const b of run.bubbles) {
        if (b.message?.id !== messageId) continue;
        b.parts = b.parts.map(fn);
        if (b.sealed) await this.refreshClosed(run, b);
        else {
          this.publishUpdated(run, b);
          this.schedulePersist(b);
        }
        return true;
      }
    }
    return false;
  }

  private setActivity(run: Run, activity: "thinking" | "working" | "idle") {
    if (run.kind !== "main" || !run.botId || !run.conversationId) return;
    this.core.hub.publish(run.userId, { type: "bot.activity", conversationId: run.conversationId, botId: run.botId, activity });
  }

  private async handleEvent(run: Run, ev: BotEvent) {
    if (run.ended) return;
    switch (ev.type) {
      case "text.delta":
        await this.onText(run, ev.messageKey, ev.text);
        return;
      case "thinking.delta": {
        if (run.kind === "oneshot") return;
        if (!run.bubble.thinkingKeys.has(ev.messageKey)) await this.beforeStep(run);
        await this.appendVisible(run, ev.messageKey, ev.text, false);
        return;
      }
      case "text.done": {
        const raw = run.rawText.get(ev.messageKey) ?? "";
        if (ev.text && ev.text.startsWith(raw) && ev.text.length > raw.length) await this.onText(run, ev.messageKey, ev.text.slice(raw.length));
        await this.flushCarry(run, ev.messageKey);
        const b = run.bubble;
        const idx = b.textKeys.get(ev.messageKey);
        if (idx !== undefined && b.held.has(idx) && !this.markerPending(this.partText(b, idx), false)) {
          await this.releaseHeld(run, b, idx, false);
          this.publishUpdated(run, b);
        }
        return;
      }
      case "tool.start": {
        if (run.kind === "oneshot") return;
        await this.beforeStep(run);
        const b = run.bubble;
        await this.ensureMessage(run, b);
        b.parts.push({
          type: "tool",
          callId: ev.callId,
          tool: ev.tool,
          title: ev.title || ev.tool,
          input: ev.input,
          status: "running",
          startedAt: new Date().toISOString(),
        });
        run.toolCalls.set(ev.callId, { bubble: b, index: b.parts.length - 1 });
        this.publishUpdated(run, b);
        this.schedulePersist(b);
        if (run.kind === "main" && run.botId) {
          await this.core.bots.setStatus({ id: run.botId, userId: run.userId }, "working");
          this.setActivity(run, "working");
        }
        if (run.kind === "task" && run.taskId) void this.core.tasks.touchOutput(run.taskId, `▶ ${ev.title || ev.tool}`);
        return;
      }
      case "tool.update": {
        const ref = run.toolCalls.get(ev.callId);
        const part = ref ? ref.bubble.parts[ref.index] : undefined;
        if (!ref || part?.type !== "tool") return;
        part.output = truncate(`${part.output ?? ""}${ev.output}`, TOOL_OUTPUT_MAX);
        this.schedulePersist(ref.bubble);
        return;
      }
      case "tool.end": {
        const ref = run.toolCalls.get(ev.callId);
        const part = ref ? ref.bubble.parts[ref.index] : undefined;
        if (!ref || part?.type !== "tool") return;
        part.status = ev.status;
        part.endedAt = new Date().toISOString();
        if (ev.output !== undefined) part.output = truncate(ev.output, TOOL_OUTPUT_MAX);
        if (ref.bubble.sealed) await this.refreshClosed(run, ref.bubble);
        else {
          this.publishUpdated(run, ref.bubble);
          this.schedulePersist(ref.bubble);
        }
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
        if (ev.finalText && run.rawText.size === 0) await this.onText(run, "final", ev.finalText);
        run.finalText = ev.finalText ?? null;
        await this.finish(run, ev.reason);
        return;
      }
    }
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
    if (run.watchdog) clearInterval(run.watchdog);
    this.runs.delete(run.runId);
    await this.core.approvals.cancelForRun(run.runId).catch(() => {});
    if (run.interrupted && reason !== "error") reason = "interrupted";
    let messageId: string | null = null;
    let visible = "";
    try {
      await this.flushCarry(run);
      // Steps still running when the turn ends are closed.
      const now = new Date().toISOString();
      for (const b of run.bubbles) {
        for (const p of b.parts) {
          if (p.type === "tool" && p.status === "running") {
            p.status = reason === "completed" ? "done" : "error";
            p.endedAt = now;
          }
        }
      }
      if (run.kind === "oneshot") {
        visible = this.runText(run);
      } else if (run.kind === "main") {
        ({ messageId, visible } = await this.finishMainMessage(run, reason));
      } else {
        messageId = await this.finishTaskMessage(run);
        visible = this.runText(run);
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
    run.done.resolve({ reason, text: run.kind === "main" ? visible : visible || run.finalText || "", messageId, error: run.error });
  }

  private async finishMainMessage(run: Run, reason: RunResult["reason"]): Promise<{ messageId: string | null; visible: string }> {
    const conv = run.conversationId ? await this.core.chat.conversationById(run.conversationId) : undefined;
    if (!conv) return { messageId: null, visible: "" };
    const last = run.bubble;
    const hadText = this.runText(run).length > 0;
    if (run.error && reason !== "interrupted") last.parts.push({ type: "text", text: `⚠️ ${run.error}` });
    await this.closeBubble(run, last, run.error && !hadText ? "error" : "done");
    const shown = run.bubbles.filter((b) => b.message && b.visible);
    const visible = shown.map((b) => b.visible).join("\n").trim();
    const lastRow = [...run.bubbles].reverse().find((b) => b.message)?.message ?? null;
    if (!lastRow) return { messageId: null, visible };
    const lastShown = shown[shown.length - 1];
    if (lastShown && !this.core.hub.isFocused(run.userId, conv.id)) {
      const bot = run.botId ? await this.core.bots.byId(run.botId) : undefined;
      const muted = Boolean((conv.settings as { muted?: boolean } | null)?.muted);
      if (!muted) void this.core.push.botMessage(run.userId, bot?.name ?? "Bot", lastShown.visible, conv.id).catch(() => {});
    }
    // Bot → bot in groups (loop protection counts the whole turn as one message).
    if (visible && conv.kind === "group") {
      const firstReply = run.bubbles.find((b) => b.message && b.replyToId)?.replyToId ?? null;
      const turnMsg: MessageRow = { ...lastRow, replyToId: lastRow.replyToId ?? firstReply, parts: [{ type: "text", text: visible }] };
      void this.onNewMessage(conv, turnMsg).catch((e) => log.warn("wake after bot message failed", e));
    }
    void this.core.summaries.maybeUpdate(conv.id).catch(() => {});
    return { messageId: lastRow.id, visible };
  }

  private async finishTaskMessage(run: Run): Promise<string | null> {
    const b = run.bubble;
    if (run.error) b.parts.push({ type: "text", text: `⚠️ ${run.error}` });
    if (!b.message && b.parts.length === 0) return null;
    const row = await this.closeBubble(run, b, run.error ? "error" : "done");
    return row?.id ?? null;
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
      for (const b of r.bubbles) if (b.persistTimer) clearTimeout(b.persistTimer);
    }
  }
}
