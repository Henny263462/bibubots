import type { UsageReport } from "@bibubots/shared";

export type Limit = UsageReport["limits"][number];
export type Pace = "ahead" | "on" | "under";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** "5h" → "5-Stunden-Limit", "Woche (Opus)" → "Wochenlimit (Opus)", "Pro 7 Tage" → "Pro Wochenlimit". */
export function limitLabel(label: string): string {
  const m = /^(.*?)\b(\d+h|Woche|7 Tage)(.*)$/.exec(label);
  if (!m) return `Limit ${label}`;
  const core = m[2] === "Woche" || m[2] === "7 Tage" ? "Wochenlimit" : `${m[2]!.slice(0, -1)}-Stunden-Limit`;
  return `${m[1]}${core}${m[3]}`.trim();
}

/** Length of the limit's window, if the label tells it ("5h", "Woche", "7 Tage", "Monat"). */
function windowMs(label: string): number | null {
  const h = /\b(\d+)h\b/.exec(label);
  if (h) return Number(h[1]) * HOUR;
  if (/Woche|7 Tage/.test(label)) return 7 * DAY;
  if (/Monat/.test(label)) return 30 * DAY;
  return null;
}

function resetAt(l: Limit): number | null {
  if (!l.resetsAt) return null;
  const t = Date.parse(l.resetsAt);
  return Number.isNaN(t) ? null : t;
}

/** Percent of the limit still available (a window that already reset counts as full). */
export function remainingPercent(l: Limit, now: number): number {
  const t = resetAt(l);
  if (t !== null && t <= now) return 100;
  return Math.min(100, Math.max(0, Math.round(100 - l.usedPercent)));
}

/** Percent of the window's time still left, if window length and reset are known. */
export function timeLeftPercent(l: Limit, now: number): number | null {
  const t = resetAt(l);
  const len = windowMs(l.label);
  if (t === null || len === null || t <= now) return null;
  return Math.min(100, Math.max(0, Math.round(((t - now) / len) * 100)));
}

/** Ahead = using it up faster than the window runs out; under = headroom left. */
export function paceOf(l: Limit, now: number): Pace | null {
  const time = timeLeftPercent(l, now);
  if (time === null) return null;
  const left = remainingPercent(l, now);
  if (left < time - 5) return "ahead";
  if (left > time + 5) return "under";
  return "on";
}

export const PACE_TEXT: Record<Pace, string> = {
  ahead: "Zu schnell verbraucht",
  on: "Im Plan",
  under: "Noch Puffer",
};

/** "in 2 Std. 13 Min." / "in 3 T. 4 Std." / "" when unknown; null when it already reset. */
export function resetsIn(l: Limit, now: number): string | null {
  const t = resetAt(l);
  if (t === null) return "";
  const ms = t - now;
  if (ms <= 0) return null;
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.max(1, Math.floor((ms % HOUR) / 60_000));
  if (d > 0) return `in ${d} T.${h ? ` ${h} Std.` : ""}`;
  if (h > 0) return `in ${h} Std.${m ? ` ${m} Min.` : ""}`;
  return `in ${m} Min.`;
}

/** Absolute reset time, e.g. "heute 14:30" or "Fr. 19.12. 09:00". */
export function resetsAtText(l: Limit, now: number): string {
  const t = resetAt(l);
  if (t === null) return "";
  const d = new Date(t);
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (new Date(now).toDateString() === d.toDateString()) return `heute ${time}`;
  return `${d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" })} ${time}`;
}

/** The limit with the least left. */
export function tightest(limits: Limit[], now: number): Limit | null {
  let best: Limit | null = null;
  for (const l of limits) if (!best || remainingPercent(l, now) < remainingPercent(best, now)) best = l;
  return best;
}

/** Low on budget: 10 % or less left. */
export const isLow = (left: number) => left <= 10;
