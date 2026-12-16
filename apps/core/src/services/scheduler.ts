import { and, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Core } from "../core.js";
import { conversations, jobs, mcpTokens, messages, routines } from "../db/schema.js";
import { newId } from "../ids.js";
import { errorMessage, logger } from "../util.js";
import { buildContextPack } from "./prompt.js";

const log = logger("scheduler");

type JobRow = typeof jobs.$inferSelect;

const PERIODIC: Record<string, number> = {
  "approvals.expire": 60_000,
  cleanup: 60 * 60_000,
};

/** croner-driven routines + a `jobs` table with leases (FOR UPDATE SKIP LOCKED). */
export class Scheduler {
  private timers: ReturnType<typeof setInterval>[] = [];
  private ticking = false;

  constructor(private core: Core) {}

  async start() {
    for (const kind of Object.keys(PERIODIC)) {
      await this.core.db
        .insert(jobs)
        .values({ id: `job_periodic_${kind}`, kind, runAt: new Date(), payload: { periodic: true } })
        .onConflictDoNothing();
    }
    const main = setInterval(() => void this.tick(), 10_000);
    const screens = setInterval(() => void this.core.screens.tick().catch((e) => log.warn("screen tick failed", e)), 5_000);
    main.unref?.();
    screens.unref?.();
    this.timers.push(main, screens);
    void this.tick();
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  async enqueue(kind: string, payload: Record<string, unknown>, runAt = new Date()) {
    await this.core.db.insert(jobs).values({ id: newId("job"), kind, runAt, payload });
  }

  async tick(now = new Date()) {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.core.routines.runDue(now);
      for (const job of await this.claim(now)) await this.runJob(job);
    } catch (e) {
      log.error("tick failed", e);
    } finally {
      this.ticking = false;
    }
  }

  /** Claim due jobs with a 5-minute lease. Works on Postgres (multi-runner) and PGlite. */
  private async claim(now: Date): Promise<JobRow[]> {
    // Raw SQL params must be strings: postgres.js rejects Date objects here.
    const nowIso = now.toISOString();
    const leaseIso = new Date(now.getTime() + 5 * 60_000).toISOString();
    const rows = await this.core.database.rows<Record<string, unknown>>(sql`
      update ${jobs} set locked_until = ${leaseIso}::timestamptz, attempts = attempts + 1
      where id in (
        select id from ${jobs}
        where run_at <= ${nowIso}::timestamptz and (locked_until is null or locked_until < ${nowIso}::timestamptz)
        order by run_at
        limit 20
        for update skip locked
      )
      returning id`);
    const ids = rows.map((r) => String(r.id));
    if (ids.length === 0) return [];
    const out: JobRow[] = [];
    for (const id of ids) {
      const [row] = await this.core.db.select().from(jobs).where(eq(jobs.id, id));
      if (row) out.push(row);
    }
    return out;
  }

  private async runJob(job: JobRow) {
    const payload = (job.payload ?? {}) as Record<string, unknown>;
    try {
      switch (job.kind) {
        case "approvals.expire":
          await this.core.approvals.expireSweep();
          break;
        case "cleanup":
          await this.core.db.delete(mcpTokens).where(lt(mcpTokens.expiresAt, new Date()));
          await this.core.undo.cleanup();
          break;
        case "routine.run": {
          const [r] = await this.core.db.select().from(routines).where(eq(routines.id, String(payload.routineId)));
          if (r) await this.core.routines.run(r, true);
          break;
        }
        case "tasks.resumeTimeout":
          await this.core.tasks.resumeTimeout();
          break;
        case "summary.update":
          await this.core.summaries.update(String(payload.conversationId));
          break;
        default:
          log.warn(`unknown job kind ${job.kind}`);
      }
      const period = PERIODIC[job.kind];
      if (period && payload.periodic) {
        await this.core.db
          .update(jobs)
          .set({ runAt: new Date(Date.now() + period), lockedUntil: null, attempts: 0, lastError: null })
          .where(eq(jobs.id, job.id));
      } else {
        await this.core.db.delete(jobs).where(eq(jobs.id, job.id));
      }
    } catch (e) {
      log.warn(`job ${job.kind} failed: ${errorMessage(e)}`);
      if (job.attempts >= 5 && !payload.periodic) {
        await this.core.db.delete(jobs).where(eq(jobs.id, job.id));
      } else {
        await this.core.db
          .update(jobs)
          .set({ runAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** job.attempts) * 1000), lockedUntil: null, lastError: errorMessage(e) })
          .where(eq(jobs.id, job.id));
      }
    }
  }
}

/** Rolling conversation summaries (spec §5.4): refreshed every ~20 messages by a short one-shot of the bot's harness. */
export class SummaryService {
  private running = new Set<string>();
  private queued = new Set<string>();

  constructor(private core: Core) {}

  async maybeUpdate(conversationId: string) {
    const conv = await this.core.chat.conversationById(conversationId);
    if (!conv) return;
    const conds = [eq(messages.conversationId, conversationId), isNull(messages.taskId)];
    if (conv.summaryUpToMessageId) conds.push(gt(messages.id, conv.summaryUpToMessageId));
    const [n] = await this.core.db.select({ n: count() }).from(messages).where(and(...conds));
    if (Number(n?.n ?? 0) < 20 || this.running.has(conversationId) || this.queued.has(conversationId)) return;
    this.queued.add(conversationId);
    await this.core.scheduler.enqueue("summary.update", { conversationId });
  }

  async update(conversationId: string) {
    this.queued.delete(conversationId);
    if (this.running.has(conversationId)) return;
    const conv = await this.core.chat.conversationById(conversationId);
    if (!conv) return;
    const bots = await this.core.chat.botMembers(conversationId);
    const bot = bots.find((b) => b.id === conv.botId) ?? bots[0];
    if (!bot) return;
    const box = await this.core.boxes.boxForBot(bot);
    if (!this.core.boxes.isOnline(box.id)) return;
    this.running.add(conversationId);
    try {
      const recent = await this.core.chat.recentMessages(conversationId, 60, conv.summaryUpToMessageId);
      if (recent.length === 0) return;
      const pack = buildContextPack({
        summary: conv.summary,
        history: recent.map((row) => ({ row, authorName: row.authorKind === "user" ? "Person" : row.authorKind === "bot" ? "Bot" : "System" })),
        memories: [],
        files: [],
      });
      const text = await this.core.orchestrator.oneShot({
        userId: conv.userId,
        harnessId: bot.harness,
        model: bot.model,
        botId: bot.id,
        timeoutMs: 120_000,
        systemPrompt:
          "Du fasst einen Chatverlauf für das Gedächtnis eines Bots zusammen. Schreibe auf Deutsch, höchstens 15 Stichpunkte: Themen, Entscheidungen, offene Punkte, Vorlieben der Person. Keine Einleitung. Benutze keine Werkzeuge.",
        prompt: pack,
      });
      const summary = text.trim();
      if (!summary) return;
      const last = recent[recent.length - 1]!;
      await this.core.db
        .update(conversations)
        .set({ summary: summary.slice(0, 8000), summaryUpToMessageId: last.id })
        .where(eq(conversations.id, conversationId));
    } finally {
      this.running.delete(conversationId);
    }
  }
}
