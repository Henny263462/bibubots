import { spawn, type ChildProcess } from "node:child_process";
import { errMsg, log } from "../log.js";

export interface ProcSpec {
  name: string;
  file: string;
  args: string[];
  env: Record<string, string>;
  /** Runs before every (re)start, e.g. to clean stale lock files. */
  beforeStart?: () => Promise<void>;
  /** Own process group; stop() signals the whole group (desktop sessions with many children). */
  group?: boolean;
}

/**
 * Keeps one process alive: restarts it with backoff when it exits, until stopped.
 * The restart counter resets after the process ran for a minute.
 */
export class Supervised {
  private child: ChildProcess | null = null;
  private stopped = false;
  private restarts = 0;
  private startedAt = 0;
  private restartTimer: NodeJS.Timeout | null = null;

  constructor(private readonly spec: ProcSpec) {}

  get running(): boolean {
    return !!this.child && this.child.exitCode === null && !this.child.killed;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.launch();
  }

  private async launch(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.spec.beforeStart?.();
    } catch (e) {
      log.warn("beforeStart failed", { proc: this.spec.name, error: errMsg(e) });
    }
    this.startedAt = Date.now();
    const child = spawn(this.spec.file, this.spec.args, { env: this.spec.env, stdio: ["ignore", "ignore", "pipe"], detached: !!this.spec.group });
    this.child = child;
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (d: string) => log.debug("proc stderr", { proc: this.spec.name, data: d.slice(0, 300) }));
    child.on("error", (e) => log.warn("proc error", { proc: this.spec.name, error: errMsg(e) }));
    child.on("exit", (code, signal) => {
      if (this.child === child) this.child = null;
      if (this.stopped) return;
      if (Date.now() - this.startedAt > 60_000) this.restarts = 0;
      const delay = Math.min(30_000, 1000 * 2 ** this.restarts++);
      log.warn("proc exited, restarting", { proc: this.spec.name, code, signal, inMs: delay });
      this.restartTimer = setTimeout(() => void this.launch(), delay);
    });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        this.signal(child, "SIGKILL");
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
      this.signal(child, "SIGTERM");
    });
  }

  private signal(child: ChildProcess, sig: NodeJS.Signals): void {
    if (this.spec.group && child.pid) {
      try {
        process.kill(-child.pid, sig);
        return;
      } catch {
        // group gone, fall back to the child
      }
    }
    child.kill(sig);
  }
}
