import { MCP_SERVER_NAME, type BotEvent } from "@bibubots/shared";
import { usage } from "../../db/schema.js";
import { newId } from "../../ids.js";
import { errorMessage, logger, truncate } from "../../util.js";
import { ensureMessage, publishUpdated, refreshClosed, schedulePersist, setActivity } from "./bubbles.js";
import { appendVisible, flushCarry, onText, onTextDone } from "./stream.js";
import { isChatTool, TOOL_OUTPUT_MAX, type Run, type RunHost, type RunResult } from "./types.js";

const log = logger("orchestrator");

export interface EventHost extends RunHost {
  finish(run: Run, reason: RunResult["reason"]): Promise<void>;
  saveHarnessSession(run: Run, patch: { nativeSessionId?: string; lastSyncedMessageId?: string | null }): Promise<void>;
}

/**
 * Before a new step (tool, thinking): flush a partial split marker. Task runs keep one bubble; main
 * runs collect steps in the working bubble until send_message.
 */
async function beforeStep(host: EventHost, run: Run) {
  await flushCarry(host.core, run);
}

/** Apply one harness event to a run (called in order via the run's chain). */
export async function handleEvent(host: EventHost, run: Run, ev: BotEvent) {
  const { core } = host;
  if (run.ended) return;
  switch (ev.type) {
    case "text.delta":
      await onText(core, run, ev.messageKey, ev.text);
      return;
    case "thinking.delta": {
      if (run.kind === "oneshot") return;
      if (!run.bubble.thinkingKeys.has(ev.messageKey)) await beforeStep(host, run);
      await appendVisible(core, run, ev.messageKey, ev.text, false);
      return;
    }
    case "text.done":
      await onTextDone(core, run, ev.messageKey, ev.text, (b) => publishUpdated(core, run, b));
      return;
    case "tool.start": {
      if (run.kind === "oneshot") return;
      // Chat tools (send_message, chat_react) are talking, not work: not part of the worklog.
      if (run.kind === "main" && isChatTool(ev.tool, ev.input, ev.title)) return;
      await beforeStep(host, run);
      const b = run.bubble;
      await ensureMessage(core, run, b);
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
      publishUpdated(core, run, b);
      schedulePersist(core, b);
      if (run.kind === "main" && run.botId) {
        await core.bots.setStatus({ id: run.botId, userId: run.userId }, "working");
        setActivity(core, run, "working");
      }
      if (run.kind === "task" && run.taskId) void core.tasks.touchOutput(run.taskId, `▶ ${ev.title || ev.tool}`);
      return;
    }
    case "tool.update": {
      const ref = run.toolCalls.get(ev.callId);
      const part = ref ? ref.bubble.parts[ref.index] : undefined;
      if (!ref || part?.type !== "tool") return;
      part.output = truncate(`${part.output ?? ""}${ev.output}`, TOOL_OUTPUT_MAX);
      schedulePersist(core, ref.bubble);
      return;
    }
    case "tool.end": {
      const ref = run.toolCalls.get(ev.callId);
      const part = ref ? ref.bubble.parts[ref.index] : undefined;
      if (!ref || part?.type !== "tool") return;
      part.status = ev.status;
      part.endedAt = new Date().toISOString();
      if (ev.output !== undefined) part.output = truncate(ev.output, TOOL_OUTPUT_MAX);
      if (ref.bubble.sealed) await refreshClosed(core, run, ref.bubble);
      else {
        publishUpdated(core, run, ref.bubble);
        schedulePersist(core, ref.bubble);
      }
      return;
    }
    case "plan":
    case "file.change":
      return;
    case "approval.request":
      await handleHarnessApproval(host, run, ev);
      return;
    case "usage": {
      if (!run.botId) return;
      await core.db.insert(usage).values({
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
    case "session":
      if (run.kind === "oneshot") return;
      await host.saveHarnessSession(run, { nativeSessionId: ev.nativeSessionId });
      return;
    case "error":
      run.error = ev.message;
      if (!ev.retryable) log.warn(`run ${run.runId} error: ${ev.message}`);
      return;
    case "turn.end":
      // Main runs keep the final text for the fallback answer (finish), task/oneshot runs stream it now.
      if (ev.finalText && run.rawText.size === 0 && run.kind !== "main") await onText(core, run, "final", ev.finalText);
      run.finalText = ev.finalText ?? null;
      await host.finish(run, ev.reason);
      return;
  }
}

async function handleHarnessApproval(host: EventHost, run: Run, ev: Extract<BotEvent, { type: "approval.request" }>) {
  const { core } = host;
  const answer = (decision: "allow" | "deny", message?: string) =>
    core.boxes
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
  if (await core.settings.killed(run.userId)) {
    await answer("deny", "Not-Aus ist aktiv.");
    return;
  }
  const outcome = await core.approvals.request({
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
  await core.audit({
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
