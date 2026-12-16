import { describe, expect, it } from "vitest";
import { approvalSummary, clipOutput, commandRisk, parseMcpName, toolRisk, toolTitle } from "./titles.js";

describe("toolTitle", () => {
  it("titles claude tools in German", () => {
    expect(toolTitle("Read", { file_path: "/home/bibu/bots/b1/notes.md" })).toBe("Liest Datei notes.md");
    expect(toolTitle("Write", { file_path: "a/b/c.txt" })).toBe("Schreibt Datei c.txt");
    expect(toolTitle("Edit", { file_path: "x.ts" })).toBe("Bearbeitet Datei x.ts");
    expect(toolTitle("Bash", { command: "ls -la" })).toBe("Führt aus: ls -la");
    expect(toolTitle("Bash", { command: "npm test", description: "Tests laufen lassen" })).toBe("Tests laufen lassen");
    expect(toolTitle("Grep", { pattern: "TODO" })).toBe("Durchsucht Dateien nach „TODO“");
    expect(toolTitle("WebFetch", { url: "https://example.com/a" })).toBe("Ruft Webseite ab: example.com");
  });

  it("titles bibu gateway tools", () => {
    expect(toolTitle("mcp__bibu__task_start", { title: "Mails sortieren" })).toBe("Startet Auftrag „Mails sortieren“");
    expect(toolTitle("mcp__bibu__memory_search", { query: "Urlaub" })).toBe("Durchsucht Gedächtnis nach „Urlaub“");
    expect(toolTitle("mcp__other__thing", {})).toBe("Nutzt other: thing");
    expect(toolTitle("browser_open", { url: "https://mail.google.com/x" })).toBe("Öffnet mail.google.com");
  });

  it("titles codex items", () => {
    expect(toolTitle("shell", { command: "git status" })).toBe("Führt aus: git status");
    expect(toolTitle("apply_patch", { changes: [{ path: "/a/b.md" }, { path: "c.ts" }] })).toBe("Ändert Dateien b.md, c.ts");
    expect(toolTitle("unknown_tool", {})).toBe("Nutzt unknown_tool");
  });

  it("parses mcp names", () => {
    expect(parseMcpName("mcp__bibu__chat_send")).toEqual({ server: "bibu", tool: "chat_send" });
    expect(parseMcpName("Read")).toBeNull();
  });
});

describe("risk", () => {
  it("guesses claude tool risks", () => {
    expect(toolRisk("Read", {})).toBe("read");
    expect(toolRisk("Glob", {})).toBe("read");
    expect(toolRisk("WebFetch", {})).toBe("read");
    expect(toolRisk("Edit", {})).toBe("write");
    expect(toolRisk("Write", {})).toBe("write");
    expect(toolRisk("Bash", { command: "ls" })).toBe("write");
    expect(toolRisk("Bash", { command: "rm -rf /tmp/x" })).toBe("destructive");
    expect(toolRisk("Bash", { command: "cd a && git reset --hard" })).toBe("destructive");
    expect(toolRisk("Bash", { command: "git push origin main" })).toBe("external");
  });

  it("uses ACP kinds", () => {
    expect(toolRisk("x", {}, "read")).toBe("read");
    expect(toolRisk("x", {}, "delete")).toBe("destructive");
    expect(toolRisk("x", {}, "edit")).toBe("write");
  });

  it("does not flag harmless commands", () => {
    expect(commandRisk("echo farm")).toBe("write");
    expect(commandRisk("grep -r rm .")).toBe("write");
    expect(commandRisk("npm run format")).toBe("write");
    expect(commandRisk("ls && rm a.txt")).toBe("destructive");
    expect(commandRisk("sudo rm -rf /")).toBe("destructive");
    expect(commandRisk("find . -name '*.tmp' -delete")).toBe("destructive");
    expect(commandRisk("git push --force origin main")).toBe("destructive");
    expect(commandRisk("curl -X POST https://x")).toBe("external");
  });
});

describe("approvalSummary", () => {
  it("summarizes", () => {
    expect(approvalSummary("Bash", { command: "rm x" })).toBe("Befehl ausführen: rm x");
    expect(approvalSummary("Write", { file_path: "/a.txt" })).toBe("Datei schreiben: /a.txt");
  });
  it("clips output", () => {
    expect(clipOutput("a".repeat(10), 5)).toContain("gekürzt");
  });
});
