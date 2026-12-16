import { describe, expect, it } from "vitest";
import { defaultDecision, evaluatePolicy, globMatch, type RuleLike } from "../src/services/policy.js";

const q = (tool: string, risk: "read" | "write" | "external" | "destructive" | "payment" | "privilege" = "write") => ({
  tool,
  risk,
  userId: "usr_a",
  botId: "bot_a",
});
const rule = (r: Partial<RuleLike> & Pick<RuleLike, "toolPattern" | "decision">): RuleLike => ({ userId: null, botId: null, ...r });

describe("policy engine", () => {
  it("globs match tool names", () => {
    expect(globMatch("mail_*", "mail_send")).toBe(true);
    expect(globMatch("harness:*", "harness:Bash")).toBe(true);
    expect(globMatch("harness:Bash", "harness:Bash")).toBe(true);
    expect(globMatch("web_?earch", "web_search")).toBe(true);
    expect(globMatch("web.search", "webXsearch")).toBe(false);
    expect(globMatch("*", "anything")).toBe(true);
  });

  it("defaults by risk", () => {
    expect(defaultDecision("read")).toBe("allow");
    expect(defaultDecision("write")).toBe("allow");
    for (const r of ["external", "destructive", "payment", "privilege"] as const) expect(defaultDecision(r)).toBe("ask");
    expect(evaluatePolicy([], q("web_search", "read"))).toBe("allow");
    expect(evaluatePolicy([], q("harness:Bash", "external"))).toBe("ask");
  });

  it("deny wins over allow in any scope", () => {
    const rules = [
      rule({ userId: "usr_a", botId: "bot_a", toolPattern: "harness:Bash", decision: "allow" }),
      rule({ toolPattern: "harness:*", decision: "deny" }),
    ];
    expect(evaluatePolicy(rules, q("harness:Bash", "external"))).toBe("deny");
  });

  it("more specific scope wins: bot > user > instance", () => {
    const rules = [
      rule({ toolPattern: "harness:*", decision: "ask" }),
      rule({ userId: "usr_a", toolPattern: "harness:*", decision: "allow" }),
    ];
    expect(evaluatePolicy(rules, q("harness:Bash", "external"))).toBe("allow");
    rules.push(rule({ userId: "usr_a", botId: "bot_a", toolPattern: "harness:Bash", decision: "ask" }));
    expect(evaluatePolicy(rules, q("harness:Bash", "external"))).toBe("ask");
  });

  it("within a scope the more specific pattern wins, ties ask", () => {
    const rules = [
      rule({ userId: "usr_a", toolPattern: "*", decision: "ask" }),
      rule({ userId: "usr_a", toolPattern: "web_*", decision: "allow" }),
    ];
    expect(evaluatePolicy(rules, q("web_search", "external"))).toBe("allow");
    expect(evaluatePolicy(rules, q("chat_send", "write"))).toBe("ask");
    const tie = [rule({ userId: "usr_a", toolPattern: "a*", decision: "allow" }), rule({ userId: "usr_a", toolPattern: "*a", decision: "ask" })];
    expect(evaluatePolicy(tie, q("aa", "write"))).toBe("ask");
  });

  it("ignores other users' and other bots' rules", () => {
    const rules = [
      rule({ userId: "usr_b", toolPattern: "*", decision: "deny" }),
      rule({ userId: "usr_a", botId: "bot_b", toolPattern: "*", decision: "deny" }),
    ];
    expect(evaluatePolicy(rules, q("web_search", "read"))).toBe("allow");
  });

  it("privilege never becomes allow", () => {
    const rules = [rule({ userId: "usr_a", botId: "bot_a", toolPattern: "bots_update_instructions", decision: "allow" })];
    expect(evaluatePolicy(rules, q("bots_update_instructions", "privilege"))).toBe("ask");
  });
});
