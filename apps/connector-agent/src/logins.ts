import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { childEnv, type ProcessSpec } from "./env.js";
import { errMsg, log } from "./log.js";
import { LineSplitter, parseLoginLine } from "./protocol.js";

export type LoginState = "running" | "input" | "done" | "error" | "cancelled";

export interface LoginView {
  loginId: string;
  state: LoginState;
  prompt: string | null;
  secret: boolean;
  error: string | null;
  label: string | null;
}

interface Session {
  view: LoginView;
  child: ChildProcess;
  finishedAt: number | null;
  timeout: NodeJS.Timeout;
  waiters: Set<() => void>;
}

export interface LoginOptions {
  dataDir: string;
  /** A login that is not finished after this long is cancelled. */
  maxAgeMs?: number;
  /** Finished logins stay readable this long. */
  keepMs?: number;
}

export class LoginStateError extends Error {}

const MAX_INPUT = 4096;

/**
 * Interactive login commands that speak the JSON-lines protocol (see protocol.ts).
 * Input goes to the child's stdin only and is never logged, stored or echoed.
 */
export class LoginManager {
  private sessions = new Map<string, Session>();
  private readonly maxAgeMs: number;
  private readonly keepMs: number;

  constructor(private readonly opts: LoginOptions) {
    this.maxAgeMs = opts.maxAgeMs ?? 15 * 60_000;
    this.keepMs = opts.keepMs ?? 10 * 60_000;
  }

  /** Start a login. `home` is the child's HOME/cwd (e.g. the home of the server it logs in for). */
  start(spec: ProcessSpec, home: string): LoginView {
    this.sweep();
    const loginId = randomUUID();
    mkdirSync(home, { recursive: true });
    const view: LoginView = { loginId, state: "running", prompt: null, secret: false, error: null, label: null };
    const child = spawn(spec.command, spec.args, {
      cwd: home,
      env: childEnv(spec, home, this.opts.dataDir),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const s: Session = {
      view,
      child,
      finishedAt: null,
      timeout: setTimeout(() => this.finish(s, "error", "Die Anmeldung hat zu lange gedauert. Bitte neu starten."), this.maxAgeMs),
      waiters: new Set(),
    };
    s.timeout.unref?.();
    this.sessions.set(loginId, s);

    const splitter = new LineSplitter((line) => this.onLine(s, line));
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => splitter.push(chunk));
    // stderr is drained and dropped: it may echo prompts or input.
    child.stderr?.resume();
    child.stdin?.on("error", () => {});
    child.on("error", (e) => {
      log.warn("login command failed to start", { loginId, error: errMsg(e) });
      this.finish(s, "error", "Die Anmeldung konnte nicht gestartet werden.");
    });
    child.on("close", (code) => {
      splitter.end();
      if (s.finishedAt === null) {
        this.finish(s, "error", code === 0 ? "Die Anmeldung wurde ohne Ergebnis beendet." : `Die Anmeldung wurde unerwartet beendet (Code ${code ?? "?"}).`);
      }
    });
    log.info("login started", { loginId, command: spec.command });
    return { ...view };
  }

  get(loginId: string): LoginView | null {
    const s = this.sessions.get(loginId);
    return s ? { ...s.view } : null;
  }

  /** Resolves with the current view once it differs from `known` (or after `ms`). */
  async wait(loginId: string, ms: number, known?: { state: LoginState; prompt: string | null }): Promise<LoginView | null> {
    const s = this.sessions.get(loginId);
    if (!s) return null;
    const changed = () => !known || s.view.state !== known.state || s.view.prompt !== known.prompt;
    if (changed() || ms <= 0 || s.finishedAt !== null) return { ...s.view };
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        s.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      s.waiters.add(done);
    });
    return { ...s.view };
  }

  /** Answer the pending question. Throws LoginStateError when nothing is asked right now. */
  input(loginId: string, text: string): LoginView | null {
    const s = this.sessions.get(loginId);
    if (!s) return null;
    if (s.view.state !== "input") throw new LoginStateError("Die Anmeldung wartet gerade auf keine Eingabe.");
    // One line, nothing else: a newline inside would answer the next question too.
    const line = text.replace(/[\r\n]+/g, "").slice(0, MAX_INPUT);
    s.view = { ...s.view, state: "running", prompt: null, secret: false };
    this.notify(s);
    s.child.stdin?.write(`${line}\n`);
    return { ...s.view };
  }

  cancel(loginId: string): boolean {
    const s = this.sessions.get(loginId);
    if (!s) return false;
    if (s.finishedAt === null) this.finish(s, "cancelled", null);
    return true;
  }

  cancelAll(): void {
    for (const s of this.sessions.values()) if (s.finishedAt === null) this.finish(s, "cancelled", null);
  }

  private onLine(s: Session, line: string): void {
    if (s.finishedAt !== null) return;
    const msg = parseLoginLine(line);
    if (!msg) return;
    if (msg.kind === "ask") {
      s.view = { ...s.view, state: "input", prompt: msg.label, secret: msg.secret };
      this.notify(s);
    } else if (msg.kind === "ok") {
      s.view = { ...s.view, label: msg.label };
      this.finish(s, "done", null);
    } else {
      this.finish(s, "error", msg.message);
    }
  }

  private finish(s: Session, state: "done" | "error" | "cancelled", error: string | null): void {
    if (s.finishedAt !== null) return;
    s.finishedAt = Date.now();
    clearTimeout(s.timeout);
    s.view = { ...s.view, state, prompt: null, secret: false, error };
    try {
      s.child.stdin?.end();
    } catch {
      // already closed
    }
    if (s.child.exitCode === null && s.child.signalCode === null) {
      // Give a finished command a moment to write its session file before it is stopped.
      const kill = setTimeout(() => s.child.kill("SIGTERM"), state === "done" ? 5_000 : 0);
      kill.unref?.();
    }
    log.info("login finished", { loginId: s.view.loginId, state });
    this.notify(s);
  }

  private notify(s: Session): void {
    for (const w of [...s.waiters]) w();
  }

  private sweep(): void {
    const now = Date.now();
    for (const [id, s] of this.sessions) {
      if (s.finishedAt !== null && now - s.finishedAt > this.keepMs) this.sessions.delete(id);
    }
  }
}
