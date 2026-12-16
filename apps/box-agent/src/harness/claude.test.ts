import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { ClaudeEventMapper, parseClaudeAuthStatus, rateLimitToUsage } from "./claude.js";

const msg = (m: Record<string, unknown>) => ({ uuid: "u", session_id: "sess_1", parent_tool_use_id: null, ...m }) as unknown as SDKMessage;

describe("ClaudeEventMapper", () => {
  it("maps stream, tools, results", () => {
    const m = new ClaudeEventMapper();
    const ev = [
      ...m.map(msg({ type: "system", subtype: "init" })),
      ...m.map(msg({ type: "stream_event", event: { type: "message_start", message: { id: "msg_1" } } })),
      ...m.map(msg({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hm" } } })),
      ...m.map(msg({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hal" } } })),
      ...m.map(
        msg({
          type: "assistant",
          message: {
            id: "msg_1",
            content: [
              { type: "text", text: "Hallo" },
              { type: "tool_use", id: "tu_1", name: "Write", input: { file_path: "/w/a.md", content: "x" } },
            ],
          },
        }),
      ),
      ...m.map(
        msg({
          type: "user",
          message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "ok", is_error: false }] },
          tool_use_result: { type: "create", filePath: "/w/a.md" },
        }),
      ),
    ];
    expect(ev).toEqual([
      { type: "session", nativeSessionId: "sess_1" },
      { type: "thinking.delta", messageKey: "msg_1", text: "hm" },
      { type: "text.delta", messageKey: "msg_1", text: "Hal" },
      { type: "text.done", messageKey: "msg_1", text: "Hallo" },
      { type: "tool.start", callId: "tu_1", tool: "Write", title: "Schreibt Datei a.md", input: { file_path: "/w/a.md", content: "x" } },
      { type: "tool.end", callId: "tu_1", status: "done", output: "ok" },
      { type: "file.change", path: "/w/a.md", change: "create" },
    ]);

    m.deniedToolUses.add("tu_2");
    expect(m.map(msg({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_2", content: "denied", is_error: true }] } }))).toEqual([
      { type: "tool.end", callId: "tu_2", status: "denied", output: "denied" },
    ]);

    const result = msg({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "Hallo",
      total_cost_usd: 0.01,
      usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 0, output_tokens: 3 },
    });
    expect(m.map(result)).toEqual([{ type: "usage", inputTokens: 15, outputTokens: 3, costUsd: 0.01 }]);
    expect(m.endFromResult(result as Extract<SDKMessage, { type: "result" }>, false)).toEqual({ type: "turn.end", reason: "completed", finalText: "Hallo" });
    const err = msg({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], usage: {} }) as Extract<SDKMessage, { type: "result" }>;
    expect(m.endFromResult(err, true)).toEqual({ type: "turn.end", reason: "interrupted" });
    expect(m.endFromResult(err, false)).toEqual({ type: "turn.end", reason: "error" });
  });

  it("skips subagent text", () => {
    const m = new ClaudeEventMapper();
    m.map(msg({ type: "system" }));
    expect(m.map(msg({ type: "assistant", parent_tool_use_id: "x", message: { id: "m", content: [{ type: "text", text: "inner" }] } }))).toEqual([]);
  });
});

describe("claude helpers", () => {
  it("maps rate limits", () => {
    expect(rateLimitToUsage({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.72, resetsAt: 1730947200 })).toEqual({
      type: "usage",
      limits: [{ label: "5h", usedPercent: 72, resetsAt: new Date(1730947200 * 1000).toISOString() }],
    });
    expect(rateLimitToUsage({ status: "allowed" })).toBeNull();
  });

  it("parses auth status", () => {
    expect(parseClaudeAuthStatus("claude", '{"loggedIn": false, "authMethod": "none"}', 1)).toEqual({ harness: "claude", status: "logged_out", method: "none" });
    expect(parseClaudeAuthStatus("claude", '{"loggedIn": true, "authMethod": "claude.ai", "email": "a@b.de", "subscriptionType": "max"}', 0)).toEqual({
      harness: "claude",
      status: "ready",
      method: "subscription",
      account: "a@b.de",
      detail: "max",
    });
    expect(parseClaudeAuthStatus("claude", '{"loggedIn": true, "authMethod": "api_key"}', 0)).toMatchObject({ method: "api_key" });
  });
});
