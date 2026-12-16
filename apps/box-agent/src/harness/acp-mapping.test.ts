import { describe, expect, it } from "vitest";
import { AcpEventMapper } from "./acp-mapping.js";

describe("AcpEventMapper", () => {
  it("groups text around tool calls and ends the turn", () => {
    const m = new AcpEventMapper("run1");
    const ev = [
      ...m.map({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hmm" } }),
      ...m.map({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Ich schaue " } }),
      ...m.map({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "nach." } }),
      ...m.map({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Liest a.md", kind: "read", status: "pending", rawInput: { path: "a.md" } }),
      ...m.map({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "in_progress", content: [{ type: "content", content: { type: "text", text: "teil" } }] }),
      ...m.map({
        sessionUpdate: "tool_call_update",
        toolCallId: "t1",
        status: "completed",
        content: [{ type: "diff", path: "/w/b.md", oldText: "a", newText: "b" }],
      }),
      ...m.map({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Fertig." } }),
      ...m.map({ sessionUpdate: "plan", entries: [{ content: "Schritt", priority: "high", status: "in_progress" }] }),
      ...m.end("end_turn"),
    ];
    expect(ev).toEqual([
      { type: "thinking.delta", messageKey: "run1:0:thought", text: "hmm" },
      { type: "text.delta", messageKey: "run1:0", text: "Ich schaue " },
      { type: "text.delta", messageKey: "run1:0", text: "nach." },
      { type: "tool.start", callId: "t1", tool: "read", title: "Liest a.md", input: { path: "a.md" } },
      { type: "tool.update", callId: "t1", output: "teil" },
      { type: "tool.end", callId: "t1", status: "done", output: "--- /w/b.md\nb" },
      { type: "file.change", path: "/w/b.md", change: "edit" },
      { type: "text.delta", messageKey: "run1:1", text: "Fertig." },
      { type: "plan", entries: [{ content: "Schritt", status: "in_progress" }] },
      { type: "text.done", messageKey: "run1:0", text: "Ich schaue nach." },
      { type: "text.done", messageKey: "run1:1", text: "Fertig." },
      { type: "turn.end", reason: "completed", finalText: "Fertig." },
    ]);
  });

  it("maps denials, cancel and usage", () => {
    const m = new AcpEventMapper("r");
    m.map({ sessionUpdate: "tool_call", toolCallId: "x", title: "rm", kind: "delete" });
    expect(m.deny("x")).toEqual([{ type: "tool.end", callId: "x", status: "denied" }]);
    expect(m.map({ sessionUpdate: "tool_call_update", toolCallId: "x", status: "failed" })).toEqual([]);
    expect(m.map({ sessionUpdate: "usage_update", used: 50, size: 200, cost: { amount: 0.12, currency: "USD" } })).toEqual([
      { type: "usage", costUsd: 0.12, limits: [{ label: "Kontext", usedPercent: 25 }] },
    ]);
    expect(m.end("cancelled")).toEqual([{ type: "turn.end", reason: "interrupted" }]);
    expect(new AcpEventMapper("q").end("refusal")).toEqual([{ type: "turn.end", reason: "error" }]);
  });
});
