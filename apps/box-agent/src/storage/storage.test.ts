import { describe, expect, it } from "vitest";
import {
  displayLine,
  harnessBinDirs,
  INSTALL_RECIPES,
  installCommand,
  installError,
  installKind,
  npmPackageDir,
  uninstallCommand,
  withHarnessPath,
} from "../harness/install-recipes.js";
import { breakdown, dirSet, isTaskDir, parseDu, pickTop } from "./scan.js";

const MB = 1024 * 1024;

describe("install recipes", () => {
  it("knows which harnesses install automatically", () => {
    expect(installKind("claude")).toBe("builtin");
    expect(installKind("gemini")).toBe("auto");
    expect(installKind("cursor")).toBe("auto");
    expect(installKind("something")).toBe("manual");
  });

  it("puts the user prefix in front of PATH once", () => {
    const p = withHarnessPath("/usr/local/bin:/usr/bin", "/home/bibu", "linux");
    expect(p).toBe("/home/bibu/.local/harness/bin:/home/bibu/.local/bin:/usr/local/bin:/usr/bin");
    expect(withHarnessPath(p, "/home/bibu", "linux")).toBe(p);
    expect(withHarnessPath(undefined, "/home/bibu", "linux")).toBe("/home/bibu/.local/harness/bin:/home/bibu/.local/bin");
  });

  it("builds npm commands into the prefix", () => {
    if (process.platform === "win32") return; // path separators differ; covered on Linux CI/box
    expect(installCommand(INSTALL_RECIPES.gemini!, "/home/bibu")).toEqual({
      file: "npm",
      args: ["install", "--global", "--prefix", "/home/bibu/.local/harness", "@google/gemini-cli@latest", "--no-audit", "--no-fund", "--loglevel=http"],
    });
    expect(uninstallCommand(INSTALL_RECIPES.qwen!, "/home/bibu")?.args).toContain("@qwen-code/qwen-code");
    expect(uninstallCommand(INSTALL_RECIPES.cursor!, "/home/bibu")).toBeNull();
    expect(installCommand(INSTALL_RECIPES.cursor!, "/home/bibu").args[1]).toContain("curl -fsSL https://cursor.com/install | bash");
    expect(npmPackageDir("/home/bibu", "opencode-ai", "linux")).toBe("/home/bibu/.local/harness/lib/node_modules/opencode-ai");
    expect(harnessBinDirs("/home/bibu", "linux")).toEqual(["/home/bibu/.local/harness/bin", "/home/bibu/.local/bin"]);
  });

  it("sanitizes output lines", () => {
    expect(displayLine("\x1b[32mnpm http fetch GET 200 https://registry.npmjs.org/@google%2fgemini-cli 120ms\x1b[0m")).toBe(
      "npm http fetch GET 200 @google%2fgemini-cli 120ms",
    );
    expect(displayLine("fetch https://user:secret@example.com/x")).toBe("fetch https://***@example.com/x");
  });

  it("maps failures to short German errors", () => {
    expect(installError(["npm error code ENOSPC"], 1, false)).toBe("Nicht genug Speicherplatz in der Box.");
    expect(installError(["npm error code EAI_AGAIN"], 1, false)).toMatch(/Internet/);
    expect(installError([], null, true)).toMatch(/Zeitüberschreitung/);
    expect(installError(["npm error something odd"], 1, false)).toBe("Installation fehlgeschlagen: npm error something odd");
  });
});

describe("storage scan", () => {
  const du = [
    `${10 * MB}\t/home/bibu/bots/b1/tasks/t1`,
    `${2 * MB}\t/home/bibu/bots/b1/tasks/t2`,
    `${12 * MB}\t/home/bibu/bots/b1/tasks`,
    `${30 * MB}\t/home/bibu/bots/b1/.browser`,
    `${50 * MB}\t/home/bibu/bots/b1`,
    `${50 * MB}\t/home/bibu/bots`,
    `${95 * MB}\t/home/bibu/.local/harness/lib/node_modules`,
    `${95 * MB}\t/home/bibu/.local/harness/lib`,
    `${100 * MB}\t/home/bibu/.local/harness`,
    `${100 * MB}\t/home/bibu/.local`,
    `${20 * MB}\t/home/bibu/.cache`,
    `${5 * MB}\t/home/bibu/.npm`,
    `${3 * MB}\t/home/bibu/.harness`,
    `${4 * MB}\t/home/bibu/big.iso`,
    `${200 * MB}\t/home/bibu`,
    "garbage line",
    `${MB}\t/etc/passwd`,
  ].join("\n");
  const entries = parseDu(du, "/home/bibu/");

  it("parses du output relative to the home", () => {
    expect(entries).toHaveLength(15);
    expect(entries.at(-1)).toEqual({ rel: "", bytes: 200 * MB });
    expect(entries[0]).toEqual({ rel: "bots/b1/tasks/t1", bytes: 10 * MB });
  });

  it("splits the home into categories", () => {
    const b = breakdown(entries);
    const cat = Object.fromEntries(b.categories.map((c) => [c.id, c.bytes / MB]));
    expect(cat).toEqual({ bots: 20, harnesses: 100, harnessData: 3, caches: 25, shared: 0, browser: 30, other: 22 });
    expect(b.bots).toEqual([{ botId: "b1", bytes: 50 * MB }]);
    expect(b.taskDirs.map((t) => t.taskId)).toEqual(["t1", "t2"]);
    expect(b.homeBytes).toBe(200 * MB);
  });

  it("falls back to top-level sums for partial scans", () => {
    expect(breakdown(entries.filter((e) => e.rel !== "")).homeBytes).toBe((50 + 100 + 20 + 5 + 3 + 4) * MB);
  });

  it("picks distinct, specific top items", () => {
    const top = pickTop(entries, dirSet(entries), 5).map((e) => e.rel);
    // Folders that are mostly one child are replaced by it (.local/harness → node_modules, bots/b1 → .browser).
    expect(top).toEqual([".local/harness/lib/node_modules", "bots/b1/.browser", "bots/b1/tasks/t1", "bots/b1/tasks/t2"]);
  });

  it("accepts only plain task folders", () => {
    expect(isTaskDir("/home/bibu/bots/bot_1/tasks/tsk_2")).toBe(true);
    expect(isTaskDir("/home/bibu/bots/bot_1/tasks/../memory")).toBe(false);
    expect(isTaskDir("/home/bibu/bots/bot_1/memory")).toBe(false);
    expect(isTaskDir("/home/bibu/bots/bot_1/tasks/")).toBe(false);
  });
});
