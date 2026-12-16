import { mkdir } from "node:fs/promises";
import { ulid } from "ulid";
import type { BotEvent, BoxEvent, TurnStartParams } from "@bibubots/shared";
import { boxPath } from "../config.js";
import { errMsg, log } from "../log.js";
import { writeSkills } from "./skills.js";
import type { ApprovalDecision, HarnessAdapter, HarnessTurn, TurnParams } from "./types.js";

interface Run {
  runId: string;
  params: TurnParams;
  abort: AbortController;
  turn: HarnessTurn | null;
  approvals: Map<string, (d: ApprovalDecision) => void>;
  ended: boolean;
  /** Reason forced by the run manager (budget → limit, interrupt → interrupted). */
  forcedReason: "interrupted" | "limit" | null;
  budgetTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
}

export type AdapterResolver = (kind: TurnStartParams["harness"]["kind"]) => HarnessAdapter;

/**
 * Runs keyed by runId. Several runs may be active at the same time (main sessions + tasks).
 * Guarantees exactly one `turn.end` per run and a budget watchdog.
 */
export class RunManager {
  private runs = new Map<string, Run>();

  constructor(
    private readonly emit: (e: BoxEvent) => void,
    private readonly adapterFor: AdapterResolver,
  ) {}

  get activeCount(): number {
    return this.runs.size;
  }

  start(params: TurnStartParams): boolean {
    if (this.runs.has(params.runId)) return false;
    const run: Run = {
      runId: params.runId,
      params: { ...params, localCwd: boxPath(params.cwd) },
      abort: new AbortController(),
      turn: null,
      approvals: new Map(),
      ended: false,
      forcedReason: null,
      budgetTimer: null,
      killTimer: null,
    };
    this.runs.set(run.runId, run);
    if (params.budgetSeconds && params.budgetSeconds > 0) {
      run.budgetTimer = setTimeout(() => {
        log.warn("run budget exceeded", { runId: run.runId, budgetSeconds: params.budgetSeconds });
        this.send(run, { type: "error", message: `Zeitbudget von ${params.budgetSeconds} s überschritten, Runde wird beendet.`, retryable: false });
        void this.stop(run, "limit");
      }, params.budgetSeconds * 1000);
      run.budgetTimer.unref?.();
    }
    void this.execute(run);
    return true;
  }

  async interrupt(runId: string): Promise<boolean> {
    const run = this.runs.get(runId);
    if (!run) return false;
    await this.stop(run, "interrupted");
    return true;
  }

  async steer(runId: string, text: string): Promise<boolean> {
    const run = this.runs.get(runId);
    if (!run?.turn || run.ended) return false;
    try {
      return await run.turn.steer(text);
    } catch (e) {
      log.warn("steer failed", { runId, error: errMsg(e) });
      return false;
    }
  }

  answerApproval(runId: string, requestId: string, decision: ApprovalDecision): boolean {
    const run = this.runs.get(runId);
    const resolve = run?.approvals.get(requestId);
    if (!run || !resolve) return false;
    run.approvals.delete(requestId);
    resolve(decision);
    return true;
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.runs.values()].map((r) => this.stop(r, "interrupted")));
  }

  private send(run: Run, event: BotEvent): void {
    if (run.ended) return;
    if (event.type === "turn.end") run.ended = true;
    this.emit({ type: "run.event", runId: run.runId, event });
  }

  private async stop(run: Run, reason: "interrupted" | "limit"): Promise<void> {
    if (run.ended) return;
    run.forcedReason ??= reason;
    for (const [id, resolve] of run.approvals) {
      resolve({ decision: "deny", message: "Runde wurde abgebrochen." });
      run.approvals.delete(id);
    }
    try {
      await run.turn?.interrupt();
    } catch (e) {
      log.warn("interrupt failed", { runId: run.runId, error: errMsg(e) });
    }
    // Hard stop if the harness does not finish on its own.
    if (!run.killTimer) {
      run.killTimer = setTimeout(() => {
        if (run.ended) return;
        log.warn("run did not stop in time, aborting", { runId: run.runId });
        run.abort.abort();
        setTimeout(() => this.finish(run, { type: "turn.end", reason: run.forcedReason ?? "interrupted" }), 3000).unref?.();
      }, 10_000);
      run.killTimer.unref?.();
    }
  }

  private finish(run: Run, end?: Extract<BotEvent, { type: "turn.end" }>): void {
    if (!run.ended) this.send(run, end ?? { type: "turn.end", reason: run.forcedReason ?? "completed" });
    if (run.budgetTimer) clearTimeout(run.budgetTimer);
    if (run.killTimer) clearTimeout(run.killTimer);
    for (const resolve of run.approvals.values()) resolve({ decision: "deny", message: "Runde beendet." });
    run.approvals.clear();
    if (!run.abort.signal.aborted) run.abort.abort();
    this.runs.delete(run.runId);
  }

  private async execute(run: Run): Promise<void> {
    const { params } = run;
    try {
      await mkdir(params.localCwd, { recursive: true });
      if (params.skills.length) await writeSkills(params.localCwd, params.skills);
      const adapter = this.adapterFor(params.harness.kind);
      run.turn = adapter.startTurn({
        runId: run.runId,
        params,
        signal: run.abort.signal,
        requestApproval: (ask) =>
          new Promise<ApprovalDecision>((resolve) => {
            if (run.ended || run.abort.signal.aborted) {
              resolve({ decision: "deny", message: "Runde beendet." });
              return;
            }
            const requestId = `apr_${ulid()}`;
            run.approvals.set(requestId, resolve);
            this.send(run, { type: "approval.request", requestId, tool: ask.tool, input: ask.input, summary: ask.summary, risk: ask.risk });
          }),
      });
      if (run.forcedReason) await run.turn.interrupt().catch(() => undefined);
      for await (const event of run.turn.events) {
        if (event.type === "turn.end") {
          const reason = run.forcedReason && event.reason !== "error" ? run.forcedReason : event.reason;
          this.finish(run, { ...event, reason });
          return;
        }
        this.send(run, event);
      }
      this.finish(run);
    } catch (e) {
      log.error("run failed", { runId: run.runId, error: errMsg(e) });
      this.send(run, { type: "error", message: errMsg(e), retryable: false });
      this.finish(run, { type: "turn.end", reason: run.forcedReason ?? "error" });
    }
  }
}
