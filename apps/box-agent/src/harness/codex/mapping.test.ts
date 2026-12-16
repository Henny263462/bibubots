import { describe, expect, it } from "vitest";
import { parseCodexLoginStatus } from "./adapter.js";
import { CodexTurnMapper, commandApprovalInfo, fileChangeApprovalInfo, rateLimitsToUsage } from "./mapping.js";

const base = { threadId: "thr_1", turnId: "turn_1" };

describe("CodexTurnMapper", () => {
  it("maps a full turn", () => {
    const m = new CodexTurnMapper();
    const all: unknown[] = [];
    const feed = (method: string, params: Record<string, unknown>) => {
      const r = m.map(method, { ...base, ...params });
      all.push(...r.events);
      return r.end;
    };
    feed("turn/started", { turn: { id: "turn_1", status: "inProgress" } });
    feed("item/reasoning/summaryTextDelta", { itemId: "r1", delta: "denke", summaryIndex: 0 });
    feed("item/started", { item: { type: "commandExecution", id: "c1", command: "ls", cwd: "/w", status: "inProgress" } });
    feed("item/commandExecution/outputDelta", { itemId: "c1", delta: "a.txt\n" });
    feed("item/completed", { item: { type: "commandExecution", id: "c1", command: "ls", cwd: "/w", status: "completed", aggregatedOutput: "a.txt\n", exitCode: 0 } });
    feed("item/started", {
      item: { type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "/w/a.txt", kind: { type: "add" }, diff: "+x" }] },
    });
    feed("item/completed", {
      item: { type: "fileChange", id: "f1", status: "completed", changes: [{ path: "/w/a.txt", kind: { type: "add" }, diff: "+x" }] },
    });
    feed("item/agentMessage/delta", { itemId: "m1", delta: "Fer" });
    feed("item/agentMessage/delta", { itemId: "m1", delta: "tig" });
    feed("item/completed", { item: { type: "agentMessage", id: "m1", text: "Fertig" } });
    feed("thread/tokenUsage/updated", {
      tokenUsage: { last: { totalTokens: 15, inputTokens: 10, cachedInputTokens: 0, outputTokens: 4, reasoningOutputTokens: 1 }, total: {} },
    });
    feed("turn/plan/updated", { plan: [{ step: "A", status: "inProgress" }, { step: "B", status: "pending" }] });
    const end = feed("turn/completed", { turn: { id: "turn_1", status: "completed", error: null } });

    expect(end).toEqual({ type: "turn.end", reason: "completed", finalText: "Fertig" });
    expect(all).toEqual([
      { type: "thinking.delta", messageKey: "r1", text: "denke" },
      { type: "tool.start", callId: "c1", tool: "shell", title: "Führt aus: ls", input: { command: "ls", cwd: "/w" } },
      { type: "tool.update", callId: "c1", output: "a.txt\n" },
      { type: "tool.end", callId: "c1", status: "done", output: "a.txt\n" },
      { type: "tool.start", callId: "f1", tool: "apply_patch", title: "Ändert Datei a.txt", input: { changes: [{ path: "/w/a.txt", kind: "add" }] } },
      { type: "tool.end", callId: "f1", status: "done", output: "+x" },
      { type: "file.change", path: "/w/a.txt", change: "create" },
      { type: "text.delta", messageKey: "m1", text: "Fer" },
      { type: "text.delta", messageKey: "m1", text: "tig" },
      { type: "text.done", messageKey: "m1", text: "Fertig" },
      {
        type: "plan",
        entries: [
          { content: "A", status: "in_progress" },
          { content: "B", status: "pending" },
        ],
      },
      { type: "usage", inputTokens: 10, outputTokens: 5 },
    ]);
  });

  it("maps failures and usage limits", () => {
    const m = new CodexTurnMapper();
    const r = m.map("turn/completed", { ...base, turn: { id: "turn_1", status: "failed", error: { message: "Limit erreicht", codexErrorInfo: "usageLimitExceeded" } } });
    expect(r.end).toEqual({ type: "turn.end", reason: "limit" });
    expect(r.events).toContainEqual({ type: "error", message: "Limit erreicht", retryable: false });
    expect(m.map("item/completed", { ...base, item: { type: "commandExecution", id: "c", command: "x", cwd: "/", status: "declined" } }).events).toEqual([
      { type: "tool.end", callId: "c", status: "denied", output: "" },
    ]);
    expect(m.map("error", { ...base, error: { message: "retrying" }, willRetry: true }).events).toEqual([]);
  });

  it("maps mcp tool calls", () => {
    const m = new CodexTurnMapper();
    expect(m.map("item/started", { ...base, item: { type: "mcpToolCall", id: "t", server: "bibu", tool: "memory_search", status: "inProgress", arguments: { query: "x" } } }).events[0]).toMatchObject({
      type: "tool.start",
      tool: "mcp__bibu__memory_search",
    });
    expect(
      m.map("item/completed", {
        ...base,
        item: { type: "mcpToolCall", id: "t", server: "bibu", tool: "memory_search", status: "completed", arguments: {}, result: { content: [{ type: "text", text: "ok" }] } },
      }).events,
    ).toEqual([{ type: "tool.end", callId: "t", status: "done", output: "ok" }]);
  });
});

describe("codex helpers", () => {
  it("maps rate limits", () => {
    expect(rateLimitsToUsage({ primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1730947200 }, secondary: { usedPercent: 3, windowDurationMins: 10080 } })).toEqual({
      type: "usage",
      limits: [
        { label: "5h", usedPercent: 25, resetsAt: new Date(1730947200 * 1000).toISOString() },
        { label: "Woche", usedPercent: 3 },
      ],
    });
    expect(rateLimitsToUsage({})).toBeNull();
  });

  it("builds approval info", () => {
    expect(commandApprovalInfo({ command: "rm -rf build", cwd: "/w" }, undefined)).toMatchObject({ summary: "Befehl ausführen: rm -rf build", risk: "destructive" });
    expect(commandApprovalInfo({ networkApprovalContext: { host: "example.com", protocol: "https" } }, undefined)).toMatchObject({ risk: "external" });
    const item = { type: "fileChange" as const, id: "f", status: "inProgress" as const, changes: [{ path: "/w/a", kind: { type: "delete" as const }, diff: "" }] };
    expect(fileChangeApprovalInfo({}, item)).toMatchObject({ summary: "Dateien ändern: /w/a", risk: "destructive" });
  });

  it("parses login status", () => {
    expect(parseCodexLoginStatus("codex", "Not logged in", 1)).toEqual({ harness: "codex", status: "logged_out", method: "none" });
    expect(parseCodexLoginStatus("codex", "Logged in using ChatGPT", 0)).toMatchObject({ status: "ready", method: "subscription" });
    expect(parseCodexLoginStatus("codex", "Logged in using an API key - sk-***", 0)).toMatchObject({ status: "ready", method: "api_key" });
  });
});
