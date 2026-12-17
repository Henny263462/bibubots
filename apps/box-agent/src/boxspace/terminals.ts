import os from "node:os";
import type { BoxEvent } from "@bibubots/shared";
import { config, harnessEnv } from "../config.js";
import { errMsg, log } from "../log.js";

type IPty = import("node-pty").IPty;

/** Hard cap in the box (core enforces the per-person limit, MAX_BOX_TERMINALS). */
const MAX_TERMINALS = 8;
const FLUSH_MS = 12;
const MAX_EVENT_BYTES = 128 * 1024;
/** Pause the PTY while this much output waits to be sent; resume below LOW_WATER. */
const HIGH_WATER = 1024 * 1024;
const LOW_WATER = 128 * 1024;

interface Term {
  pty: IPty;
  pending: string;
  timer: NodeJS.Timeout | null;
  paused: boolean;
}

let ptyModule: typeof import("node-pty") | null | undefined;
async function loadPty(): Promise<typeof import("node-pty")> {
  if (ptyModule === undefined) {
    try {
      ptyModule = await import("node-pty");
    } catch (e) {
      log.warn("node-pty unavailable, terminals disabled", { error: errMsg(e) });
      ptyModule = null;
    }
  }
  if (!ptyModule) throw new Error("Terminals sind in dieser Box nicht verfügbar");
  return ptyModule;
}

/** USER/LOGNAME for shells: the container does not set them. */
export function loginNames(): Record<string, string> {
  try {
    const name = os.userInfo().username;
    return { USER: name, LOGNAME: name };
  } catch {
    return {};
  }
}

/** Split output into event-sized pieces without breaking surrogate pairs. Pure (tested). */
export function chunkOutput(s: string, max = MAX_EVENT_BYTES): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(s.length, i + max);
    const code = s.charCodeAt(end - 1);
    if (end < s.length && code >= 0xd800 && code <= 0xdbff) end--;
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * Interactive login shells (bash, user bibu, cwd home) in PTYs. Output is batched and pushed as
 * `terminal.output`; while core is disconnected it is dropped (core keeps its own scrollback).
 * Input and output are never logged.
 */
export class TerminalManager {
  private terms = new Map<string, Term>();

  constructor(
    private readonly emit: (e: BoxEvent) => void,
    private readonly connected: () => boolean,
    /** DISPLAY/D-Bus of the running desktop, so GUI apps started in a shell appear there. */
    private readonly desktopEnv: () => Record<string, string> | null,
  ) {}

  list(): string[] {
    return [...this.terms.keys()];
  }

  async open(id: string, cols: number, rows: number): Promise<boolean> {
    if (this.terms.has(id)) return true;
    if (this.terms.size >= MAX_TERMINALS) throw new Error("Zu viele Terminals offen");
    const pty = await loadPty();
    const env = harnessEnv({
      extra: { TERM: "xterm-256color", COLORTERM: "truecolor", SHELL: "/bin/bash", ...loginNames(), ...this.desktopEnv(), NODE_ENV: undefined, BROWSER: undefined },
    });
    const shell = process.platform === "win32" ? "powershell.exe" : "/bin/bash";
    const proc = pty.spawn(shell, process.platform === "win32" ? [] : ["-l"], { name: "xterm-256color", cols, rows, cwd: config().boxHome, env });
    const t: Term = { pty: proc, pending: "", timer: null, paused: false };
    this.terms.set(id, t);
    proc.onData((d) => {
      t.pending += d;
      if (!t.paused && t.pending.length > HIGH_WATER) {
        t.paused = true;
        proc.pause();
      }
      t.timer ??= setTimeout(() => this.flush(id), FLUSH_MS);
    });
    proc.onExit(({ exitCode }) => {
      this.flush(id);
      this.terms.delete(id);
      if (t.timer) clearTimeout(t.timer);
      this.emit({ type: "terminal.exit", terminalId: id, code: exitCode ?? null });
    });
    log.info("terminal opened", { terminalId: id });
    return true;
  }

  private flush(id: string): void {
    const t = this.terms.get(id);
    if (!t) return;
    t.timer = null;
    if (!t.pending) return;
    // Send at most a few events per tick so a flood cannot starve the event loop.
    const take = t.pending.slice(0, MAX_EVENT_BYTES * 4);
    t.pending = t.pending.slice(take.length);
    if (this.connected()) for (const data of chunkOutput(take)) this.emit({ type: "terminal.output", terminalId: id, data });
    if (t.pending) t.timer = setTimeout(() => this.flush(id), FLUSH_MS);
    if (t.paused && t.pending.length < LOW_WATER) {
      t.paused = false;
      t.pty.resume();
    }
  }

  input(id: string, data: string): boolean {
    const t = this.terms.get(id);
    if (!t) return false;
    t.pty.write(data);
    return true;
  }

  resize(id: string, cols: number, rows: number): boolean {
    const t = this.terms.get(id);
    if (!t) return false;
    try {
      t.pty.resize(cols, rows);
    } catch {
      return false;
    }
    return true;
  }

  close(id: string): boolean {
    const t = this.terms.get(id);
    if (!t) return false;
    try {
      t.pty.kill("SIGHUP");
    } catch {
      // already gone
    }
    return true;
  }

  shutdown(): void {
    for (const id of this.list()) this.close(id);
  }
}
