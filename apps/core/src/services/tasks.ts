import { taskDir, type Effort } from "@bibubots/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { BoxRef } from "../box/manager.js";
import type { Core } from "../core.js";
import { harnessSessions, tasks } from "../db/schema.js";
import { newId } from "../ids.js";
import { errorMessage, HttpError, logger, notFound, truncate } from "../util.js";
import type { RunResult } from "./orchestrator.js";
import { toTask, type BotRow, type TaskRow } from "./serialize.js";

const log = logger("tasks");

export const ACTIVE_TASK_STATUSES = ["queued", "running", "waiting"] as const;

export interface TaskStartInput {
  title: string;
  prompt: string;
  harness?: string;
  model?: string;
  effort?: Effort;
  budgetSeconds?: number;
}

/** Background tasks: own harness session per task, limits, budget, results back into the main chat. */
export class TaskService {
  private runByTask = new Map<string, string>();
  private budgetTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private followUps = new Map<string, string[]>();
  private endReason = new Map<string, { status: "cancelled" | "error"; message: string }>();
  private pendingResume = new Set<string>();

  constructor(private core: Core) {}

  async get(userId: string, id: string): Promise<TaskRow> {
    const [row] = await this.core.db.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
    if (!row) throw notFound("Auftrag");
    return row;
  }

  async byId(id: string): Promise<TaskRow | undefined> {
    const [row] = await this.core.db.select().from(tasks).where(eq(tasks.id, id));
    return row;
  }

  async list(userId: string, opts: { botId?: string; status: "active" | "all" }): Promise<TaskRow[]> {
    const conds = [eq(tasks.userId, userId)];
    if (opts.botId) conds.push(eq(tasks.botId, opts.botId));
    if (opts.status === "active") conds.push(inArray(tasks.status, [...ACTIVE_TASK_STATUSES]));
    return this.core.db
      .select()
      .from(tasks)
      .where(and(...conds))
      .orderBy(desc(tasks.createdAt))
      .limit(200);
  }

  async activeCount(userId: string): Promise<number> {
    const rows = await this.core.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), inArray(tasks.status, [...ACTIVE_TASK_STATUSES])));
    return rows.length;
  }

  private async publish(row: TaskRow) {
    this.core.hub.publish(row.userId, { type: "task.updated", task: toTask(row) });
    if (row.cardMessageId) {
      const msg = await this.core.chat.messageRow(row.cardMessageId);
      if (msg) await this.core.chat.updateMessage(msg, {}, row.userId);
    }
  }

  private async update(id: string, set: Partial<typeof tasks.$inferInsert>): Promise<TaskRow | undefined> {
    const [row] = await this.core.db.update(tasks).set(set).where(eq(tasks.id, id)).returning();
    if (row) await this.publish(row);
    return row;
  }

  /** task_start from a bot's main session (depth 1: tasks cannot start tasks). */
  async start(ctx: { userId: string; bot: BotRow; conversationId: string; callerTaskId: string | null }, input: TaskStartInput): Promise<TaskRow> {
    if (ctx.callerTaskId) throw new HttpError(400, "Aufträge dürfen keine weiteren Aufträge starten.");
    if (await this.core.settings.killed(ctx.userId)) throw new HttpError(409, "Not-Aus ist aktiv.");
    const settings = await this.core.settings.instance();
    const active = await this.activeCount(ctx.userId);
    if (active >= settings.limits.maxTasksPerUser) {
      throw new HttpError(409, `Es laufen bereits ${active} Aufträge (Limit ${settings.limits.maxTasksPerUser}). Warte, bis einer fertig ist.`);
    }
    const harnessId = input.harness ?? ctx.bot.harness;
    const harness = settings.harnesses.find((h) => h.id === harnessId);
    if (!harness || !harness.enabled) throw new HttpError(400, `Harness „${harnessId}“ ist nicht verfügbar.`);
    const model = input.model ?? (harnessId === ctx.bot.harness ? ctx.bot.model : "default");
    const budget = Math.min(input.budgetSeconds ?? settings.limits.taskBudgetSeconds, 4 * 3600);
    const id = newId("tsk");
    const [row] = await this.core.db
      .insert(tasks)
      .values({
        id,
        userId: ctx.userId,
        botId: ctx.bot.id,
        conversationId: ctx.conversationId,
        title: input.title,
        prompt: input.prompt,
        harness: harnessId,
        model,
        effort: input.effort ?? null,
        status: "queued",
        budgetSeconds: budget,
      })
      .returning();
    const card = await this.core.chat.createMessage({
      conversationId: ctx.conversationId,
      userId: ctx.userId,
      author: { kind: "bot", id: ctx.bot.id },
      parts: [{ type: "task", taskId: id }],
    });
    await this.core.db.update(tasks).set({ cardMessageId: card.id }).where(eq(tasks.id, id));
    const task = { ...row!, cardMessageId: card.id };
    this.core.hub.publish(ctx.userId, { type: "task.updated", task: toTask(task) });
    void this.runTurn(task, ctx.bot, task.prompt, false).catch((e) => log.error(`task ${id} start failed`, e));
    return task;
  }

  private async runTurn(task: TaskRow, bot: BotRow, text: string, resume: boolean) {
    const settings = await this.core.settings.instance();
    const harness = settings.harnesses.find((h) => h.id === task.harness);
    if (!harness) {
      await this.finalize(task.id, { reason: "error", text: "", messageId: null, error: "Harness nicht verfügbar." });
      return;
    }
    const box = await this.core.boxes.boxForBot(bot);
    try {
      await this.core.boxes.ensureOnline(box, this.core.config.boxWaitMs);
    } catch (e) {
      await this.finalize(task.id, { reason: "error", text: "", messageId: null, error: errorMessage(e) });
      return;
    }
    const startedAt = task.startedAt ?? new Date();
    const current = await this.update(task.id, { status: "running", startedAt });
    if (!current) return;
    const elapsed = Math.floor((Date.now() - startedAt.getTime()) / 1000);
    const remaining = Math.max(30, task.budgetSeconds - elapsed);
    this.armBudget(task.id, remaining);
    let resumeSessionId: string | undefined;
    if (resume) {
      const [hs] = await this.core.db
        .select()
        .from(harnessSessions)
        .where(and(eq(harnessSessions.botId, bot.id), eq(harnessSessions.sessionKey, task.id), eq(harnessSessions.harness, harness.id)));
      resumeSessionId = hs?.nativeSessionId ?? undefined;
    }
    const run = await this.core.orchestrator.launch({
      kind: "task",
      bot,
      harness,
      model: task.model,
      effort: task.effort,
      boxId: box.id,
      conversationId: task.conversationId,
      taskId: task.id,
      sessionKey: task.id,
      cwd: taskDir(bot.id, task.id),
      prompt: { text: resume ? text : `Auftrag: ${task.title}\n\n${text}`, images: [], files: [] },
      ...(resumeSessionId ? { resumeSessionId } : {}),
      budgetSeconds: remaining,
    });
    if (!run) return;
    this.runByTask.set(task.id, run.runId);
    void run.done.promise.then((result) => this.onRunEnd(task.id, bot, result));
  }

  private armBudget(taskId: string, seconds: number) {
    const old = this.budgetTimers.get(taskId);
    if (old) clearTimeout(old);
    const timer = setTimeout(() => {
      this.endReason.set(taskId, { status: "error", message: "Zeitbudget überschritten." });
      void this.interrupt(taskId);
    }, seconds * 1000);
    timer.unref?.();
    this.budgetTimers.set(taskId, timer);
  }

  private async interrupt(taskId: string) {
    const runId = this.runByTask.get(taskId);
    const run = runId ? this.core.orchestrator.runs.get(runId) : undefined;
    if (run) await this.core.orchestrator.interruptRun(run);
    else {
      const reason = this.endReason.get(taskId);
      await this.finalize(taskId, { reason: "interrupted", text: "", messageId: null, error: reason?.message ?? null });
    }
  }

  private async onRunEnd(taskId: string, bot: BotRow, result: RunResult) {
    this.runByTask.delete(taskId);
    const forced = this.endReason.get(taskId);
    const queued = this.followUps.get(taskId) ?? [];
    if (!forced && queued.length && result.reason === "completed") {
      this.followUps.delete(taskId);
      const task = await this.byId(taskId);
      if (task) {
        await this.runTurn(task, bot, queued.join("\n\n"), true);
        return;
      }
    }
    await this.finalize(taskId, result);
  }

  private async finalize(taskId: string, result: RunResult) {
    const task = await this.byId(taskId);
    if (!task || !ACTIVE_TASK_STATUSES.includes(task.status as (typeof ACTIVE_TASK_STATUSES)[number])) return;
    const timer = this.budgetTimers.get(taskId);
    if (timer) clearTimeout(timer);
    this.budgetTimers.delete(taskId);
    this.followUps.delete(taskId);
    this.pendingResume.delete(taskId);
    const forced = this.endReason.get(taskId);
    this.endReason.delete(taskId);
    let status: "done" | "error" | "cancelled";
    let resultText: string;
    if (forced?.status === "cancelled") {
      status = "cancelled";
      resultText = forced.message;
    } else if (forced?.status === "error") {
      status = "error";
      resultText = `${forced.message}${result.text ? `\n\nZwischenstand:\n${result.text}` : ""}`;
    } else if (result.reason === "completed" && !result.error) {
      status = "done";
      resultText = result.text || "(kein Ergebnis-Text)";
    } else if (result.reason === "interrupted") {
      status = "cancelled";
      resultText = result.text || "Abgebrochen.";
    } else {
      status = "error";
      resultText = result.error ?? (result.reason === "limit" ? "Limit des Harness erreicht." : "Fehler im Auftrag.");
    }
    const row = await this.update(taskId, { status, result: truncate(resultText, 20000), endedAt: new Date() });
    if (!row) return;
    await this.core.screens.releaseTask(row).catch(() => {});
    if (status === "done") void this.core.push.taskDone(row).catch(() => {});
    if (forced?.status === "cancelled") return;
    const text =
      status === "done"
        ? `Auftrag „${row.title}“ (${row.id}) ist fertig.\nErgebnis:\n${truncate(resultText, 12000)}\n\nBerichte der Person kurz im Chat.`
        : status === "cancelled"
          ? `Auftrag „${row.title}“ (${row.id}) wurde abgebrochen.`
          : `Auftrag „${row.title}“ (${row.id}) ist fehlgeschlagen: ${truncate(resultText, 2000)}\nSag der Person kurz Bescheid.`;
    await this.core.orchestrator.systemInput(row.userId, row.botId, text, row.conversationId);
  }

  async cancel(userId: string, id: string, reason = "Abgebrochen."): Promise<TaskRow> {
    const task = await this.get(userId, id);
    if (!ACTIVE_TASK_STATUSES.includes(task.status as (typeof ACTIVE_TASK_STATUSES)[number])) return task;
    this.endReason.set(id, { status: "cancelled", message: reason });
    if (this.runByTask.has(id)) await this.interrupt(id);
    else await this.finalize(id, { reason: "interrupted", text: "", messageId: null, error: null });
    return (await this.byId(id)) ?? task;
  }

  /** Extra instruction to a running task: steer if the harness can, else run after the current turn. */
  async message(userId: string, id: string, text: string) {
    const task = await this.get(userId, id);
    if (!ACTIVE_TASK_STATUSES.includes(task.status as (typeof ACTIVE_TASK_STATUSES)[number])) {
      throw new HttpError(409, "Der Auftrag ist bereits beendet.");
    }
    const runId = this.runByTask.get(id);
    const run = runId ? this.core.orchestrator.runs.get(runId) : undefined;
    if (run && run.harness.supportsSteer) {
      try {
        const res = await this.core.boxes.call(run.boxId, "turn.steer", { runId: run.runId, text });
        if (res.accepted) return;
      } catch {
        // fall back to queue
      }
    }
    const list = this.followUps.get(id) ?? [];
    list.push(text);
    this.followUps.set(id, list);
  }

  async touchOutput(taskId: string, line: string) {
    await this.core.db.update(tasks).set({ lastOutput: truncate(line, 500) }).where(eq(tasks.id, taskId));
  }

  async cancelForBot(botId: string, reason: string) {
    const rows = await this.core.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.botId, botId), inArray(tasks.status, [...ACTIVE_TASK_STATUSES])));
    for (const t of rows) await this.cancel(t.userId, t.id, reason);
  }

  async cancelAll(userId: string | null, reason: string) {
    const conds = [inArray(tasks.status, [...ACTIVE_TASK_STATUSES])];
    if (userId) conds.push(eq(tasks.userId, userId));
    const rows = await this.core.db.select().from(tasks).where(and(...conds));
    for (const t of rows) await this.cancel(t.userId, t.id, reason);
  }

  /** Startup: tasks that were running resume when their box comes back, others end with an error. */
  async recover() {
    const rows = await this.core.db.select().from(tasks).where(inArray(tasks.status, [...ACTIVE_TASK_STATUSES]));
    for (const t of rows) {
      const [hs] = await this.core.db
        .select()
        .from(harnessSessions)
        .where(and(eq(harnessSessions.botId, t.botId), eq(harnessSessions.sessionKey, t.id)));
      if (hs?.nativeSessionId) {
        this.pendingResume.add(t.id);
      } else {
        await this.finalize(t.id, { reason: "error", text: "", messageId: null, error: "Durch einen Neustart des Servers abgebrochen." });
      }
    }
    if (this.pendingResume.size) await this.core.scheduler.enqueue("tasks.resumeTimeout", {}, new Date(Date.now() + 10 * 60_000));
  }

  async onBoxOnline(box: BoxRef) {
    for (const id of [...this.pendingResume]) {
      const task = await this.byId(id);
      if (!task || task.userId !== box.userId) continue;
      const bot = await this.core.bots.byId(task.botId);
      if (!bot) continue;
      const own = await this.core.boxes.boxForBot(bot);
      if (own.id !== box.boxId) continue;
      this.pendingResume.delete(id);
      log.info(`resuming task ${id}`);
      await this.runTurn(task, bot, "Der Server wurde neu gestartet. Setze den Auftrag fort und liefere am Ende das Ergebnis.", true);
    }
  }

  async resumeTimeout() {
    for (const id of [...this.pendingResume]) {
      await this.finalize(id, { reason: "error", text: "", messageId: null, error: "Box nach dem Neustart nicht erreichbar." });
    }
  }

  async setWaiting(taskId: string, waiting: boolean) {
    const task = await this.byId(taskId);
    if (!task) return;
    if (waiting && task.status === "running") await this.update(taskId, { status: "waiting" });
    if (!waiting && task.status === "waiting") await this.update(taskId, { status: "running" });
  }

  runningCount(): number {
    return this.runByTask.size;
  }

  shutdown() {
    for (const t of this.budgetTimers.values()) clearTimeout(t);
  }
}
