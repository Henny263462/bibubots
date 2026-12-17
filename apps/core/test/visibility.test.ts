import { TOOLS } from "@bibubots/shared";
import { describe, expect, it } from "vitest";
import { toMcpTool } from "../src/mcp/gateway.js";
import { callableTools, searchTools, visibleTools } from "../src/mcp/visibility.js";

const names = (t: { name: string }[]) => t.map((x) => x.name);

describe("tool visibility", () => {
  it("every bot sees every tool; native mode keeps tools_search/tools_call for tools added later", () => {
    const v = names(visibleTools({ mode: "native", isTask: false }));
    expect(v).toContain("chat_send");
    expect(v).toContain("send_ui");
    expect(v).toContain("task_start");
    expect(v).toContain("web_search");
    expect(v).toContain("browser_open");
    expect(v).toContain("routine_create");
    expect(v).toContain("tools_search");
    expect(v).toContain("tools_call");
  });

  it("meta mode exposes only alwaysLoad tools + tools_search/tools_call", () => {
    const v = names(visibleTools({ mode: "meta", isTask: false }));
    expect(v.sort()).toEqual(["chat_react", "chat_send", "memory_search", "send_message", "send_ui", "task_start", "task_status", "tools_call", "tools_search", "update_ui"].sort());
  });

  it("tasks cannot start tasks, chat or decide about screens", () => {
    const v = names(callableTools({ isTask: true }));
    expect(v).not.toContain("task_start");
    expect(v).not.toContain("send_message");
    expect(v).not.toContain("send_ui");
    expect(v).not.toContain("screen_assign");
    expect(v).toContain("screen_request");
    expect(v).toContain("computer_click");
  });

  it("alwaysLoad tools carry the anthropic meta flag and a JSON schema", () => {
    const t = toMcpTool(TOOLS.find((x) => x.name === "task_start")!);
    expect(t._meta).toEqual({ "anthropic/alwaysLoad": true });
    // chatting must never be deferred behind tool search
    expect(toMcpTool(TOOLS.find((x) => x.name === "send_message")!)._meta).toEqual({ "anthropic/alwaysLoad": true });
    expect(toMcpTool(TOOLS.find((x) => x.name === "chat_react")!)._meta).toEqual({ "anthropic/alwaysLoad": true });
    expect(t.inputSchema.type).toBe("object");
    expect(Object.keys(t.inputSchema.properties ?? {})).toContain("prompt");
    expect(toMcpTool(TOOLS.find((x) => x.name === "web_scrape")!)._meta).toBeUndefined();
  });

  it("tools_search scores name, group and description", () => {
    const all = callableTools({ isTask: false });
    expect(searchTools(all, "browser click", 3)[0]?.name).toBe("browser_click");
    expect(names(searchTools(all, "routine", 5))).toContain("routine_create");
    expect(searchTools(all, "web search", 1)[0]?.name).toBe("web_search");
    expect(searchTools(all, "zzzzqq", 5)).toEqual([]);
  });
});
