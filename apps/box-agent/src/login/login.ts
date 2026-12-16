import type { BoxEvent } from "@bibubots/shared";
import { config } from "../config.js";
import { errMsg, log } from "../log.js";
import { detectDeviceCode, detectNeedsInput, detectUrl, displayText, stripAnsi } from "./parse.js";

type IPty = import("node-pty").IPty;

interface LoginSession {
  pty: IPty;
  raw: string;
  text: string;
  lastSent: string;
  timer: NodeJS.Timeout | null;
  timeout: NodeJS.Timeout;
  done: boolean;
  onDone?: () => void;
}

let ptyModule: typeof import("node-pty") | null | undefined;

async function loadPty(): Promise<typeof import("node-pty") | null> {
  if (ptyModule !== undefined) return ptyModule;
  try {
    ptyModule = await import("node-pty");
  } catch (e) {
    log.warn("node-pty unavailable, harness login disabled", { error: errMsg(e) });
    ptyModule = null;
  }
  return ptyModule;
}

/**
 * Interactive harness logins in a pseudo terminal. Output is sanitized and forwarded as
 * `login.prompt`; user input goes to the PTY only and is never logged or stored.
 */
export class LoginManager {
  private sessions = new Map<string, LoginSession>();

  constructor(private readonly emit: (e: BoxEvent) => void) {}

  async start(loginId: string, cmd: { file: string; args: string[]; env: Record<string, string> }, onDone?: () => void): Promise<boolean> {
    if (this.sessions.has(loginId)) return false;
    const pty = await loadPty();
    if (!pty) return false;
    let proc: IPty;
    try {
      proc = pty.spawn(cmd.file, cmd.args, {
        name: "xterm-256color",
        // Very wide so login URLs never wrap.
        cols: 1000,
        rows: 50,
        cwd: config().boxHome,
        env: cmd.env,
      });
    } catch (e) {
      log.error("login pty spawn failed", { error: errMsg(e) });
      return false;
    }
    const s: LoginSession = {
      pty: proc,
      raw: "",
      text: "",
      lastSent: "",
      timer: null,
      timeout: setTimeout(() => this.cancel(loginId), 15 * 60_000),
      done: false,
      ...(onDone ? { onDone } : {}),
    };
    this.sessions.set(loginId, s);
    proc.onData((data) => {
      s.raw = (s.raw + data).slice(-64_000);
      s.text = stripAnsi(s.raw);
      if (!s.timer) s.timer = setTimeout(() => this.flush(loginId), 250);
    });
    proc.onExit(({ exitCode }) => {
      this.flush(loginId);
      const lastLine = s.text.trim().split("\n").filter(Boolean).pop();
      this.finish(loginId, exitCode === 0, exitCode === 0 ? lastLine : lastLine ?? `Beendet mit Code ${exitCode}`);
    });
    return true;
  }

  input(loginId: string, text: string): boolean {
    const s = this.sessions.get(loginId);
    if (!s || s.done) return false;
    // Raw text + CR, nothing else. Do not log.
    s.pty.write(`${text.replace(/[\r\n]+$/, "")}\r`);
    return true;
  }

  cancel(loginId: string): boolean {
    const s = this.sessions.get(loginId);
    if (!s) return false;
    try {
      s.pty.kill();
    } catch {
      // already gone
    }
    this.finish(loginId, false, "Abgebrochen");
    return true;
  }

  isActive(harnessLoginIds: string[]): boolean {
    return harnessLoginIds.some((id) => this.sessions.has(id));
  }

  private flush(loginId: string): void {
    const s = this.sessions.get(loginId);
    if (!s) return;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    const text = displayText(s.text);
    if (!text || text === s.lastSent) return;
    s.lastSent = text;
    const url = detectUrl(s.raw, s.text);
    const code = detectDeviceCode(s.text);
    this.emit({
      type: "login.prompt",
      loginId,
      text,
      needsInput: detectNeedsInput(s.text),
      ...(url ? { url } : {}),
      ...(code ? { code } : {}),
    });
  }

  private finish(loginId: string, ok: boolean, detail?: string): void {
    const s = this.sessions.get(loginId);
    if (!s || s.done) return;
    s.done = true;
    clearTimeout(s.timeout);
    if (s.timer) clearTimeout(s.timer);
    this.sessions.delete(loginId);
    this.emit({ type: "login.done", loginId, ok, ...(detail ? { detail: detail.slice(0, 300) } : {}) });
    s.onDone?.();
  }
}
