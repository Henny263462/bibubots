import type { ApprovalAnswer, Decision, Risk } from "@bibubots/shared";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { Core } from "../core.js";
import { approvals, policyRules } from "../db/schema.js";
import { newId, sha256 } from "../ids.js";
import { deferred, HttpError, logger, notFound, stableStringify, type Deferred } from "../util.js";
import { evaluatePolicy, globMatch } from "./policy.js";
import { toApproval, type ApprovalRow } from "./serialize.js";

const log = logger("approvals");

export const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

export interface ApprovalRequest {
  userId: string;
  botId: string;
  taskId: string | null;
  conversationId: string | null;
  sessionKey: string | null;
  source: "harness" | "tool";
  tool: string;
  input: unknown;
  summary: string;
  risk: Risk;
  diff?: { before: string; after: string };
  runId?: string;
  requestId?: string;
  /** Force a human decision even if rules say allow (e.g. bots_update_instructions). */
  forceAsk?: boolean;
}

export type ApprovalOutcome =
  | { decision: "allow" | "deny"; approval?: undefined }
  | { decision: "ask"; approval: ApprovalRow; wait: (ms: number) => Promise<"allow" | "deny" | "timeout"> };

/** Central policy check + human approvals for harness tools and gateway tools. */
export class ApprovalService {
  private waiters = new Map<string, Deferred<"allow" | "deny">[]>();

  constructor(private core: Core) {}

  hashInput(tool: string, input: unknown) {
    return sha256(`${tool}:${stableStringify(input ?? null)}`);
  }

  async decide(q: { userId: string; botId: string | null; tool: string; risk: Risk }): Promise<Decision> {
    const rules = await this.core.db
      .select()
      .from(policyRules)
      .where(or(isNull(policyRules.userId), eq(policyRules.userId, q.userId)));
    return evaluatePolicy(
      rules.map((r) => ({ userId: r.userId, botId: r.botId, toolPattern: r.toolPattern, decision: r.decision as Decision })),
      q,
    );
  }

  /**
   * An earlier "ask" for the same bot + tool + input was allowed after the caller stopped waiting:
   * consume it so the retried call goes through.
   */
  private async consumePreApproved(req: ApprovalRequest): Promise<boolean> {
    const hash = this.hashInput(req.tool, req.input);
    const [row] = await this.core.db
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.botId, req.botId),
          eq(approvals.tool, req.tool),
          eq(approvals.inputHash, hash),
          eq(approvals.status, "allowed"),
          isNull(approvals.consumedAt),
          gt(approvals.decidedAt, new Date(Date.now() - 60 * 60 * 1000)),
        ),
      );
    if (!row) return false;
    await this.core.db.update(approvals).set({ consumedAt: new Date() }).where(eq(approvals.id, row.id));
    return true;
  }

  async request(req: ApprovalRequest): Promise<ApprovalOutcome> {
    const decision = req.forceAsk ? "ask" : await this.decide({ userId: req.userId, botId: req.botId, tool: req.tool, risk: req.risk });
    if (decision !== "ask") return { decision };
    if (await this.consumePreApproved(req)) return { decision: "allow" };
    const [row] = await this.core.db
      .insert(approvals)
      .values({
        id: newId("apr"),
        userId: req.userId,
        botId: req.botId,
        taskId: req.taskId,
        conversationId: req.conversationId,
        sessionKey: req.sessionKey,
        source: req.source,
        tool: req.tool,
        input: (req.input ?? null) as object,
        inputHash: this.hashInput(req.tool, req.input),
        summary: req.summary,
        diff: req.diff ?? null,
        risk: req.risk,
        status: "pending",
        runId: req.runId ?? null,
        requestId: req.requestId ?? null,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      })
      .returning();
    let approval = row!;
    const d = deferred<"allow" | "deny">();
    this.waiters.set(approval.id, [d]);
    // Card in the chat (own message so it never disappears with a silent turn).
    const convId = req.conversationId ?? (await this.core.chat.directConversation(req.botId))?.id;
    if (convId) {
      const msg = await this.core.chat.createMessage({
        conversationId: convId,
        userId: req.userId,
        author: { kind: "bot", id: req.botId },
        parts: [{ type: "approval", approvalId: approval.id }],
      });
      const [updated] = await this.core.db
        .update(approvals)
        .set({ messageId: msg.id, conversationId: convId })
        .where(eq(approvals.id, approval.id))
        .returning();
      approval = updated ?? approval;
    }
    this.core.hub.publish(req.userId, { type: "approval.updated", approval: toApproval(approval) });
    await this.core.bots.setStatus({ id: req.botId, userId: req.userId }, "waiting");
    if (req.taskId) await this.core.tasks.setWaiting(req.taskId, true);
    void this.core.push.approval(approval).catch((e) => log.warn("push failed", e));
    const id = approval.id;
    return {
      decision: "ask",
      approval,
      wait: (ms: number) =>
        new Promise((resolve) => {
          const timer = setTimeout(() => {
            this.removeWaiter(id, d);
            resolve("timeout");
          }, ms);
          timer.unref?.();
          d.promise.then((v) => {
            clearTimeout(timer);
            resolve(v);
          });
        }),
    };
  }

  private removeWaiter(id: string, d: Deferred<"allow" | "deny">) {
    const list = this.waiters.get(id)?.filter((x) => x !== d) ?? [];
    if (list.length) this.waiters.set(id, list);
    else this.waiters.delete(id);
  }

  async get(userId: string, id: string): Promise<ApprovalRow> {
    const [row] = await this.core.db.select().from(approvals).where(and(eq(approvals.id, id), eq(approvals.userId, userId)));
    if (!row) throw notFound("Freigabe");
    return row;
  }

  /** Human answer. allow_always also creates a bot-scoped allow rule (not for privilege). */
  async answer(userId: string, id: string, answer: ApprovalAnswer): Promise<ApprovalRow> {
    const row = await this.get(userId, id);
    if (row.status !== "pending") throw new HttpError(409, "Diese Freigabe ist bereits entschieden.");
    const allowed = answer !== "deny";
    const [updated] = await this.core.db
      .update(approvals)
      .set({ status: allowed ? "allowed" : "denied", decidedBy: userId, decidedAt: new Date() })
      .where(and(eq(approvals.id, id), eq(approvals.status, "pending")))
      .returning();
    if (!updated) throw new HttpError(409, "Diese Freigabe ist bereits entschieden.");
    if (answer === "allow_always" && row.risk !== "privilege") {
      const pattern = row.tool;
      const existing = await this.core.db
        .select()
        .from(policyRules)
        .where(and(eq(policyRules.userId, userId), eq(policyRules.botId, row.botId)));
      if (!existing.some((r) => r.decision === "allow" && globMatch(r.toolPattern, pattern))) {
        await this.core.db.insert(policyRules).values({
          id: newId("pol"),
          userId,
          botId: row.botId,
          toolPattern: pattern,
          decision: "allow",
          createdFrom: "approval",
        });
      }
    }
    await this.settle(updated, allowed ? "allow" : "deny");
    return updated;
  }

  /** Deliver a decision to whoever waits (gateway call, harness adapter) or run it deferred. */
  private async settle(row: ApprovalRow, decision: "allow" | "deny") {
    this.core.hub.publish(row.userId, { type: "approval.updated", approval: toApproval(row) });
    if (row.messageId) {
      const msg = await this.core.chat.messageRow(row.messageId);
      if (msg) await this.core.chat.updateMessage(msg, {}, row.userId);
    }
    const waiters = this.waiters.get(row.id) ?? [];
    this.waiters.delete(row.id);
    for (const w of waiters) w.resolve(decision);
    if (row.taskId) await this.core.tasks.setWaiting(row.taskId, false);
    if (row.source === "harness" && row.runId && row.requestId) {
      await this.core.orchestrator.answerHarnessApproval(row.runId, row.requestId, decision, row.status === "expired" ? "Freigabe abgelaufen." : undefined);
    } else if (row.source === "tool" && waiters.length === 0 && decision === "allow" && row.status === "allowed") {
      // Gateway call stopped waiting; execute now and report back to the bot.
      await this.core.db.update(approvals).set({ consumedAt: new Date() }).where(eq(approvals.id, row.id));
      void this.core.gateway.executeDeferred(row).catch((e) => log.warn("deferred tool failed", e));
    }
    const pending = await this.core.db
      .select({ id: approvals.id })
      .from(approvals)
      .where(and(eq(approvals.botId, row.botId), eq(approvals.status, "pending")));
    if (pending.length === 0) {
      const bot = await this.core.bots.byId(row.botId);
      if (bot && bot.status === "waiting") {
        await this.core.bots.setStatus(bot, this.core.orchestrator.isBotBusy(bot.id) ? "working" : "idle");
      }
    }
  }

  /** 24 h without an answer → expired (= denied). */
  async expireSweep(now = new Date()) {
    const rows = await this.core.db
      .update(approvals)
      .set({ status: "expired", decidedAt: now })
      .where(and(eq(approvals.status, "pending"), lt(approvals.expiresAt, now)))
      .returning();
    for (const r of rows) await this.settle(r, "deny");
    return rows.length;
  }

  async hasPending(botId: string): Promise<boolean> {
    const [row] = await this.core.db
      .select({ id: approvals.id })
      .from(approvals)
      .where(and(eq(approvals.botId, botId), eq(approvals.status, "pending")))
      .limit(1);
    return Boolean(row);
  }

  /** Deny all pending approvals of a run (run ended/interrupted). */
  async cancelForRun(runId: string) {
    const rows = await this.core.db
      .update(approvals)
      .set({ status: "denied", decidedAt: new Date() })
      .where(and(eq(approvals.runId, runId), eq(approvals.status, "pending")))
      .returning();
    for (const r of rows) {
      this.core.hub.publish(r.userId, { type: "approval.updated", approval: toApproval(r) });
      const waiters = this.waiters.get(r.id) ?? [];
      this.waiters.delete(r.id);
      for (const w of waiters) w.resolve("deny");
    }
  }
}
