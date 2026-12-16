/**
 * Screen lease state machine (spec §2 "Box und Bildschirme"). Pure: callers persist the state.
 *
 * - request: free → granted; held by someone else → conflict (main bot decides);
 *   held by a human → queued.
 * - A conflict without a decision for 30 s becomes "queued" (default: wait).
 * - Holder (bot) without activity for 120 s → automatic release; the next in line gets it.
 * - Human takeover always wins; the displaced holder is paused and gets the screen back on release.
 */

export type HolderKind = "none" | "session" | "task" | "human";

export interface LeaseHolder {
  kind: HolderKind;
  id: string | null;
  since: number | null;
  reason: string | null;
}

export interface LeaseRequester {
  kind: "session" | "task";
  id: string;
  reason: string;
}

export interface WaitingEntry extends LeaseRequester {
  at: number;
}

export interface LeaseState {
  holder: LeaseHolder;
  queue: WaitingEntry[];
  conflicts: WaitingEntry[];
  /** Holder displaced by a human takeover or a screen_assign. */
  paused: LeaseHolder | null;
  lastActivityAt: number;
}

export const LEASE_TIMING = {
  decisionMs: 30_000,
  idleMs: 120_000,
  humanIdleMs: 30 * 60_000,
};

export const NO_HOLDER: LeaseHolder = { kind: "none", id: null, since: null, reason: null };

export function emptyLease(now = Date.now()): LeaseState {
  return { holder: { ...NO_HOLDER }, queue: [], conflicts: [], paused: null, lastActivityAt: now };
}

export type LeaseEvent =
  | { type: "granted"; to: LeaseRequester }
  | { type: "conflict"; requester: LeaseRequester; holder: LeaseHolder }
  | { type: "queued"; requester: LeaseRequester; fromConflict: boolean }
  | { type: "released"; holder: LeaseHolder; auto: boolean }
  | { type: "paused"; holder: LeaseHolder };

export interface LeaseResult {
  state: LeaseState;
  events: LeaseEvent[];
}

const clone = (s: LeaseState): LeaseState => ({
  holder: { ...s.holder },
  queue: s.queue.map((q) => ({ ...q })),
  conflicts: s.conflicts.map((q) => ({ ...q })),
  paused: s.paused ? { ...s.paused } : null,
  lastActivityAt: s.lastActivityAt,
});

const without = (list: WaitingEntry[], id: string) => list.filter((e) => e.id !== id);

function grant(s: LeaseState, to: LeaseRequester, now: number, events: LeaseEvent[]) {
  s.holder = { kind: to.kind, id: to.id, since: now, reason: to.reason };
  s.queue = without(s.queue, to.id);
  s.conflicts = without(s.conflicts, to.id);
  s.lastActivityAt = now;
  events.push({ type: "granted", to: { kind: to.kind, id: to.id, reason: to.reason } });
}

/** Give the screen to the next one in line (paused holder first), or leave it free. */
function grantNext(s: LeaseState, now: number, events: LeaseEvent[]) {
  if (s.paused && s.paused.kind !== "none" && s.paused.kind !== "human" && s.paused.id) {
    const p = s.paused;
    s.paused = null;
    grant(s, { kind: p.kind as "session" | "task", id: p.id!, reason: p.reason ?? "" }, now, events);
    return;
  }
  s.paused = null;
  const next = s.queue[0];
  if (next) {
    grant(s, next, now, events);
    return;
  }
  s.holder = { ...NO_HOLDER };
}

export function isHolder(state: LeaseState, id: string): boolean {
  return state.holder.kind !== "none" && state.holder.kind !== "human" && state.holder.id === id;
}

export function request(state: LeaseState, req: LeaseRequester, now = Date.now()): LeaseResult & { result: "granted" | "queued" | "conflict" } {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  if (s.holder.kind === "none") {
    grant(s, req, now, events);
    return { state: s, events, result: "granted" };
  }
  if (s.holder.id === req.id && s.holder.kind === req.kind) {
    s.lastActivityAt = now;
    return { state: s, events, result: "granted" };
  }
  if (s.queue.some((q) => q.id === req.id)) return { state: s, events, result: "queued" };
  if (s.conflicts.some((q) => q.id === req.id)) return { state: s, events, result: "conflict" };
  if (s.holder.kind === "human") {
    s.queue.push({ ...req, at: now });
    events.push({ type: "queued", requester: req, fromConflict: false });
    return { state: s, events, result: "queued" };
  }
  s.conflicts.push({ ...req, at: now });
  events.push({ type: "conflict", requester: req, holder: { ...s.holder } });
  return { state: s, events, result: "conflict" };
}

/** Holder (or waiting participant) gives up the screen. */
export function release(state: LeaseState, id: string, now = Date.now()): LeaseResult {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  s.queue = without(s.queue, id);
  s.conflicts = without(s.conflicts, id);
  if (s.paused?.id === id) s.paused = null;
  if (s.holder.id === id && s.holder.kind !== "human") {
    events.push({ type: "released", holder: { ...s.holder }, auto: false });
    s.holder = { ...NO_HOLDER };
    grantNext(s, now, events);
  }
  return { state: s, events };
}

/** Main bot decision: give the screen to a waiting task now; the current bot holder is paused (front of the queue). */
export function assign(state: LeaseState, taskId: string, now = Date.now()): LeaseResult & { ok: boolean; error?: string } {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  const entry = s.conflicts.find((c) => c.id === taskId) ?? s.queue.find((c) => c.id === taskId);
  if (!entry) return { state, events, ok: false, error: "Dieser Auftrag wartet nicht auf den Bildschirm." };
  if (s.holder.kind === "human") return { state, events, ok: false, error: "Der Mensch hat den Bildschirm gerade übernommen." };
  if (s.holder.kind !== "none" && s.holder.id) {
    const prev = { ...s.holder };
    events.push({ type: "paused", holder: prev });
    s.queue = [{ kind: prev.kind as "session" | "task", id: prev.id!, reason: prev.reason ?? "", at: now }, ...without(s.queue, prev.id!)];
  }
  grant(s, entry, now, events);
  return { state: s, events, ok: true };
}

/** Main bot decision: the requesting task waits in line. */
export function enqueue(state: LeaseState, taskId: string, now = Date.now()): LeaseResult & { ok: boolean } {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  const entry = s.conflicts.find((c) => c.id === taskId);
  if (!entry) return { state: s, events, ok: s.queue.some((q) => q.id === taskId) };
  s.conflicts = without(s.conflicts, taskId);
  s.queue.push({ ...entry, at: now });
  events.push({ type: "queued", requester: entry, fromConflict: true });
  return { state: s, events, ok: true };
}

/** Human takeover: always wins. */
export function takeover(state: LeaseState, userId: string, now = Date.now()): LeaseResult {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  if (s.holder.kind === "human") {
    s.lastActivityAt = now;
    return { state: s, events };
  }
  if (s.holder.kind !== "none") {
    s.paused = { ...s.holder };
    events.push({ type: "paused", holder: { ...s.holder } });
  }
  s.holder = { kind: "human", id: userId, since: now, reason: "Übernommen" };
  s.lastActivityAt = now;
  return { state: s, events };
}

/** Human gives the screen back: previous holder first, then the queue. */
export function humanRelease(state: LeaseState, now = Date.now()): LeaseResult {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  if (s.holder.kind !== "human") return { state: s, events };
  events.push({ type: "released", holder: { ...s.holder }, auto: false });
  s.holder = { ...NO_HOLDER };
  grantNext(s, now, events);
  return { state: s, events };
}

export function activity(state: LeaseState, now = Date.now()): LeaseState {
  return { ...clone(state), lastActivityAt: now };
}

/** Timers: undecided conflicts → queue after 30 s; idle bot holder → auto release after 120 s. */
export function tick(state: LeaseState, now = Date.now()): LeaseResult {
  const s = clone(state);
  const events: LeaseEvent[] = [];
  const expired = s.conflicts.filter((c) => now - c.at >= LEASE_TIMING.decisionMs);
  for (const c of expired) {
    s.conflicts = without(s.conflicts, c.id);
    s.queue.push({ ...c, at: now });
    events.push({ type: "queued", requester: { kind: c.kind, id: c.id, reason: c.reason }, fromConflict: true });
  }
  const idleLimit = s.holder.kind === "human" ? LEASE_TIMING.humanIdleMs : LEASE_TIMING.idleMs;
  if (s.holder.kind !== "none" && now - s.lastActivityAt >= idleLimit) {
    events.push({ type: "released", holder: { ...s.holder }, auto: true });
    s.holder = { ...NO_HOLDER };
    grantNext(s, now, events);
  } else if (s.holder.kind === "none" && s.queue.length > 0) {
    grantNext(s, now, events);
  }
  return { state: s, events };
}

/** Remove a participant entirely (task ended, session gone). */
export function removeParticipant(state: LeaseState, id: string, now = Date.now()): LeaseResult {
  return release(state, id, now);
}
