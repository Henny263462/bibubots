import type { Message, ServerEvent } from "@bibubots/shared";

/**
 * Client-side durations for tool steps. The contract has no timestamps per tool call, so we
 * measure what we observe live: first seen running → first seen finished. Steps that finished
 * before this tab saw them have no duration.
 */
const timings = new Map<string, { start: number; end?: number }>();
const MAX = 2000;

function track(m: Message) {
  const now = Date.now();
  for (const p of m.parts) {
    if (p.type !== "tool") continue;
    const t = timings.get(p.callId);
    if (p.status === "running") {
      if (!t) timings.set(p.callId, { start: now });
    } else if (t && t.end === undefined) {
      t.end = now;
    }
  }
  if (timings.size > MAX) {
    const drop = timings.size - MAX;
    let i = 0;
    for (const k of timings.keys()) {
      if (i++ >= drop) break;
      timings.delete(k);
    }
  }
}

export function trackStepTiming(e: ServerEvent) {
  if (e.type === "message.created" || e.type === "message.updated") track(e.message);
}

/** Duration in ms (running steps: elapsed so far), or null when unknown. */
export function stepDuration(callId: string, now = Date.now()): number | null {
  const t = timings.get(callId);
  if (!t) return null;
  return (t.end ?? now) - t.start;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return "< 1 s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${s % 60 ? `${s % 60} s` : ""}`.trim();
}
