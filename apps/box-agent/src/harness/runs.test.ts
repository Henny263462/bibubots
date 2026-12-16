import os from "node:os";
import path from "node:path";
import type { BotEvent, BoxEvent, TurnStartParams } from "@bibubots/shared";
import { TurnStartParams as TurnStartSchema } from "@bibubots/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { setConfig } from "../config.js";
import { AsyncQueue } from "../util/async-queue.js";
import { RunManager } from "./runs.js";
import type { HarnessAdapter, RunContext } from "./types.js";

const params = (over: Partial<TurnStartParams> = {}): TurnStartParams =>
  TurnStartSchema.parse({
    runId: "run1",
    botId: "bot1",
    sessionKey: "conv1",
    harness: { id: "fake", kind: "claude", label: "Fake" },
    model: "default",
    cwd: "/home/bibu/bots/bot1",
    systemPrompt: "sys",
    prompt: { text: "hi" },
    mcp: { url: "http://core/mcp", token: "t", mode: "native" },
    ...over,
  });

/** Fake adapter whose behaviour is scripted per test. */
function fakeAdapter(script: (ctx: RunContext, q: AsyncQueue<BotEvent>) => void, onInterrupt?: (q: AsyncQueue<BotEvent>) => void): HarnessAdapter {
  return {
    kind: "claude",
    startTurn(ctx) {
      const q = new AsyncQueue<BotEvent>();
      script(ctx, q);
      return { events: q, steer: async () => true, interrupt: async () => onInterrupt?.(q) };
    },
    authStatus: async () => ({ harness: "fake", status: "ready" }),
    listModels: async () => [],
    loginCommand: async () => null,
    logout: async () => false,
  };
}

const runEvents = (evs: BoxEvent[]) => evs.filter((e): e is Extract<BoxEvent, { type: "run.event" }> => e.type === "run.event").map((e) => e.event);
const waitFor = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe("RunManager", () => {
  beforeAll(() => setConfig({ boxHome: path.join(os.tmpdir(), "bibu-runs-test") }));

  it("forwards events, adds a missing turn.end and rejects duplicate runIds", async () => {
    const out: BoxEvent[] = [];
    const rm = new RunManager((e) => out.push(e), () =>
      fakeAdapter((_ctx, q) => {
        q.push({ type: "text.delta", messageKey: "m", text: "a" });
        q.close();
      }),
    );
    expect(rm.start(params())).toBe(true);
    expect(rm.start(params())).toBe(false);
    await waitFor(() => rm.activeCount === 0);
    expect(runEvents(out)).toEqual([
      { type: "text.delta", messageKey: "m", text: "a" },
      { type: "turn.end", reason: "completed" },
    ]);
  });

  it("routes approvals", async () => {
    const out: BoxEvent[] = [];
    const rm = new RunManager((e) => out.push(e), () =>
      fakeAdapter((ctx, q) => {
        void ctx.requestApproval({ tool: "harness:Bash", input: { command: "ls" }, summary: "Befehl ausführen: ls", risk: "write" }).then((d) => {
          q.push({ type: "text.done", messageKey: "m", text: d.decision });
          q.push({ type: "turn.end", reason: "completed" });
          q.close();
        });
      }),
    );
    rm.start(params({ runId: "r2" }));
    await waitFor(() => runEvents(out).some((e) => e.type === "approval.request"));
    const req = runEvents(out).find((e) => e.type === "approval.request") as Extract<BotEvent, { type: "approval.request" }>;
    expect(req).toMatchObject({ tool: "harness:Bash", risk: "write" });
    expect(rm.answerApproval("r2", "nope", { decision: "allow" })).toBe(false);
    expect(rm.answerApproval("r2", req.requestId, { decision: "allow" })).toBe(true);
    await waitFor(() => rm.activeCount === 0);
    expect(runEvents(out).slice(-2)).toEqual([
      { type: "text.done", messageKey: "m", text: "allow" },
      { type: "turn.end", reason: "completed" },
    ]);
  });

  it("interrupts and enforces the budget", async () => {
    const out: BoxEvent[] = [];
    const rm = new RunManager((e) => out.push(e), () =>
      fakeAdapter(
        () => undefined,
        (q) => {
          q.push({ type: "turn.end", reason: "interrupted" });
          q.close();
        },
      ),
    );
    rm.start(params({ runId: "r3" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(await rm.interrupt("r3")).toBe(true);
    await waitFor(() => rm.activeCount === 0);
    expect(runEvents(out)).toEqual([{ type: "turn.end", reason: "interrupted" }]);

    out.length = 0;
    rm.start(params({ runId: "r4", budgetSeconds: 1 }));
    await waitFor(() => rm.activeCount === 0);
    const evs = runEvents(out);
    expect(evs[0]).toMatchObject({ type: "error" });
    expect(evs[evs.length - 1]).toEqual({ type: "turn.end", reason: "limit" });
    expect(evs.filter((e) => e.type === "turn.end")).toHaveLength(1);
  });
});
