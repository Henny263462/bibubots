import type { TurnStartParams } from "@bibubots/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, FakeBox, makeEnv, signUp, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let box: FakeBox;

beforeAll(async () => {
  env = await makeEnv();
  const s = await signUp(env.app, "karte@example.de", "Karla");
  a = api(env.app, s.token!);
  box = await new FakeBox(env.core, s.body.user.id).connect();
});
afterAll(async () => env.close());

const nextTurn = async (after: number) => (await waitFor(() => box.callsOf("turn.start")[after], 5000, "turn.start")).params as TurnStartParams;

describe("interactive cards", () => {
  it("taps reach the bot silently; the bot updates its live card in place", async () => {
    const { conversation } = (await a.post("/api/bots", { name: "Liste" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Einkaufsliste bitte" });
    const t = await nextTurn(n);
    const binding = (await env.core.gateway.authenticate(t.mcp.token))!;
    const blocks = [{ type: "list", items: [{ title: "Milch", action: { id: "milch", label: "Erledigt" } }, { title: "Brot", action: { id: "brot", label: "Erledigt" } }] }];
    const sent = await env.core.gateway.callTool(binding, "send_ui", { text: "Hier:", blocks, live: true });
    expect(sent.isError).toBe(false);
    await box.emit(t.runId, { type: "turn.end", reason: "completed" });

    const list = async () => (await a.get(`/api/conversations/${conversation.id}/messages`)).body.messages as { id: string; author: { kind: string }; parts: { type: string; [k: string]: unknown }[] }[];
    const card = (await list()).find((m) => m.parts.some((p) => p.type === "ui"))!;
    const countBefore = (await list()).length;

    const m = box.callsOf("turn.start").length;
    const tap = await a.post(`/api/messages/${card.id}/ui-action`, { action: "milch" });
    expect(tap.status).toBe(200);
    const ui = tap.body.parts.find((p: { type: string }) => p.type === "ui");
    expect(ui.live).toBe(true);
    expect(ui.response).toBeUndefined();
    expect(ui.last.label).toBe("Erledigt");
    // no visible reply message of the person
    expect((await list()).length).toBe(countBefore);

    const t2 = await nextTurn(m);
    expect(t2.prompt.text).toContain("[System] Karla hat auf deiner Karte");
    expect(t2.prompt.text).toContain("update_ui");
    const b2 = (await env.core.gateway.authenticate(t2.mcp.token))!;
    const read = await env.core.gateway.callTool(b2, "update_ui", { message: card.id });
    expect(JSON.stringify(read.content)).toContain("Milch");
    const upd = await env.core.gateway.callTool(b2, "update_ui", {
      message: card.id,
      ops: [
        { path: "0.items.0.done", value: true },
        { path: "0.items.2", value: { title: "Eier" } },
      ],
      text: "Aktualisiert:",
    });
    expect(upd.isError).toBe(false);
    const bad = await env.core.gateway.callTool(b2, "update_ui", { message: card.id, ops: [{ path: "0.items.9.done", value: true }] });
    expect(bad.isError).toBe(true);
    await box.emit(t2.runId, { type: "turn.end", reason: "completed" });

    const after = (await list()).find((x) => x.id === card.id)!;
    const part = after.parts.find((p) => p.type === "ui") as unknown as { blocks: { items: { title: string; done?: boolean }[] }[]; updatedAt?: string };
    expect(part.blocks[0]!.items.map((i) => i.title)).toEqual(["Milch", "Brot", "Eier"]);
    expect(part.blocks[0]!.items[0]!.done).toBe(true);
    expect(part.updatedAt).toBeTruthy();
    expect(after.parts.find((p) => p.type === "text")?.text).toBe("Aktualisiert:");
  });

  it("a normal card locks after the first answer", async () => {
    const { conversation } = (await a.post("/api/bots", { name: "Frage" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Frag mich was" });
    const t = await nextTurn(n);
    const binding = (await env.core.gateway.authenticate(t.mcp.token))!;
    await env.core.gateway.callTool(binding, "send_ui", { blocks: [{ type: "buttons", items: [{ id: "ja", label: "Ja" }, { id: "nein", label: "Nein" }] }] });
    await box.emit(t.runId, { type: "turn.end", reason: "completed" });
    const msgs = (await a.get(`/api/conversations/${conversation.id}/messages`)).body.messages as { id: string; parts: { type: string }[] }[];
    const card = msgs.find((m) => m.parts.some((p) => p.type === "ui"))!;
    expect((await a.post(`/api/messages/${card.id}/ui-action`, { action: "ja" })).status).toBe(200);
    expect((await a.post(`/api/messages/${card.id}/ui-action`, { action: "nein" })).status).toBe(409);
  });
});
