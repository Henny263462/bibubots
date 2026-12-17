import { getApp as get, setApp as set, type ActivityEntry, type Activity, type AppState } from './app-state';

export const ACTIVITY_STALE_MS = 90_000;

/** botId → activity state (drops the timestamps). */
export function activityStates(entries: Record<string, ActivityEntry> | undefined): Record<string, Activity> {
  const out: Record<string, Activity> = {};
  for (const [botId, e] of Object.entries(entries ?? {})) out[botId] = e.state;
  return out;
}

/** Sets a bot's activity in a chat (stamped now). */
export function setActivity(conversationId: string, botId: string, state: Activity) {
  const s = get();
  set({ activity: { ...s.activity, [conversationId]: { ...s.activity[conversationId], [botId]: { state, at: Date.now() } } } });
  scheduleSweep();
}

/** Streaming output counts as a sign of life (at most one store write per 5 s per bot). */
export function touchActivity(conversationId: string, botId: string) {
  const s = get();
  const e = s.activity[conversationId]?.[botId];
  if (!e || Date.now() - e.at < 5_000) return;
  // Deferred: called from inside mapMessage, which writes the store right after.
  queueMicrotask(() => {
    const cur = get().activity[conversationId]?.[botId];
    if (cur) set({ activity: { ...get().activity, [conversationId]: { ...get().activity[conversationId], [botId]: { ...cur, at: Date.now() } } } });
  });
}

let sweepTimer: ReturnType<typeof setInterval> | null = null;

/** Drops activity entries without updates for 90 s (lost "idle" events would otherwise leave a bot typing forever). */
function sweepActivity() {
  const s = get();
  const now = Date.now();
  let changed = false;
  let any = false;
  const next: AppState['activity'] = {};
  for (const [convId, bots] of Object.entries(s.activity)) {
    const kept: Record<string, ActivityEntry> = {};
    for (const [botId, e] of Object.entries(bots)) {
      if (now - e.at > ACTIVITY_STALE_MS) changed = true;
      else {
        kept[botId] = e;
        any = true;
      }
    }
    next[convId] = kept;
  }
  if (changed) set({ activity: next });
  if (!any && sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}

function scheduleSweep() {
  if (!sweepTimer) sweepTimer = setInterval(sweepActivity, 10_000);
}

export function clearActivity(conversationId: string, botId: string) {
  const s = get();
  const cur = s.activity[conversationId];
  if (!cur || !(botId in cur)) return;
  const { [botId]: _x, ...rest } = cur;
  set({ activity: { ...s.activity, [conversationId]: rest } });
}

