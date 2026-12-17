import { spawn } from "node:child_process";
import { lstat, readdir, rm, statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BOX_HOME, type BoxCleanResult, type BoxStorageUsage, type CleanCategory } from "@bibubots/shared";
import { boxPath, config, IS_LINUX } from "../config.js";
import { isInside } from "../files.js";
import { errMsg, log } from "../log.js";
import { breakdown, BROWSER_CACHE_DIRS, dirSet, isTaskDir, parseDu, pickTop, type DuEntry } from "./scan.js";

const SCAN_TIMEOUT_MS = 60_000;
const SCAN_DEPTH = 5;

/** Run du and collect stdout even when it is killed by the timeout (partial = true). */
function runDu(args: string[], timeoutMs: number): Promise<{ out: string; partial: boolean }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let partial = false;
    const child = spawn("du", args, { stdio: ["ignore", "pipe", "ignore"] });
    const timer = setTimeout(() => {
      partial = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ out: "", partial: true });
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve({ out: Buffer.concat(chunks).toString("utf8"), partial });
    });
  });
}

/** Portable fallback (dev on Windows/macOS): apparent sizes, depth-limited output, time budget. */
async function walk(root: string, maxDepth: number, deadline: number): Promise<{ entries: DuEntry[]; partial: boolean }> {
  const entries: DuEntry[] = [];
  let partial = false;
  const visit = async (dir: string, rel: string, depth: number): Promise<number> => {
    if (Date.now() > deadline) {
      partial = true;
      return 0;
    }
    let total = 0;
    const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const d of list) {
      const full = path.join(dir, d.name);
      const r = rel ? `${rel}/${d.name}` : d.name;
      let bytes = 0;
      if (d.isDirectory()) bytes = await visit(full, r, depth + 1);
      else bytes = (await lstat(full).catch(() => null))?.size ?? 0;
      if (!d.isDirectory() && depth + 1 <= maxDepth) entries.push({ rel: r, bytes });
      total += bytes;
    }
    if (depth <= maxDepth) entries.push({ rel, bytes: total });
    return total;
  };
  await visit(root, "", 0);
  return { entries, partial };
}

async function scanHome(home: string): Promise<{ entries: DuEntry[]; partial: boolean }> {
  if (!IS_LINUX) return walk(home, SCAN_DEPTH, Date.now() + SCAN_TIMEOUT_MS);
  const { out, partial } = await runDu(["-x", "-a", "-B1", `--max-depth=${SCAN_DEPTH}`, "--", home], SCAN_TIMEOUT_MS);
  return { entries: parseDu(out, home), partial };
}

/** Total allocated bytes of the given paths (missing paths count 0). */
export async function duBytes(paths: string[]): Promise<number> {
  const existing: string[] = [];
  for (const p of paths) if (await lstat(p).catch(() => null)) existing.push(p);
  if (!existing.length) return 0;
  if (IS_LINUX) {
    const { out } = await runDu(["-s", "-x", "-B1", "-c", "--", ...existing], 30_000);
    const total = out.trim().split("\n").pop()?.split("\t")[0];
    return Number(total) || 0;
  }
  let n = 0;
  for (const p of existing) n += (await walk(p, 0, Date.now() + 10_000)).entries.find((e) => e.rel === "")?.bytes ?? 0;
  return n;
}

// ---------- clean targets ----------

async function childrenOf(dir: string): Promise<string[]> {
  return (await readdir(dir).catch(() => [])).map((n) => path.join(dir, n));
}

/** Browser profile dirs: ~/bots/<id>/.browser/<profile>. */
async function browserCachePaths(home: string): Promise<string[]> {
  const out: string[] = [];
  for (const bot of await childrenOf(path.join(home, "bots"))) {
    for (const profile of await childrenOf(path.join(bot, ".browser"))) {
      for (const rel of BROWSER_CACHE_DIRS) out.push(path.join(profile, ...rel.split("/")));
    }
  }
  return out;
}

/** Own temp files older than a day (X11 sockets/locks excluded). */
async function tempPaths(): Promise<string[]> {
  const tmp = os.tmpdir();
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  const out: string[] = [];
  for (const name of await readdir(tmp).catch(() => [])) {
    if (name.startsWith(".X") || name.startsWith(".ICE") || name === ".font-unix") continue;
    const full = path.join(tmp, name);
    const st = await lstat(full).catch(() => null);
    if (!st || (uid !== null && st.uid !== uid)) continue;
    if (Date.now() - st.mtimeMs < 24 * 3600_000) continue;
    out.push(full);
  }
  out.push(path.join(config().boxHome, ".bibu", "acp-probe"));
  return out;
}

async function cleanTargets(category: Exclude<CleanCategory, "tasks">, home: string): Promise<string[]> {
  switch (category) {
    case "caches":
      return childrenOf(path.join(home, ".cache"));
    case "npm":
      return ["_cacache", "_npx", "_logs", "_prebuilds"].map((n) => path.join(home, ".npm", n));
    case "browser":
      return browserCachePaths(home);
    case "temp":
      return tempPaths();
  }
}

// ---------- RPC handlers ----------

export async function storageUsage(): Promise<BoxStorageUsage> {
  const home = config().boxHome;
  const fs = await statfs(home);
  const disk = { total: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize, used: (fs.blocks - fs.bfree) * fs.bsize };
  const { entries, partial } = await scanHome(home);
  const b = breakdown(entries);
  const dirs = dirSet(entries);
  const top = await Promise.all(
    pickTop(entries, dirs).map(async (e) => {
      const st = await lstat(path.join(home, ...e.rel.split("/"))).catch(() => null);
      return { path: `${BOX_HOME}/${e.rel}`, bytes: e.bytes, dir: st ? st.isDirectory() : dirs.has(e.rel) };
    }),
  );
  const cleanable: Record<string, number> = {};
  for (const c of ["caches", "npm", "browser", "temp"] as const) {
    cleanable[c] = await duBytes(await cleanTargets(c, home)).catch(() => 0);
  }
  return { disk, ...b, cleanable, top, partial, measuredAt: new Date().toISOString() };
}

export async function storageClean(categories: CleanCategory[], taskDirs: string[]): Promise<BoxCleanResult> {
  const home = config().boxHome;
  const byCategory: Record<string, number> = {};
  let freedBytes = 0;
  for (const c of new Set(categories)) {
    let targets: string[];
    if (c === "tasks") {
      const botsRoot = path.join(home, "bots");
      targets = taskDirs.filter(isTaskDir).map((p) => boxPath(p, home)).filter((p) => isInside(botsRoot, p) && p !== botsRoot);
    } else {
      targets = await cleanTargets(c, home);
    }
    let freed = 0;
    for (const t of targets) {
      const st = await lstat(t).catch(() => null);
      if (!st) continue;
      // Task folders must be real directories (never follow a symlink out of the bot folder).
      if (c === "tasks" && !st.isDirectory()) continue;
      const bytes = await duBytes([t]);
      try {
        await rm(t, { recursive: true, force: true });
        freed += bytes;
      } catch (e) {
        log.warn("storage clean: rm failed", { category: c, error: errMsg(e) });
      }
    }
    byCategory[c] = freed;
    freedBytes += freed;
  }
  log.info("storage cleaned", { categories: [...new Set(categories)], freedBytes });
  return { freedBytes, byCategory };
}
