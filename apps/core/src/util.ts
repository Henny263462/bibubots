/** Small shared helpers: logging, errors, misc. */

type Level = "debug" | "info" | "warn" | "error";
const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
let minLevel: number = LEVELS.info;

export function setLogLevel(level: Level) {
  minLevel = LEVELS[level];
}

function emit(level: Level, scope: string, msg: string, extra?: unknown) {
  if (LEVELS[level] < minLevel) return;
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`;
  const out = level === "error" || level === "warn" ? console.error : console.log;
  if (extra === undefined) out(line);
  else out(line, extra instanceof Error ? extra.message : extra);
}

export const logger = (scope: string) => ({
  debug: (msg: string, extra?: unknown) => emit("debug", scope, msg, extra),
  info: (msg: string, extra?: unknown) => emit("info", scope, msg, extra),
  warn: (msg: string, extra?: unknown) => emit("warn", scope, msg, extra),
  error: (msg: string, extra?: unknown) => emit("error", scope, msg, extra),
});
export type Logger = ReturnType<typeof logger>;

/** Error with an HTTP status; message is shown to the user (German). */
export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const notFound = (what = "Eintrag") => new HttpError(404, `${what} nicht gefunden.`);

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Keep only keys that were actually present in the raw request body (zod defaults must not overwrite on PATCH). */
export function pickPresent<T extends Record<string, unknown>>(parsed: T, raw: unknown): Partial<T> {
  if (!raw || typeof raw !== "object") return {};
  const out: Partial<T> = {};
  for (const k of Object.keys(raw as object)) {
    if (k in parsed && (parsed as Record<string, unknown>)[k] !== undefined) (out as Record<string, unknown>)[k] = parsed[k];
  }
  return out;
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Stable JSON stringify (sorted keys) for hashing tool inputs. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const keys = Object.keys(v as object).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(",")}}`;
}

/** Format a date in Europe/Berlin for prompts. */
export function berlinNow(d = new Date()): string {
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function berlinTime(d: Date): string {
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Short message reference shown to bots, e.g. "#a1b2" (last chars of the id). */
export const shortRef = (id: string): string => `#${id.slice(-4).toLowerCase()}`;
