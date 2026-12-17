import { mkdir, rm, stat } from "node:fs/promises";
import type { BoxDesktopInfo } from "@bibubots/shared";
import { harnessEnv, IS_LINUX } from "../config.js";
import { errMsg, log } from "../log.js";
import { portsFor } from "../screens/screens.js";
import { Supervised } from "../screens/supervisor.js";
import { sleep } from "../util/proc.js";
import { loginNames } from "./terminals.js";

/** The person's own desktop. Bot screens allocate displays from :1 upwards, so :0 is always free. */
export const DESKTOP_DISPLAY = 0;
const RUNTIME_DIR = "/tmp/runtime-bibu-desktop";
const DEFAULT_SIZE = { width: 1600, height: 900 };
/** Stop the desktop after this long without `ensure`/`touch` (core touches while a viewer is open). */
export const DESKTOP_IDLE_MS = 30 * 60_000;

/** Clamp a requested size to even numbers in a sane range. Pure (tested). */
export function desktopSize(w?: number, h?: number): { width: number; height: number } {
  const clamp = (v: number | undefined, min: number, max: number, def: number) => {
    const n = Number.isFinite(v) ? Math.round(v as number) : def;
    return Math.min(max, Math.max(min, n)) & ~1;
  };
  return { width: clamp(w, 800, 3840, DEFAULT_SIZE.width), height: clamp(h, 600, 2160, DEFAULT_SIZE.height) };
}

/**
 * Xvfb :0 + session D-Bus + XFCE (xfce4-session) + x11vnc + websockify, started on demand.
 * The bus has a fixed address so terminals can hand it to GUI apps they start on the desktop.
 * The XFCE defaults (dark theme, panel) come from /etc/xdg/xfce4/xfconf in the image (so the panel
 * never asks for a first-start layout); per-person changes
 * persist in ~/.config/xfce4 on the home volume.
 */
export class DesktopManager {
  private procs: Supervised[] = [];
  private info: BoxDesktopInfo | null = null;
  private lastTouch = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  private lock: Promise<unknown> = Promise.resolve();

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => undefined);
    return next;
  }

  /** Env for processes that should join the running desktop (terminals), or null. */
  sessionEnv(): Record<string, string> | null {
    return this.info ? { DISPLAY: `:${DESKTOP_DISPLAY}`, DBUS_SESSION_BUS_ADDRESS: `unix:path=${RUNTIME_DIR}/bus`, XDG_RUNTIME_DIR: RUNTIME_DIR } : null;
  }

  get running(): boolean {
    return this.info !== null;
  }

  touch(): boolean {
    this.lastTouch = Date.now();
    return this.running;
  }

  ensure(p: { width?: number; height?: number }): Promise<BoxDesktopInfo> {
    return this.serial(async () => {
      if (!IS_LINUX) throw new Error("Der Desktop ist nur in der Linux-Box verfügbar");
      this.touch();
      if (this.info) return this.info;
      const size = desktopSize(p.width, p.height);
      try {
        await this.start(size);
      } catch (e) {
        await this.stopProcs();
        throw e;
      }
      this.info = { display: DESKTOP_DISPLAY, vncPort: portsFor(DESKTOP_DISPLAY).vncPort, ...size };
      this.idleTimer ??= setInterval(() => {
        if (this.info && Date.now() - this.lastTouch > DESKTOP_IDLE_MS) {
          log.info("desktop idle, stopping");
          void this.stop();
        }
      }, 60_000);
      this.idleTimer.unref();
      return this.info;
    });
  }

  stop(): Promise<boolean> {
    return this.serial(async () => {
      const was = this.running;
      await this.stopProcs();
      return was;
    });
  }

  private async stopProcs(): Promise<void> {
    if (this.idleTimer) clearInterval(this.idleTimer);
    this.idleTimer = null;
    // websockify, x11vnc, session (whole process group), D-Bus, Xvfb.
    for (const p of [...this.procs].reverse()) await p.stop().catch(() => undefined);
    this.procs = [];
    this.info = null;
  }

  private async start(size: { width: number; height: number }): Promise<void> {
    const display = DESKTOP_DISPLAY;
    const { rfbPort, vncPort } = portsFor(display);
    await mkdir(RUNTIME_DIR, { recursive: true, mode: 0o700 });
    const bus = `${RUNTIME_DIR}/bus`;
    const env = harnessEnv({
      display,
      extra: {
        XDG_RUNTIME_DIR: RUNTIME_DIR,
        DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}`,
        XDG_CURRENT_DESKTOP: "XFCE",
        XDG_SESSION_DESKTOP: "xfce",
        DESKTOP_SESSION: "xfce",
        NO_AT_BRIDGE: "1",
        // GTK 3 apps (Thunar, settings) follow the dark theme; xsettings alone does not switch them.
        GTK_THEME: "Adwaita:dark",
        ...loginNames(),
        // Apps started from the desktop must not inherit the box-agent's production mode.
        NODE_ENV: undefined,
        BROWSER: undefined,
      },
    });
    const sock = `/tmp/.X11-unix/X${display}`;

    const xvfb = new Supervised({
      name: `Xvfb:${display}`,
      file: "Xvfb",
      args: [`:${display}`, "-screen", "0", `${size.width}x${size.height}x24`, "-nolisten", "tcp", "-dpi", "96"],
      env,
      beforeStart: async () => {
        await rm(`/tmp/.X${display}-lock`, { force: true });
        await rm(sock, { force: true });
      },
    });
    // Pushed first, stopped last.
    this.procs.push(xvfb);
    await xvfb.start();
    await waitFor(async () => !!(await stat(sock).catch(() => null)), 10_000, "Der Desktop startet nicht (Xvfb)");

    const dbus = new Supervised({
      name: "dbus-session",
      file: "dbus-daemon",
      args: ["--session", "--nofork", "--nopidfile", `--address=unix:path=${bus}`],
      env,
      beforeStart: async () => {
        await rm(bus, { force: true });
      },
    });
    this.procs.push(dbus);
    await dbus.start();
    await waitFor(async () => !!(await stat(bus).catch(() => null)), 5_000, "Der Desktop startet nicht (D-Bus)");

    const session = new Supervised({ name: "xfce-session", file: "xfce4-session", args: [], env, group: true });
    this.procs.push(session);
    await session.start();

    const vnc = new Supervised({
      name: `x11vnc:${display}`,
      file: "x11vnc",
      args: ["-display", `:${display}`, "-rfbport", String(rfbPort), "-shared", "-forever", "-nopw", "-localhost", "-quiet", "-noxdamage"],
      env,
    });
    this.procs.push(vnc);
    await vnc.start();

    const ws = new Supervised({ name: `websockify:${display}`, file: "websockify", args: [`0.0.0.0:${vncPort}`, `localhost:${rfbPort}`], env });
    this.procs.push(ws);
    await ws.start();
    // Give websockify a moment to bind before the first viewer connects.
    await sleep(400);
    log.info("desktop ready", { display, ...size });
  }

  async shutdown(): Promise<void> {
    await this.stopProcs().catch((e) => log.warn("desktop shutdown failed", { error: errMsg(e) }));
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number, message: string): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(200);
  }
  throw new Error(message);
}
