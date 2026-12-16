import type { BotEvent } from "@bibubots/shared";
import { clipOutput, commandRisk, toolTitle } from "../titles.js";
import {
  CodexNotifications as N,
  type CodexRateLimitSnapshot,
  type CodexRateLimitWindow,
  type CodexThreadItem,
  type CodexTokenUsageBreakdown,
  type CodexTurn,
} from "./protocol.js";

type TurnEnd = Extract<BotEvent, { type: "turn.end" }>;
type Usage = Extract<BotEvent, { type: "usage" }>;

function windowLabel(w: CodexRateLimitWindow, fallback: string): string {
  const mins = w.windowDurationMins ?? 0;
  if (!mins) return fallback;
  if (mins === 300) return "5h";
  if (mins === 10080) return "Woche";
  if (mins % 1440 === 0) return `${mins / 1440} Tage`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins} min`;
}

export function rateLimitsToUsage(snap: CodexRateLimitSnapshot): Usage | null {
  const limits: NonNullable<Usage["limits"]> = [];
  const prefix = snap.limitName ? `${snap.limitName} ` : "";
  for (const [w, fb] of [
    [snap.primary, "primär"],
    [snap.secondary, "sekundär"],
  ] as const) {
    if (!w) continue;
    limits.push({
      label: `${prefix}${windowLabel(w, fb)}`,
      usedPercent: w.usedPercent,
      ...(w.resetsAt ? { resetsAt: new Date(w.resetsAt * 1000).toISOString() } : {}),
    });
  }
  return limits.length ? { type: "usage", limits } : null;
}

function isUsageLimit(info: unknown): boolean {
  if (info === "usageLimitExceeded") return true;
  return !!info && typeof info === "object" && "usageLimitExceeded" in info;
}

/** Native tool name + input for a Codex item that is a tool step, or null. */
function toolOf(item: CodexThreadItem): { tool: string; input: unknown } | null {
  switch (item.type) {
    case "commandExecution": {
      const it = item as Extract<CodexThreadItem, { type: "commandExecution" }>;
      return { tool: "shell", input: { command: it.command, cwd: it.cwd } };
    }
    case "fileChange": {
      const it = item as Extract<CodexThreadItem, { type: "fileChange" }>;
      return { tool: "apply_patch", input: { changes: it.changes.map((c) => ({ path: c.path, kind: c.kind.type })) } };
    }
    case "mcpToolCall": {
      const it = item as Extract<CodexThreadItem, { type: "mcpToolCall" }>;
      return { tool: `mcp__${it.server}__${it.tool}`, input: it.arguments };
    }
    case "dynamicToolCall": {
      const it = item as Extract<CodexThreadItem, { type: "dynamicToolCall" }>;
      return { tool: it.tool, input: it.arguments };
    }
    case "webSearch":
      return { tool: "web_search", input: { query: (item as { query?: string }).query } };
    case "imageView":
      return { tool: "image_view", input: { path: (item as { path?: string }).path } };
    default:
      return null;
  }
}

/**
 * Maps Codex notifications of one turn (already filtered by threadId) to BotEvents.
 * Exported for unit tests.
 */
export class CodexTurnMapper {
  private lastAgentText = "";
  private usage = { input: 0, output: 0, seen: false };
  private items = new Map<string, CodexThreadItem>();
  turnId: string | null = null;

  item(id: string): CodexThreadItem | undefined {
    return this.items.get(id);
  }

  map(method: string, params: Record<string, unknown>): { events: BotEvent[]; end?: TurnEnd } {
    const events: BotEvent[] = [];
    switch (method) {
      case N.turnStarted: {
        const turn = params.turn as CodexTurn | undefined;
        if (turn?.id) this.turnId = turn.id;
        break;
      }
      case N.agentMessageDelta:
        events.push({ type: "text.delta", messageKey: String(params.itemId), text: String(params.delta ?? "") });
        break;
      case N.reasoningSummaryDelta:
      case N.reasoningTextDelta:
        events.push({ type: "thinking.delta", messageKey: String(params.itemId), text: String(params.delta ?? "") });
        break;
      case N.commandOutputDelta:
        events.push({ type: "tool.update", callId: String(params.itemId), output: String(params.delta ?? "") });
        break;
      case N.turnPlanUpdated: {
        const plan = (params.plan as Array<{ step: string; status: string }> | undefined) ?? [];
        events.push({
          type: "plan",
          entries: plan.map((p) => ({
            content: p.step,
            status: p.status === "completed" ? "completed" : p.status === "inProgress" ? "in_progress" : "pending",
          })),
        });
        break;
      }
      case N.itemStarted: {
        const item = params.item as CodexThreadItem;
        this.items.set(item.id, item);
        const t = toolOf(item);
        if (t) events.push({ type: "tool.start", callId: item.id, tool: t.tool, title: toolTitle(t.tool, t.input), input: t.input });
        break;
      }
      case N.itemCompleted: {
        const item = params.item as CodexThreadItem;
        this.items.set(item.id, item);
        events.push(...this.completeItem(item));
        break;
      }
      case N.tokenUsageUpdated: {
        const last = (params.tokenUsage as { last?: CodexTokenUsageBreakdown } | undefined)?.last;
        if (last) {
          this.usage.input += last.inputTokens;
          this.usage.output += last.outputTokens + (last.reasoningOutputTokens ?? 0);
          this.usage.seen = true;
        }
        break;
      }
      case N.rateLimitsUpdated: {
        const u = rateLimitsToUsage(params.rateLimits as CodexRateLimitSnapshot);
        if (u) events.push(u);
        break;
      }
      case N.error: {
        const err = params.error as { message?: string } | undefined;
        if (params.willRetry) break;
        events.push({ type: "error", message: err?.message ?? "Codex-Fehler", retryable: false });
        break;
      }
      case N.turnCompleted: {
        const turn = params.turn as CodexTurn;
        if (this.usage.seen) events.push({ type: "usage", inputTokens: this.usage.input, outputTokens: this.usage.output });
        const finalText = this.lastAgentText || undefined;
        let end: TurnEnd;
        if (turn.status === "completed") end = { type: "turn.end", reason: "completed", ...(finalText ? { finalText } : {}) };
        else if (turn.status === "interrupted") end = { type: "turn.end", reason: "interrupted", ...(finalText ? { finalText } : {}) };
        else {
          if (turn.error?.message) events.push({ type: "error", message: turn.error.message, retryable: false });
          end = { type: "turn.end", reason: isUsageLimit(turn.error?.codexErrorInfo) ? "limit" : "error" };
        }
        return { events, end };
      }
    }
    return { events };
  }

  private completeItem(item: CodexThreadItem): BotEvent[] {
    const out: BotEvent[] = [];
    switch (item.type) {
      case "agentMessage": {
        const it = item as Extract<CodexThreadItem, { type: "agentMessage" }>;
        if (it.text) {
          this.lastAgentText = it.text;
          out.push({ type: "text.done", messageKey: it.id, text: it.text });
        }
        return out;
      }
      case "commandExecution": {
        const it = item as Extract<CodexThreadItem, { type: "commandExecution" }>;
        const status = it.status === "declined" ? "denied" : it.status === "failed" || (it.exitCode ?? 0) !== 0 ? "error" : "done";
        out.push({ type: "tool.end", callId: it.id, status, output: clipOutput(it.aggregatedOutput ?? "") });
        return out;
      }
      case "fileChange": {
        const it = item as Extract<CodexThreadItem, { type: "fileChange" }>;
        const status = it.status === "declined" ? "denied" : it.status === "failed" ? "error" : "done";
        out.push({ type: "tool.end", callId: it.id, status, output: clipOutput(it.changes.map((c) => c.diff).join("\n")) });
        if (status === "done") {
          for (const c of it.changes) {
            out.push({ type: "file.change", path: c.path, change: c.kind.type === "add" ? "create" : c.kind.type === "delete" ? "delete" : "edit" });
          }
        }
        return out;
      }
      case "mcpToolCall": {
        const it = item as Extract<CodexThreadItem, { type: "mcpToolCall" }>;
        const text = it.error?.message ?? (it.result?.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : `[${c.type}]`)).join("\n");
        out.push({ type: "tool.end", callId: it.id, status: it.status === "failed" || it.error ? "error" : "done", output: clipOutput(text) });
        return out;
      }
      default: {
        if (toolOf(item)) {
          const failed = (item as { status?: string; success?: boolean | null }).status === "failed" || (item as { success?: boolean | null }).success === false;
          out.push({ type: "tool.end", callId: item.id, status: failed ? "error" : "done" });
        }
        return out;
      }
    }
  }
}

/** German approval summary + risk for a Codex approval request. */
export function commandApprovalInfo(params: Record<string, unknown>, item: CodexThreadItem | undefined) {
  const command = String(params.command ?? (item && item.type === "commandExecution" ? (item as { command: string }).command : "") ?? "");
  const network = params.networkApprovalContext as { host?: string; protocol?: string } | undefined;
  if (network?.host) {
    return { summary: `Netzwerkzugriff auf ${network.host}${network.protocol ? ` (${network.protocol})` : ""}`, risk: "external" as const, input: params };
  }
  const reason = params.reason ? ` (${String(params.reason)})` : "";
  return { summary: `Befehl ausführen: ${command}${reason}`, risk: commandRisk(command), input: { command, cwd: params.cwd } };
}

export function fileChangeApprovalInfo(params: Record<string, unknown>, item: CodexThreadItem | undefined) {
  const changes = item && item.type === "fileChange" ? (item as Extract<CodexThreadItem, { type: "fileChange" }>).changes : [];
  const deletes = changes.some((c) => c.kind.type === "delete");
  const files = changes.map((c) => c.path).join(", ") || String(params.grantRoot ?? "");
  return {
    summary: `Dateien ändern: ${files}${params.reason ? ` (${String(params.reason)})` : ""}`,
    risk: deletes ? ("destructive" as const) : ("write" as const),
    input: { changes: changes.map((c) => ({ path: c.path, kind: c.kind.type, diff: c.diff })) },
  };
}
