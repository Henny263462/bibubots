/**
 * JSON-lines protocol spoken by interactive login commands on stdout:
 *   {"ask":"email","label":"E-Mail-Adresse","secret":false}  - wants the next stdin line
 *   {"ok":true,"label":"user@proton.me"}                       - finished, label = account name
 *   {"error":"Text auf Deutsch"}                               - failed
 * Any other output line is ignored (and never logged: it may echo user input).
 */
export type LoginLine =
  | { kind: "ask"; field: string; label: string; secret: boolean }
  | { kind: "ok"; label: string | null }
  | { kind: "error"; message: string };

const MAX_LABEL = 2000;

function text(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, MAX_LABEL) : null;
}

export function parseLoginLine(line: string): LoginLine | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  let msg: unknown;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return null;
  const m = msg as Record<string, unknown>;
  if (typeof m.error === "string" || m.error === true) {
    return { kind: "error", message: text(m.error) ?? "Die Anmeldung ist fehlgeschlagen." };
  }
  if (m.ok === true) return { kind: "ok", label: text(m.label) };
  const field = text(m.ask);
  if (field) return { kind: "ask", field, label: text(m.label) ?? field, secret: m.secret === true };
  return null;
}

/** Splits a stream of chunks into complete lines; keeps the unfinished tail. */
export class LineSplitter {
  private buf = "";

  constructor(
    private readonly onLine: (line: string) => void,
    private readonly maxLine = 64_000,
  ) {}

  push(chunk: string): void {
    this.buf += chunk;
    let i = this.buf.indexOf("\n");
    while (i >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, "");
      this.buf = this.buf.slice(i + 1);
      this.onLine(line);
      i = this.buf.indexOf("\n");
    }
    // A runaway line without newline is dropped rather than buffered forever.
    if (this.buf.length > this.maxLine) this.buf = "";
  }

  end(): void {
    if (this.buf) this.onLine(this.buf);
    this.buf = "";
  }
}
