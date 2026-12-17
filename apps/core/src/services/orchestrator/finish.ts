import type { Core } from "../../core.js";
import { logger } from "../../util.js";
import type { MessageRow } from "../serialize.js";
import { closeBubble, setActivity } from "./bubbles.js";
import { attachTrailing, postFallback } from "./send.js";
import { flushCarry, runText } from "./stream.js";
import type { Run, RunResult } from "./types.js";
import type { EventHost } from "./events.js";

const log = logger("orchestrator");

/** End a run: close its messages, persist the session cursor, reset status, resolve `done`. */
export async function finishRun(host: EventHost, run: Run, reason: RunResult["reason"]) {
  const { core } = host;
  if (run.ended) return;
  run.ended = true;
  if (run.watchdog) clearInterval(run.watchdog);
  host.runs.delete(run.runId);
  await core.approvals.cancelForRun(run.runId).catch(() => {});
  if (run.interrupted && reason !== "error") reason = "interrupted";
  let messageId: string | null = null;
  let visible = "";
  try {
    await flushCarry(core, run);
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
      visible = runText(run);
    } else if (run.kind === "main") {
      ({ messageId, visible } = await finishMainMessage(host, run, reason));
    } else {
      messageId = await finishTaskMessage(core, run);
      visible = runText(run);
    }
    if (run.kind !== "oneshot" && run.botId) {
      await host.saveHarnessSession(run, run.kind === "main" ? { lastSyncedMessageId: run.syncedUpTo } : {});
    }
    if (run.kind === "main" && run.botId) {
      const waiting = await core.approvals.hasPending(run.botId);
      await core.bots.setStatus({ id: run.botId, userId: run.userId }, run.error && !visible ? "error" : waiting ? "waiting" : "idle");
    }
  } catch (e) {
    log.error(`finishing run ${run.runId} failed`, e);
  }
  // Always clear the typing indicator, even if finishing failed above.
  setActivity(core, run, "idle");
  run.done.resolve({ reason, text: run.kind === "main" ? visible : visible || run.finalText || "", messageId, error: run.error });
}

/**
 * Main turn end:
 * - no send_message and not interrupted → the final assistant text is posted (fallback, [[split]]/[[reply:]] honoured)
 * - failure → the working message gets the error (status error if nothing was sent)
 * - otherwise leftover steps join the last sent message; a turn without any message leaves a hidden
 *   steps-only message (or nothing at all).
 */
async function finishMainMessage(host: EventHost, run: Run, reason: RunResult["reason"]): Promise<{ messageId: string | null; visible: string }> {
  const { core } = host;
  const conv = run.conversationId ? await core.chat.conversationById(run.conversationId) : undefined;
  if (!conv) return { messageId: null, visible: "" };
  if (run.sent.length === 0 && reason !== "interrupted") await postFallback(core, run);
  const w = run.bubble;
  const last = run.sent[run.sent.length - 1];
  let errorRow: MessageRow | null = null;
  if (run.error && reason !== "interrupted") {
    w.parts.push({ type: "text", text: `⚠️ ${run.error}` });
    errorRow = await closeBubble(core, run, w, last ? "done" : "error");
  } else if (last?.message) {
    await attachTrailing(core, run, w, last);
  } else {
    await closeBubble(core, run, w, "done");
  }
  const visible = run.sent.map((b) => b.visible).join("\n").trim();
  const lastRow = last?.message ?? null;
  // Bot → bot in groups (loop protection counts the whole turn as one message).
  if (visible && lastRow && conv.kind === "group") {
    const firstReply = run.sent.find((b) => b.replyToId)?.replyToId ?? null;
    const turnMsg: MessageRow = { ...lastRow, replyToId: lastRow.replyToId ?? firstReply, parts: [{ type: "text", text: visible }] };
    void host.onNewMessage(conv, turnMsg).catch((e) => log.warn("wake after bot message failed", e));
  }
  void core.summaries.maybeUpdate(conv.id).catch(() => {});
  return { messageId: lastRow?.id ?? errorRow?.id ?? null, visible };
}

async function finishTaskMessage(core: Core, run: Run): Promise<string | null> {
  const b = run.bubble;
  if (run.error) b.parts.push({ type: "text", text: `⚠️ ${run.error}` });
  if (!b.message && b.parts.length === 0) return null;
  const row = await closeBubble(core, run, b, run.error ? "error" : "done");
  return row?.id ?? null;
}
