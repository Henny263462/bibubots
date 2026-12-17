import type { StorageCategory } from "@bibubots/shared";

/** One `du` line: path relative to the home (POSIX, "" = home), allocated bytes. */
export interface DuEntry {
  rel: string;
  bytes: number;
}

/**
 * Parse `du -B1 ...` output ("<bytes>\t<path>") into entries relative to `home`. Lines outside the
 * home or malformed lines are skipped. Pure (tested).
 */
export function parseDu(out: string, home: string): DuEntry[] {
  const root = home.replace(/\\/g, "/").replace(/\/+$/, "");
  const entries: DuEntry[] = [];
  for (const line of out.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const bytes = Number(line.slice(0, tab));
    if (!Number.isFinite(bytes)) continue;
    const p = line.slice(tab + 1).replace(/\\/g, "/").replace(/\/+$/, "");
    if (p === root) entries.push({ rel: "", bytes });
    else if (p.startsWith(`${root}/`)) entries.push({ rel: p.slice(root.length + 1), bytes });
  }
  return entries;
}

const depthOf = (rel: string) => (rel ? rel.split("/").length : 0);

/** Home-relative roots per category (first match wins; `bots/<id>/.browser` is matched by pattern). */
const CATEGORY_ROOTS: Array<[StorageCategory, string[]]> = [
  ["harnesses", [".local/harness", ".local/share/cursor-agent"]],
  [
    "harnessData",
    [".harness", ".claude", ".codex", ".gemini", ".qwen", ".grok", ".cursor", ".config/opencode", ".local/share/opencode", ".local/state/opencode"],
  ],
  ["caches", [".cache", ".npm"]],
  ["shared", ["shared"]],
];

export interface Breakdown {
  homeBytes: number;
  categories: Array<{ id: StorageCategory; bytes: number }>;
  bots: Array<{ botId: string; bytes: number }>;
  taskDirs: Array<{ botId: string; taskId: string; bytes: number }>;
}

/**
 * Category breakdown from du entries. `bots` includes everything below ~/bots except the browser
 * profiles (`browser`); `other` is the rest of the home. With a partial scan (no home line) the
 * home size is the sum of the top-level entries. Pure (tested).
 */
export function breakdown(entries: DuEntry[]): Breakdown {
  const size = new Map(entries.map((e) => [e.rel, e.bytes]));
  const topLevel = entries.filter((e) => depthOf(e.rel) === 1).reduce((n, e) => n + e.bytes, 0);
  const homeBytes = size.get("") ?? topLevel;
  const sum = (paths: string[]) => paths.reduce((n, p) => n + (size.get(p) ?? 0), 0);

  const bots: Breakdown["bots"] = [];
  const taskDirs: Breakdown["taskDirs"] = [];
  let browser = 0;
  for (const e of entries) {
    const parts = e.rel.split("/");
    if (parts[0] !== "bots") continue;
    if (parts.length === 2) bots.push({ botId: parts[1]!, bytes: e.bytes });
    else if (parts.length === 3 && parts[2] === ".browser") browser += e.bytes;
    else if (parts.length === 4 && parts[2] === "tasks") taskDirs.push({ botId: parts[1]!, taskId: parts[3]!, bytes: e.bytes });
  }
  const categories: Breakdown["categories"] = [];
  const botsBytes = Math.max(0, (size.get("bots") ?? 0) - browser);
  categories.push({ id: "bots", bytes: botsBytes });
  for (const [id, roots] of CATEGORY_ROOTS) categories.push({ id, bytes: sum(roots) });
  categories.push({ id: "browser", bytes: browser });
  const known = categories.reduce((n, c) => n + c.bytes, 0);
  categories.push({ id: "other", bytes: Math.max(0, homeBytes - known) });
  bots.sort((a, b) => b.bytes - a.bytes);
  taskDirs.sort((a, b) => b.bytes - a.bytes);
  return { homeBytes, categories, bots, taskDirs };
}

const isAncestor = (a: string, b: string) => b.startsWith(`${a}/`);

/**
 * Largest distinct items: a directory that is at least half one child is replaced by that child,
 * then the biggest non-overlapping entries win. Only entries at depth >= 2 (top-level folders are
 * already the category breakdown) and >= `minBytes`. Pure (tested).
 */
export function pickTop(entries: DuEntry[], dirs: Set<string>, limit = 20, minBytes = 1024 * 1024): DuEntry[] {
  const byParent = new Map<string, DuEntry[]>();
  for (const e of entries) {
    if (!e.rel) continue;
    const parent = e.rel.includes("/") ? e.rel.slice(0, e.rel.lastIndexOf("/")) : "";
    const list = byParent.get(parent) ?? [];
    list.push(e);
    byParent.set(parent, list);
  }
  const dominated = (e: DuEntry) => (byParent.get(e.rel) ?? []).some((c) => c.bytes >= e.bytes * 0.5 && e.bytes > 0);
  const candidates = entries
    .filter((e) => depthOf(e.rel) >= 2 && e.bytes >= minBytes && !(dirs.has(e.rel) && dominated(e)))
    .sort((a, b) => b.bytes - a.bytes);
  const picked: DuEntry[] = [];
  for (const c of candidates) {
    if (picked.some((p) => isAncestor(p.rel, c.rel) || isAncestor(c.rel, p.rel))) continue;
    picked.push(c);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** Directories among du entries: every entry that is a parent of another entry. Pure (tested). */
export function dirSet(entries: DuEntry[]): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (!e.rel) continue;
    const parts = e.rel.split("/");
    for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
  }
  return out;
}

/** Chromium cache folders inside a profile dir (relative), safe to delete. */
export const BROWSER_CACHE_DIRS = [
  "Default/Cache",
  "Default/Code Cache",
  "Default/GPUCache",
  "Default/DawnCache",
  "Default/DawnGraphiteCache",
  "Default/DawnWebGPUCache",
  "Default/Service Worker/CacheStorage",
  "Default/Service Worker/ScriptCache",
  "GrShaderCache",
  "GraphiteDawnCache",
  "ShaderCache",
  "component_crx_cache",
];

/** True for `/home/bibu/bots/<botId>/tasks/<taskId>` (no traversal). Pure (tested). */
export function isTaskDir(p: string): boolean {
  return /^\/home\/bibu\/bots\/[A-Za-z0-9_-]+\/tasks\/[A-Za-z0-9_-]+$/.test(p);
}
