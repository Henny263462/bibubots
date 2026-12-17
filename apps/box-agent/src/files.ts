import { lstat, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { boxPath, config } from "./config.js";

const MAX_READ_BYTES = 50 * 1024 * 1024;

/** True if `child` is `root` or inside it (both absolute, normalized). Pure (tested). */
export function isInside(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Resolve a box path (absolute `/home/bibu/...` or relative to BOX_HOME) lexically and reject traversal.
 * Pure (tested).
 */
export function resolveLexical(p: string, home: string): string {
  if (p.includes("\0")) throw new Error("Ungültiger Pfad");
  const full = boxPath(p, home);
  if (!isInside(home, full)) throw new Error("Pfad liegt außerhalb des Box-Ordners");
  return full;
}

/** Resolve symlinks of the longest existing prefix and make sure it stays inside BOX_HOME. */
export async function resolveReal(p: string): Promise<string> {
  const home = config().boxHome;
  const full = resolveLexical(p, home);
  const realHome = await realpath(home);
  let existing = full;
  const rest: string[] = [];
  for (;;) {
    try {
      const real = await realpath(existing);
      const resolved = path.join(real, ...rest);
      if (!isInside(realHome, resolved)) throw new Error("Pfad liegt außerhalb des Box-Ordners");
      return resolved;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      const parent = path.dirname(existing);
      if (parent === existing) throw e;
      rest.unshift(path.basename(existing));
      existing = parent;
    }
  }
}

export async function listFiles(p: string) {
  const dir = await resolveReal(p);
  const entries = await readdir(dir, { withFileTypes: true });
  const out: Array<{ name: string; dir: boolean; size: number }> = [];
  for (const e of entries) {
    const st = await lstat(path.join(dir, e.name)).catch(() => null);
    if (!st) continue;
    out.push({ name: e.name, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size });
  }
  out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  return { entries: out };
}

export async function readBoxFile(p: string) {
  const file = await resolveReal(p);
  const st = await lstat(file);
  if (!st.isFile()) throw new Error("Keine Datei");
  if (st.size > MAX_READ_BYTES) throw new Error("Datei ist zu groß");
  return { base64: (await readFile(file)).toString("base64") };
}

export async function writeBoxFile(p: string, base64: string) {
  const file = await resolveReal(p);
  if (file === (await realpath(config().boxHome))) throw new Error("Ungültiger Pfad");
  await mkdir(path.dirname(file), { recursive: true });
  // Re-check after mkdir in case a parent was swapped for a symlink meanwhile.
  await resolveReal(p);
  await writeFile(file, Buffer.from(base64, "base64"));
  return { ok: true };
}
