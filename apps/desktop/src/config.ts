import { app } from "electron";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface DesktopConfig {
  /** Origin of the BibuBots server, e.g. "https://bibu.example.com". */
  serverUrl: string | null;
  bounds: WindowBounds;
  /** Closing the window hides it to the tray instead of quitting. */
  minimizeToTray: boolean;
}

const DEFAULTS: DesktopConfig = {
  serverUrl: null,
  bounds: { width: 1200, height: 800, maximized: false },
  minimizeToTray: true,
};

const configPath = () => join(app.getPath("userData"), "config.json");

let cache: DesktopConfig | null = null;

export function loadConfig(): DesktopConfig {
  if (cache) return cache;
  try {
    const raw = JSON.parse(readFileSync(configPath(), "utf8")) as Partial<DesktopConfig>;
    cache = {
      ...DEFAULTS,
      ...raw,
      bounds: { ...DEFAULTS.bounds, ...(raw.bounds ?? {}) },
    };
  } catch {
    cache = { ...DEFAULTS, bounds: { ...DEFAULTS.bounds } };
  }
  return cache;
}

export function saveConfig(patch: Partial<DesktopConfig>): DesktopConfig {
  const next = { ...loadConfig(), ...patch };
  cache = next;
  try {
    const file = configPath();
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
    renameSync(tmp, file);
  } catch (err) {
    console.error("[config] write failed", err);
  }
  return next;
}

/** Normalizes user input to an origin ("bibu.example.com/" → "https://bibu.example.com"). Returns null if invalid. */
export function normalizeServerUrl(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // Keep an optional base path (reverse proxies), drop trailing slash, query and hash.
    const path = u.pathname.replace(/\/+$/, "");
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return null;
  }
}
