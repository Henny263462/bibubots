import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setConfig } from "../config.js";
import { desktopSize } from "./desktop.js";
import { browse, deleteEntries, makeDir, moveEntries, readChunk, renameEntry, resolveEntry, toBoxPath, validName, writeChunk } from "./files-ops.js";
import { escapeGlob, findArgs, parseFindOutput, parseRgLine, rgArgs } from "./files-search.js";
import { chunkOutput } from "./terminals.js";

describe("path helpers", () => {
  it("maps local paths to box paths", () => {
    const home = path.resolve("/srv/home");
    expect(toBoxPath(home, home)).toBe("/home/bibu");
    expect(toBoxPath(path.join(home, "a", "b.txt"), home)).toBe("/home/bibu/a/b.txt");
  });

  it("accepts only plain names", () => {
    expect(validName("bericht.pdf")).toBe(true);
    expect(validName(".bashrc")).toBe(true);
    for (const bad of ["", ".", "..", "a/b", "a\\b", "x\0", " lead", "trail "]) expect(validName(bad)).toBe(false);
  });
});

describe("search parsing", () => {
  it("escapes glob metacharacters", () => {
    expect(escapeGlob("a*b?[c]\\")).toBe("a\\*b\\?\\[c\\]\\\\");
  });

  it("builds a pruned, hidden-aware find command", () => {
    const args = findArgs("/home/bibu", "rech*", false);
    expect(args[0]).toBe("/home/bibu");
    expect(args).toContain("-prune");
    expect(args).toContain("*rech\\**");
    expect(args.join(" ")).toContain("-not -name .*");
    expect(findArgs("/home/bibu", "x", true).join(" ")).not.toContain("-not -name .*");
  });

  it("parses find records", () => {
    const out = "d\t/home/bibu/Rechnungen\0f\t/home/bibu/a/rechnung 1.pdf\0f\t/home/bibu/tab\there\0";
    expect(parseFindOutput(out)).toEqual([
      { local: "/home/bibu/Rechnungen", dir: true },
      { local: "/home/bibu/a/rechnung 1.pdf", dir: false },
      { local: "/home/bibu/tab\there", dir: false },
    ]);
  });

  it("passes the query to rg as a pattern, never as a flag", () => {
    const args = rgArgs("/home/bibu", "--hidden", false);
    expect(args.slice(-4)).toEqual(["-e", "--hidden", "--", "/home/bibu"]);
    expect(args).toContain("--fixed-strings");
  });

  it("parses rg --json match lines only", () => {
    const match = JSON.stringify({
      type: "match",
      data: { path: { text: "/home/bibu/notes.md" }, lines: { text: "  Termin am Montag\n" }, line_number: 12 },
    });
    expect(parseRgLine(match)).toEqual({ local: "/home/bibu/notes.md", line: 12, text: "Termin am Montag" });
    expect(parseRgLine(JSON.stringify({ type: "begin", data: { path: { text: "/x" } } }))).toBeNull();
    expect(parseRgLine("garbage")).toBeNull();
    expect(parseRgLine("{broken")).toBeNull();
  });
});

describe("terminal output chunks", () => {
  it("splits without breaking surrogate pairs", () => {
    const s = `${"a".repeat(3)}😀${"b".repeat(3)}`;
    const parts = chunkOutput(s, 4);
    expect(parts.join("")).toBe(s);
    for (const p of parts) expect(p).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe("desktop size", () => {
  it("clamps and rounds to even", () => {
    expect(desktopSize()).toEqual({ width: 1600, height: 900 });
    expect(desktopSize(100, 99999)).toEqual({ width: 800, height: 2160 });
    expect(desktopSize(1281, 721)).toEqual({ width: 1280, height: 720 });
  });
});

describe("file operations stay inside the home", () => {
  let root: string;
  let home: string;
  let outside: string;

  beforeAll(async () => {
    root = await realpath(await mkdtemp(path.join(os.tmpdir(), "bibu-files-")));
    home = path.join(root, "home");
    outside = path.join(root, "outside");
    await mkdir(path.join(home, "docs"), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(home, "docs", "a.txt"), "hallo welt");
    await writeFile(path.join(outside, "secret.txt"), "geheim");
    setConfig({ boxHome: home });
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("browses, creates, renames, moves and deletes", async () => {
    const listing = await browse("/home/bibu", false);
    expect(listing.path).toBe("/home/bibu");
    expect(listing.entries.map((e) => e.name)).toEqual(["docs"]);
    await makeDir("/home/bibu/neu");
    await expect(makeDir("/home/bibu/neu")).rejects.toThrow(/existiert/i);
    const renamed = await renameEntry("/home/bibu/docs/a.txt", "b.txt");
    expect(renamed.path).toBe("/home/bibu/docs/b.txt");
    await expect(renameEntry("/home/bibu/docs/b.txt", "../x.txt")).rejects.toThrow(/Name/);
    await moveEntries(["/home/bibu/docs/b.txt"], "/home/bibu/neu");
    expect(await readFile(path.join(home, "neu", "b.txt"), "utf8")).toBe("hallo welt");
    await expect(moveEntries(["/home/bibu/neu"], "/home/bibu/neu")).rejects.toThrow();
    await deleteEntries(["/home/bibu/neu"]);
    expect((await browse("/home/bibu", false)).entries.map((e) => e.name)).toEqual(["docs"]);
  });

  it("reads and writes in chunks", async () => {
    await writeChunk("/home/bibu/up/data.bin", Buffer.from("abc").toString("base64"), false);
    const r = await writeChunk("/home/bibu/up/data.bin", Buffer.from("def").toString("base64"), true);
    expect(r.size).toBe(6);
    const c1 = await readChunk("/home/bibu/up/data.bin", 0, 4);
    expect(Buffer.from(c1.base64, "base64").toString()).toBe("abcd");
    expect(c1.eof).toBe(false);
    const c2 = await readChunk("/home/bibu/up/data.bin", 4, 4);
    expect(Buffer.from(c2.base64, "base64").toString()).toBe("ef");
    expect(c2.eof).toBe(true);
  });

  it("rejects traversal and the home itself", async () => {
    await expect(browse("/home/bibu/../", false)).rejects.toThrow(/außerhalb/);
    await expect(browse("/etc", false)).rejects.toThrow(/außerhalb/);
    await expect(readChunk("/home/bibu/../outside/secret.txt", 0, 10)).rejects.toThrow(/außerhalb/);
    await expect(deleteEntries(["/home/bibu"])).rejects.toThrow();
    await expect(resolveEntry("/home/bibu/..")).rejects.toThrow();
  });

  it.skipIf(process.platform === "win32")("does not follow symlinks out of the home", async () => {
    await symlink(outside, path.join(home, "escape"));
    await expect(browse("/home/bibu/escape", false)).rejects.toThrow(/außerhalb/);
    await expect(readChunk("/home/bibu/escape/secret.txt", 0, 10)).rejects.toThrow(/außerhalb/);
    await expect(writeChunk("/home/bibu/escape/new.txt", "eA==", false)).rejects.toThrow(/außerhalb/);
    // The link itself is listed and can be removed without touching the target.
    const entry = (await browse("/home/bibu", false)).entries.find((e) => e.name === "escape");
    expect(entry?.link).toBe(true);
    await deleteEntries(["/home/bibu/escape"]);
    expect(await readFile(path.join(outside, "secret.txt"), "utf8")).toBe("geheim");
  });
});
