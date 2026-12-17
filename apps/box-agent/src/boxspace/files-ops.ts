import { open, lstat, mkdir, readdir, realpath, rename, rm, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { BOX_HOME, type BoxFileEntry } from "@bibubots/shared";
import { config } from "../config.js";
import { isInside, resolveReal } from "../files.js";

/** Local absolute path (inside the real home) → box path `/home/bibu/...`. Pure (tested). */
export function toBoxPath(local: string, realHome: string): string {
  const rel = path.relative(realHome, local);
  if (!rel) return BOX_HOME;
  return `${BOX_HOME}/${rel.split(path.sep).join("/")}`;
}

/** A single file/folder name: no separators, not `.`/`..`, no NUL. Pure (tested). */
export function validName(name: string): boolean {
  const n = name.trim();
  return n.length > 0 && n.length <= 255 && n === name && n !== "." && n !== ".." && !/[/\\\0]/.test(n);
}

export const realHome = () => realpath(config().boxHome);

/**
 * Resolve an entry itself (not what a symlink points to): the parent is resolved with realpath
 * checks, the last segment is kept. Used for rename/delete/move so links are handled, not followed.
 */
export async function resolveEntry(p: string): Promise<string> {
  const full = await resolveReal(path.posix.dirname(p.replace(/\\/g, "/")));
  const base = path.posix.basename(p.replace(/\\/g, "/").replace(/\/+$/, ""));
  if (!validName(base)) throw new Error("Ungültiger Pfad");
  const entry = path.join(full, base);
  const home = await realHome();
  if (entry === home || !isInside(home, entry)) throw new Error("Pfad liegt außerhalb des Box-Ordners");
  return entry;
}

async function entryFor(local: string, home: string): Promise<BoxFileEntry | null> {
  const l = await lstat(local).catch(() => null);
  if (!l) return null;
  let dir = l.isDirectory();
  let size = l.size;
  const link = l.isSymbolicLink();
  if (link) {
    // Describe the target only if it stays inside the home.
    const target = await realpath(local).catch(() => null);
    if (target && isInside(home, target)) {
      const t = await stat(target).catch(() => null);
      if (t) {
        dir = t.isDirectory();
        size = t.size;
      }
    }
  }
  return { name: path.basename(local) || BOX_HOME, path: toBoxPath(local, home), dir, size: dir ? 0 : size, mtime: Math.round(l.mtimeMs), link };
}

export async function browse(p: string, hidden: boolean): Promise<{ path: string; entries: BoxFileEntry[] }> {
  const dir = await resolveReal(p);
  const home = await realHome();
  const names = await readdir(dir);
  const entries: BoxFileEntry[] = [];
  for (const name of names) {
    if (!hidden && name.startsWith(".")) continue;
    const e = await entryFor(path.join(dir, name), home);
    if (e) entries.push(e);
  }
  entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, "de") : a.dir ? -1 : 1));
  return { path: toBoxPath(dir, home), entries };
}

export async function statEntry(p: string): Promise<BoxFileEntry> {
  const home = await realHome();
  const local = await resolveReal(p);
  const e = await entryFor(local, home);
  if (!e) throw new Error("Nicht gefunden");
  return e;
}

export async function makeDir(p: string): Promise<BoxFileEntry> {
  const local = await resolveEntry(p);
  if (await lstat(local).catch(() => null)) throw new Error("Existiert bereits");
  await mkdir(local, { recursive: true });
  return statEntry(p);
}

export async function renameEntry(p: string, name: string): Promise<BoxFileEntry> {
  if (!validName(name)) throw new Error("Ungültiger Name");
  const from = await resolveEntry(p);
  const to = path.join(path.dirname(from), name);
  if (from === to) return statEntry(p);
  if (await lstat(to).catch(() => null)) throw new Error(`„${name}“ existiert bereits`);
  await rename(from, to);
  return (await entryFor(to, await realHome()))!;
}

export async function moveEntries(paths: string[], toDir: string): Promise<void> {
  const target = await resolveReal(toDir);
  const st = await stat(target).catch(() => null);
  if (!st?.isDirectory()) throw new Error("Zielordner nicht gefunden");
  for (const p of paths) {
    const from = await resolveEntry(p);
    const to = path.join(target, path.basename(from));
    if (from === to) continue;
    if (isInside(from, target)) throw new Error("Ein Ordner kann nicht in sich selbst verschoben werden");
    if (await lstat(to).catch(() => null)) throw new Error(`„${path.basename(from)}“ existiert im Ziel bereits`);
    await rename(from, to);
  }
}

export async function deleteEntries(paths: string[]): Promise<void> {
  for (const p of paths) {
    const local = await resolveEntry(p);
    // rm does not follow symlinks: a link is removed, never its target.
    await rm(local, { recursive: true, force: true });
  }
}

export async function readChunk(p: string, offset: number, length: number) {
  const file = await resolveReal(p);
  let fh: FileHandle | null = null;
  try {
    fh = await open(file, "r");
    const st = await fh.stat();
    if (!st.isFile()) throw new Error("Keine Datei");
    const len = Math.max(0, Math.min(length, st.size - offset));
    const buf = Buffer.alloc(len);
    const { bytesRead } = len > 0 ? await fh.read(buf, 0, len, offset) : { bytesRead: 0 };
    return { base64: buf.subarray(0, bytesRead).toString("base64"), size: st.size, eof: offset + bytesRead >= st.size };
  } finally {
    await fh?.close();
  }
}

export async function writeChunk(p: string, base64: string, append: boolean) {
  const file = await resolveEntry(p);
  await mkdir(path.dirname(file), { recursive: true });
  // Re-check after mkdir in case a parent was swapped for a symlink meanwhile.
  const again = await resolveEntry(p);
  if (again !== file) throw new Error("Ungültiger Pfad");
  const existing = await lstat(file).catch(() => null);
  if (existing?.isSymbolicLink() || existing?.isDirectory()) throw new Error("Ziel ist kein normaler Datei-Pfad");
  const fh = await open(file, append ? "a" : "w");
  try {
    await fh.write(Buffer.from(base64, "base64"));
    return { size: (await fh.stat()).size };
  } finally {
    await fh.close();
  }
}
