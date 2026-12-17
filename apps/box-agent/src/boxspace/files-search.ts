import { spawn } from "node:child_process";
import path from "node:path";
import type { BoxSearchHit, BoxSearchResult } from "@bibubots/shared";
import { resolveReal } from "../files.js";
import { realHome, toBoxPath } from "./files-ops.js";

const SEARCH_TIMEOUT_MS = 10_000;
/** Heavy folders skipped by the name search (rg skips them via its own rules / these globs). */
export const SKIP_DIRS = ["node_modules", ".git", ".cache", ".npm", ".pnpm-store", "__pycache__", ".venv"];

/** Escape find(1) glob metacharacters so the query matches literally. Pure (tested). */
export function escapeGlob(q: string): string {
  return q.replace(/[\\*?[\]]/g, (c) => `\\${c}`);
}

/** find(1) arguments for a case-insensitive name search below `root`. Pure (tested). */
export function findArgs(root: string, query: string, hidden: boolean): string[] {
  const prune = [...SKIP_DIRS.map((d) => ["-name", d]), ...(hidden ? [] : [["-name", ".*"]])];
  const pruneExpr = prune.flatMap((p, i) => (i === 0 ? p : ["-o", ...p]));
  return [
    root,
    "-mindepth",
    "1",
    "(",
    "-type",
    "d",
    "(",
    ...pruneExpr,
    ")",
    ")",
    "-prune",
    "-o",
    ...(hidden ? [] : ["-not", "-name", ".*"]),
    "-iname",
    `*${escapeGlob(query)}*`,
    "-printf",
    "%y\\t%p\\0",
  ];
}

/** Parse `%y\t%p\0` records from find. Pure (tested). */
export function parseFindOutput(out: string): Array<{ local: string; dir: boolean }> {
  return out
    .split("\0")
    .filter(Boolean)
    .map((rec) => {
      const tab = rec.indexOf("\t");
      return { local: rec.slice(tab + 1), dir: rec.slice(0, tab) === "d" };
    })
    .filter((r) => r.local.length > 0);
}

/** rg arguments for a literal, smart-case content search. Pure (tested). */
export function rgArgs(root: string, query: string, hidden: boolean): string[] {
  return [
    "--json",
    "--fixed-strings",
    "--smart-case",
    "--max-count",
    "3",
    "--max-filesize",
    "4M",
    "--max-columns",
    "400",
    ...(hidden ? ["--hidden"] : []),
    ...SKIP_DIRS.flatMap((d) => ["--glob", `!**/${d}/**`]),
    "-e",
    query,
    "--",
    root,
  ];
}

/** Parse one line of `rg --json` output into a hit (only `match` records). Pure (tested). */
export function parseRgLine(line: string): { local: string; line: number; text: string } | null {
  if (!line.startsWith("{")) return null;
  let rec: { type?: string; data?: { path?: { text?: string }; lines?: { text?: string }; line_number?: number } };
  try {
    rec = JSON.parse(line);
  } catch {
    return null;
  }
  if (rec.type !== "match" || !rec.data?.path?.text) return null;
  const text = (rec.data.lines?.text ?? "").replace(/\r?\n$/, "").trim().slice(0, 300);
  return { local: rec.data.path.text, line: rec.data.line_number ?? 0, text };
}

/** Spawn and stream stdout; stops the process once `onChunk` returns false or the timeout hits. */
function stream(file: string, args: string[], sep: string, onRecord: (rec: string) => boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let buf = "";
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(stop, SEARCH_TIMEOUT_MS);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      if (stopped) return;
      buf += d;
      let i: number;
      while ((i = buf.indexOf(sep)) >= 0) {
        const rec = buf.slice(0, i + (sep === "\0" ? 1 : 0));
        buf = buf.slice(i + 1);
        if (!onRecord(rec)) {
          stop();
          return;
        }
      }
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Suche nicht verfügbar: ${e.message}`));
    });
    child.on("close", () => {
      clearTimeout(timer);
      if (!stopped && buf) onRecord(buf);
      resolve(stopped);
    });
  });
}

export async function searchFiles(p: { path: string; query: string; mode: "name" | "content"; limit: number; hidden: boolean }): Promise<BoxSearchResult> {
  const root = await resolveReal(p.path);
  const home = await realHome();
  const hits: BoxSearchHit[] = [];
  let truncated = false;
  if (p.mode === "name") {
    const stopped = await stream("find", findArgs(root, p.query, p.hidden), "\0", (rec) => {
      for (const r of parseFindOutput(rec)) {
        if (hits.length >= p.limit) {
          truncated = true;
          return false;
        }
        hits.push({ path: toBoxPath(r.local, home), name: path.basename(r.local), dir: r.dir });
      }
      return true;
    });
    truncated ||= stopped;
  } else {
    const stopped = await stream("rg", rgArgs(root, p.query, p.hidden), "\n", (line) => {
      const m = parseRgLine(line);
      if (!m) return true;
      if (hits.length >= p.limit) {
        truncated = true;
        return false;
      }
      hits.push({ path: toBoxPath(m.local, home), name: path.basename(m.local), dir: false, line: m.line, text: m.text });
      return true;
    });
    truncated ||= stopped;
  }
  return { hits, truncated };
}
