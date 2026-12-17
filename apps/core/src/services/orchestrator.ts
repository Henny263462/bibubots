import type { BoxEvent, MessagePart } from "@bibubots/shared";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { BoxRef } from "../box/manager.js";
import type { Core } from "../core.js";
import { bots, messages } from "../db/schema.js";
import { errorMessage, logger } from "../util.js";
import { saveHarnessSession, nameMessages, newMessagesFor } from "./orchestrator/context.js";
import { handleEvent, type EventHost } from "./orchestrator/events.js";
import { finishRun } from "./orchestrator/finish.js";
import { launchRun, oneShotRun, type LaunchOpts } from "./orchestrator/launch.js";
import { ReactionNotices } from "./orchestrator/reactions.js";
import { attachNotice, patchLiveMessage, patchLiveParts, sendMessage } from "./orchestrator/send.js";
import { startMainTurn } from "./orchestrator/turn.js";
import type { MainSession, Run, RunResult } from "./orchestrator/types.js";
import { formatMessageLine } from "./prompt.js";
import { textOf, type ConversationRow, type MessageRow } from "./serialize.js";
import { decideWake } from "./wake.js";

export { stripMarkers, stripSilent, type Bubble, type Run, type RunKind, type RunResult } from "./orchestrator/types.js";

const log = logger("orchestrator");

/**
 * Turns messages into harness turns, streams BotEvents into chat messages, runs tasks and one-shots.
 * The heavy lifting lives in ./orchestrator/*: turn start (turn.ts), launch, events, chat messages
 * (send.ts, bubbles.ts, stream.ts), finishing and reaction notices.
 */
export class Orchestrator implements EventHost {
  readonly runs = new Map<string, Run>();
  private sessions = new Map<string, MainSession>();
  private reactions: ReactionNotices;

  constructor(readonly core: Core) {
    this.reactions = new ReactionNotices(core, (userId, botId, text, conversationId) => this.systemInput(userId, botId, text, conversationId));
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
    // A turn may post several messages: adjacent messages of the same bot count as one.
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

  /** System event into the bot's main session (task result, routine, screen conflict, bot DM, reaction). */
  async systemInput(userId: string, botId: string, text: string, conversationId?: string) {
    const convId = conversationId ?? (await this.core.chat.directConversation(botId))?.id;
    if (!convId) return;
    const s = this.sessionFor(userId, botId, convId);
    s.systemInputs.push(text);
    void this.pump(s);
  }

  /** The person reacted to a bot's message: tell the bot (debounced). */
  onUserReaction(userId: string, msg: MessageRow, emoji: string) {
    this.reactions.onUserReaction(userId, msg, emoji);
  }

  /** Harnesses with `supportsSteer` take new input during a running turn; others queue it. */
  private async trySteer(s: MainSession): Promise<boolean> {
    const run = s.runId ? this.runs.get(s.runId) : undefined;
    if (!run || run.ended || !run.harness.supportsSteer) return false;
    try {
      const fresh = await newMessagesFor(this.core, s, run.syncedUpTo, false);
      if (fresh.length === 0) return true;
      const text = (await nameMessages(this.core, s.userId, fresh)).map((m) => formatMessageLine(m)).join("\n");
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

  async pump(s: MainSession) {
    if (s.runId || s.starting) return;
    if (!s.pendingWake && s.systemInputs.length === 0) return;
    s.starting = true;
    let run: Run | undefined;
    try {
      run = await startMainTurn(this, s);
    } catch (e) {
      log.error(`turn start failed for ${s.key}`, e);
    } finally {
      s.starting = false;
    }
    // The run may have ended while we were still starting; its done-handler could not pump then.
    if (run?.ended && !s.runId) void this.pump(s);
  }

  // ---------------------------------------------------------------- runs

  /** Create the run, MCP token and call turn.start (a rejected start ends the run with an error). */
  async launch(opts: LaunchOpts): Promise<Run | null> {
    return launchRun(this, opts);
  }

  /** End a run from core side (box gone, start failed, timeout). */
  fail(run: Run, message: string) {
    if (run.ended) return;
    run.error = message;
    this.enqueue(run, () => this.finish(run, "error"));
  }

  enqueue(run: Run, fn: () => Promise<void>) {
    run.chain = run.chain.then(fn).catch((e) => log.error(`run ${run.runId} handler failed`, e));
  }

  async finish(run: Run, reason: RunResult["reason"]) {
    await finishRun(this, run, reason);
  }

  async saveHarnessSession(run: Run, patch: { nativeSessionId?: string; lastSyncedMessageId?: string | null }) {
    await saveHarnessSession(this.core, run, patch);
  }

  // ---------------------------------------------------------------- chat from a running turn

  /** `send_message`: post a finished message from the bot's running main turn (or standalone). */
  async sendMessage(opts: { userId: string; botId: string; sessionKey: string; conversationId: string; text: string; replyTo?: string; extra?: MessagePart[] }) {
    return sendMessage(this, opts);
  }

  /** Append a notice to the running main-session answer of this bot/session. Returns the message id or null. */
  async attachNotice(botId: string, sessionKey: string, part: MessagePart): Promise<string | null> {
    return attachNotice(this, botId, sessionKey, part);
  }

  /** Change parts of a message that a running turn still holds in memory. False if no run holds it. */
  async patchLiveMessage(messageId: string, fn: (p: MessagePart) => MessagePart): Promise<boolean> {
    return patchLiveMessage(this, messageId, fn);
  }

  async patchLiveParts(messageId: string, fn: (parts: MessagePart[]) => MessagePart[]): Promise<boolean> {
    return patchLiveParts(this, messageId, fn);
  }

  // ---------------------------------------------------------------- box events

  private onBoxEvent(box: BoxRef, evt: BoxEvent) {
    switch (evt.type) {
      case "run.event": {
        const run = this.runs.get(evt.runId);
        if (!run || run.boxId !== box.boxId) return;
        run.lastEventAt = Date.now();
        this.enqueue(run, () => handleEvent(this, run, evt.event));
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

  private dropQueued(match: (s: MainSession) => boolean) {
    for (const s of this.sessions.values()) {
      if (!match(s)) continue;
      s.pendingWake = false;
      s.systemInputs = [];
    }
  }

  /** Stop button: interrupt all bot turns in a conversation and drop queued input. */
  async stopConversation(conversationId: string) {
    this.dropQueued((s) => s.conversationId === conversationId);
    // Look up runs directly: a turn that is still starting has no session runId yet.
    for (const run of [...this.runs.values()]) {
      if (run.kind === "main" && run.conversationId === conversationId) await this.interruptRun(run);
    }
  }

  async stopBot(botId: string) {
    this.dropQueued((s) => s.botId === botId);
    for (const run of [...this.runs.values()]) if (run.botId === botId && run.kind === "main") await this.interruptRun(run);
  }

  /** Kill switch: stop all runs (and tasks) of a user, or of everyone when userId is null. */
  async killAll(userId: string | null) {
    this.dropQueued((s) => !userId || s.userId === userId);
    for (const run of [...this.runs.values()]) {
      if (userId && run.userId !== userId) continue;
      await this.interruptRun(run);
    }
    await this.core.tasks.cancelAll(userId, "Not-Aus");
  }

  /** One-off turn without a bot (drafts, summaries). Returns the final text. */
  async oneShot(opts: { userId: string; systemPrompt: string; prompt: string; timeoutMs: number; harnessId?: string; model?: string; botId?: string }): Promise<string> {
    return oneShotRun(this, opts);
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
    this.reactions.shutdown();
    for (const r of this.runs.values()) {
      if (r.watchdog) clearInterval(r.watchdog);
      for (const b of r.bubbles) if (b.persistTimer) clearTimeout(b.persistTimer);
    }
  }
}
