import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { JsonRpcError, JsonRpcPeer } from "./jsonrpc.js";

function setup(onRequest = async (_m: string, _p: unknown): Promise<unknown> => ({})) {
  const toPeer = new PassThrough();
  const fromPeer = new PassThrough();
  const notes: Array<[string, unknown]> = [];
  const peer = new JsonRpcPeer(toPeer, fromPeer, onRequest, (m, p) => notes.push([m, p]));
  const written: Array<Record<string, unknown>> = [];
  fromPeer.setEncoding("utf8");
  fromPeer.on("data", (d: string) => {
    for (const line of d.split("\n").filter(Boolean)) written.push(JSON.parse(line) as Record<string, unknown>);
  });
  const send = (msg: unknown) => toPeer.write(`${JSON.stringify(msg)}\n`);
  return { peer, notes, written, send };
}

const tick = () => new Promise((r) => setTimeout(r, 10));

describe("JsonRpcPeer", () => {
  it("correlates responses and errors", async () => {
    const { peer, written, send } = setup();
    const a = peer.request("thread/start", { model: "x" });
    const b = peer.request("turn/start", {});
    await tick();
    expect(written[0]).toEqual({ id: 1, method: "thread/start", params: { model: "x" } });
    expect(written[0]).not.toHaveProperty("jsonrpc");
    send({ id: 2, error: { code: -32600, message: "bad" } });
    send({ id: 1, result: { thread: { id: "t" } } });
    await expect(a).resolves.toEqual({ thread: { id: "t" } });
    await expect(b).rejects.toBeInstanceOf(JsonRpcError);
  });

  it("dispatches notifications and server requests, handles split lines", async () => {
    const { notes, written, send } = setup(async (m) => {
      if (m === "item/commandExecution/requestApproval") return { decision: "accept" };
      throw new JsonRpcError(-32601, "nope");
    });
    send({ method: "turn/started", params: { turn: { id: "x" } } });
    send({ id: 7, method: "item/commandExecution/requestApproval", params: {} });
    send({ id: 8, method: "other", params: {} });
    await tick();
    expect(notes).toEqual([["turn/started", { turn: { id: "x" } }]]);
    expect(written).toContainEqual({ id: 7, result: { decision: "accept" } });
    expect(written).toContainEqual({ id: 8, error: { code: -32601, message: "nope" } });
  });

  it("rejects pending requests on close", async () => {
    const { peer } = setup();
    const p = peer.request("x");
    peer.close(new Error("gone"));
    await expect(p).rejects.toThrow("gone");
    await expect(peer.request("y")).rejects.toThrow();
  });
});
