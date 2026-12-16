import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ScreenInfo } from "@bibubots/shared";
import { botDirLocal, config, harnessEnv, IS_LINUX, stateDir } from "../config.js";
import { errMsg, log } from "../log.js";
import { sleep } from "../util/proc.js";
import { Supervised } from "./supervisor.js";

export const SCREEN_WIDTH = 1440;
export const SCREEN_HEIGHT = 900;

export const portsFor = (display: number) => ({ vncPort: 6080 + display, rfbPort: 5900 + display, cdpPort: 9200 + display });

interface ScreenState {
  display: number;
  botId: string;
  kind: "main" | "extra";
  profileDir: string;
  procs: Supervised[];
}

interface Persisted {
  main: Record<string, number>;
}

/** Lowest display number ≥ 1 not in `used`. Pure (tested). */
export function allocateDisplay(used: Iterable<number>, max = 99): number {
  const set = new Set(used);
  for (let n = 1; n <= max; n++) if (!set.has(n)) return n;
  throw new Error("Keine freie Bildschirmnummer");
}

const SKIP_PROFILE = /(^|[\\/])(Singleton(Lock|Socket|Cookie)|Cache|Code Cache|GPUCache|GrShaderCache|ShaderCache|Crashpad|BrowserMetrics.*)$/;

/**
 * Virtual screens: Xvfb + openbox + Chromium (CDP) + x11vnc + websockify per display, supervised.
 * Main screens keep a fixed display number per bot (persisted in ~/.bibu/screens.json).
 */
export class ScreenManager {
  private screens = new Map<number, ScreenState>();
  private persisted: Persisted = { main: {} };
  private loaded = false;
  private lock: Promise<unknown> = Promise.resolve();

  constructor(private readonly onActivity: (display: number) => void = () => undefined) {}

  private get file() {
    return path.join(stateDir(), "screens.json");
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.persisted = JSON.parse(await readFile(this.file, "utf8")) as Persisted;
      this.persisted.main ??= {};
    } catch {
      this.persisted = { main: {} };
    }
  }

  private async save(): Promise<void> {
    await mkdir(stateDir(), { recursive: true });
    await writeFile(this.file, JSON.stringify(this.persisted, null, 2), "utf8");
  }

  info(display: number): ScreenInfo | undefined {
    if (!this.screens.has(display)) return undefined;
    const { vncPort, cdpPort } = portsFor(display);
    return { display, vncPort, cdpPort };
  }

  activity(display: number): void {
    this.onActivity(display);
  }

  /** Serialize ensure/destroy so allocation is race free. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => undefined);
    return next;
  }

  ensure(p: { botId: string; kind: "main" | "extra"; copyProfileFromDisplay?: number }): Promise<ScreenInfo> {
    return this.serial(async () => {
      if (!IS_LINUX) throw new Error("Bildschirme sind nur in der Linux-Box verfügbar");
      await this.load();
      let display: number;
      if (p.kind === "main") {
        const existing = this.persisted.main[p.botId];
        if (existing !== undefined) display = existing;
        else {
          display = allocateDisplay([...Object.values(this.persisted.main), ...this.screens.keys()]);
          this.persisted.main[p.botId] = display;
          await this.save();
        }
      } else {
        display = allocateDisplay([...Object.values(this.persisted.main), ...this.screens.keys()]);
      }
      const running = this.screens.get(display);
      if (running) return this.info(display)!;

      const base = path.join(botDirLocal(p.botId), ".browser");
      const profileDir = path.join(base, p.kind === "main" ? "main" : String(display));
      if (p.copyProfileFromDisplay !== undefined) await this.copyProfile(p.copyProfileFromDisplay, profileDir);
      await mkdir(profileDir, { recursive: true });
      const state: ScreenState = { display, botId: p.botId, kind: p.kind, profileDir, procs: [] };
      this.screens.set(display, state);
      try {
        await this.startProcs(state);
      } catch (e) {
        await this.stopState(state);
        this.screens.delete(display);
        throw e;
      }
      return this.info(display)!;
    });
  }

  destroy(display: number): Promise<boolean> {
    return this.serial(async () => {
      const s = this.screens.get(display);
      if (!s) return false;
      await this.stopState(s);
      this.screens.delete(display);
      if (s.kind === "extra") await rm(s.profileDir, { recursive: true, force: true }).catch(() => undefined);
      return true;
    });
  }

  async shutdown(): Promise<void> {
    for (const s of this.screens.values()) await this.stopState(s);
    this.screens.clear();
  }

  private async copyProfile(fromDisplay: number, to: string): Promise<void> {
    const src = this.screens.get(fromDisplay)?.profileDir ?? this.profileDirForDisplay(fromDisplay);
    if (!src) throw new Error(`Bildschirm :${fromDisplay} unbekannt`);
    await rm(to, { recursive: true, force: true });
    await cp(src, to, { recursive: true, force: true, filter: (s) => !SKIP_PROFILE.test(s) });
  }

  private profileDirForDisplay(display: number): string | undefined {
    const botId = Object.entries(this.persisted.main).find(([, d]) => d === display)?.[0];
    return botId ? path.join(botDirLocal(botId), ".browser", "main") : undefined;
  }

  private async stopState(s: ScreenState): Promise<void> {
    // Reverse order: websockify, vnc, chromium, openbox, Xvfb.
    for (const p of [...s.procs].reverse()) await p.stop().catch(() => undefined);
    s.procs = [];
  }

  private async startProcs(s: ScreenState): Promise<void> {
    const { display } = s;
    const { rfbPort, vncPort, cdpPort } = portsFor(display);
    const env = harnessEnv({ display });
    const lock = `/tmp/.X${display}-lock`;
    const sock = `/tmp/.X11-unix/X${display}`;

    const xvfb = new Supervised({
      name: `Xvfb:${display}`,
      file: "Xvfb",
      args: [`:${display}`, "-screen", "0", `${SCREEN_WIDTH}x${SCREEN_HEIGHT}x24`, "-nolisten", "tcp"],
      env,
      beforeStart: async () => {
        await rm(lock, { force: true });
        await rm(sock, { force: true });
      },
    });
    s.procs.push(xvfb);
    await xvfb.start();
    await waitFor(async () => !!(await stat(sock).catch(() => null)), 10_000, `Xvfb :${display} startet nicht`);

    const openbox = new Supervised({ name: `openbox:${display}`, file: "openbox", args: [], env });
    s.procs.push(openbox);
    await openbox.start();

    const chromium = new Supervised({
      name: `chromium:${display}`,
      file: config().chromiumBin,
      args: [
        `--user-data-dir=${s.profileDir}`,
        `--remote-debugging-port=${cdpPort}`,
        "--remote-debugging-address=127.0.0.1",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-dev-shm-usage",
        "--no-sandbox",
        "--disable-gpu",
        "--password-store=basic",
        "--disable-features=Translate,MediaRouter",
        "--start-maximized",
        `--window-size=${SCREEN_WIDTH},${SCREEN_HEIGHT}`,
        "--window-position=0,0",
        "about:blank",
      ],
      env,
      beforeStart: async () => {
        for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) await rm(path.join(s.profileDir, f), { force: true });
      },
    });
    s.procs.push(chromium);
    await chromium.start();

    const vnc = new Supervised({
      name: `x11vnc:${display}`,
      file: "x11vnc",
      args: ["-display", `:${display}`, "-rfbport", String(rfbPort), "-shared", "-forever", "-nopw", "-localhost", "-quiet", "-noxdamage"],
      env,
    });
    s.procs.push(vnc);
    await vnc.start();

    const ws = new Supervised({ name: `websockify:${display}`, file: "websockify", args: [`0.0.0.0:${vncPort}`, `localhost:${rfbPort}`], env });
    s.procs.push(ws);
    await ws.start();

    try {
      await waitFor(
        async () => {
          const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`).catch(() => null);
          return !!res?.ok;
        },
        20_000,
        "Chromium antwortet nicht",
      );
    } catch (e) {
      log.warn("chromium not ready yet", { display, error: errMsg(e) });
    }
    log.info("screen ready", { display, botId: s.botId, kind: s.kind });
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
