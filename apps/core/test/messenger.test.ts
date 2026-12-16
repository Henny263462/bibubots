import type { ServerEvent, TurnStartParams } from "@bibubots/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shortRef } from "../src/util.js";
import { api, FakeBox, makeEnv, signUp, sleep, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let userId: string;
let box: FakeBox;

beforeAll(async () => {
  env = await makeEnv();
  const s = await signUp(env.app, "m@example.de", "Mama");
  a = api(env.app, s.token!);
  userId = s.body.user.id;
  box = await new FakeBox(env.core, userId).connect();
});
afterAll(async () => env.close());

type Msg = { id: string; replyToId: string | null; status: string; author: { kind: string; id: string | null }; parts: { type: string; text?: string; kind?: string; undoToken?: string }[] };

const eventsOf = <T extends ServerEvent["type"]>(type: T) =>
  env.events.filter((e) => e.event.type === type && e.userId === userId).map((e) => e.event as Extract<ServerEvent, { type: T }>);

async function nextTurn(after: number, pred: (p: TurnStartParams) => boolean = () => true): Promise<TurnStartParams> {
  const call = await waitFor(() => box.callsOf("turn.start").slice(after).find((c) => pred(c.params as TurnStartParams)), 5000, "turn.start");
  return call.params as TurnStartParams;
}

async function botMessages(convId: string, botId: string, count: number): Promise<Msg[]> {
  return waitFor(async () => {
    const list = ((await a.get(`/api/conversations/${convId}/messages`)).body.messages as Msg[]).filter((m) => m.author.id === botId);
    return list.length >= count && list.every((m) => m.status !== "streaming") ? list : null;
  }, 5000, `${count} bot messages`);
}

describe("messenger-style answers", () => {
  it("[[split]] (also cut across deltas) produces several bubbles and is never shown", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Splitter" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Hi" });
    const t = await nextTurn(n);
    expect(t.prompt.text).toContain("Hi");
    expect(t.systemPrompt).toContain("[[split]]");
    expect(t.systemPrompt).toContain("[[reply:#");
    await box.emitAll(t.runId, [
      { type: "text.delta", messageKey: "a", text: "Okay![[sp" },
      { type: "text.delta", messageKey: "a", text: "lit]]\nZweite [x]" },
      { type: "text.delta", messageKey: "a", text: " Nachricht[" },
      { type: "text.delta", messageKey: "a", text: "[split]]  Dritte" },
      { type: "text.done", messageKey: "a", text: "Okay![[split]]\nZweite [x] Nachricht[[split]]  Dritte" },
      { type: "turn.end", reason: "completed" },
    ]);
    const msgs = await botMessages(conversation.id, bot.id, 3);
    expect(msgs.map((m) => m.parts)).toEqual([[{ type: "text", text: "Okay!" }], [{ type: "text", text: "Zweite [x] Nachricht" }], [{ type: "text", text: "Dritte" }]]);
    const ids = new Set(msgs.map((m) => m.id));
    const deltas = eventsOf("message.delta").filter((d) => ids.has(d.messageId));
    expect(deltas.some((d) => d.text.includes("[[") || d.text.includes("]]"))).toBe(false);
    expect(eventsOf("message.updated").some((e) => ids.has(e.message.id) && JSON.stringify(e.message.parts).includes("[[split"))).toBe(false);
    // one turn = one push
    await waitFor(() => env.core.push.sent.some((p) => p.payload.data.conversationId === conversation.id));
    expect(env.core.push.sent.filter((p) => p.payload.data.conversationId === conversation.id).map((p) => p.payload.body)).toEqual(["Dritte"]);
    // empty bubbles (split at the very start) are dropped
    const m = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Nochmal" });
    const t2 = await nextTurn(m);
    await box.emitAll(t2.runId, [
      { type: "text.delta", messageKey: "a", text: "[[split]]Nur eine" },
      { type: "turn.end", reason: "completed" },
    ]);
    const after = await botMessages(conversation.id, bot.id, 4);
    expect(after).toHaveLength(4);
    expect(after[3]!.parts).toEqual([{ type: "text", text: "Nur eine" }]);
  });

  it("reply rules: no quote for a single message, quote for several, for a stale trigger, in groups, and explicit markers", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Zitierer" })).body;
    // single message in a direct chat → no quote
    let n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "eins" });
    const t1 = await nextTurn(n);
    await box.emit(t1.runId, { type: "text.delta", messageKey: "a", text: "Antwort eins" });
    await waitFor(() => eventsOf("message.created").some((e) => e.message.author.id === bot.id));
    // two more arrive during the turn → next turn has two new messages → quote the last one
    const m2 = (await a.post(`/api/conversations/${conversation.id}/messages`, { text: "zwei" })).body;
    const m3 = (await a.post(`/api/conversations/${conversation.id}/messages`, { text: "drei" })).body;
    n = box.callsOf("turn.start").length;
    await box.emit(t1.runId, { type: "turn.end", reason: "completed" });
    let msgs = await botMessages(conversation.id, bot.id, 1);
    expect(msgs[0]!.replyToId).toBeNull();
    const t2 = await nextTurn(n);
    expect(t2.prompt.text).toContain(`[${shortRef(m2.id)} ·`);
    expect(t2.prompt.text).toContain(`[${shortRef(m3.id)} ·`);
    n = box.callsOf("turn.start").length;
    await box.emitAll(t2.runId, [{ type: "text.delta", messageKey: "a", text: "Zu zwei und drei" }, { type: "turn.end", reason: "completed" }]);
    msgs = await botMessages(conversation.id, bot.id, 2);
    expect(msgs[1]!.replyToId).toBe(m3.id);

    // explicit marker with a short ref (streamed in pieces) overrides and is stripped
    const m4 = (await a.post(`/api/conversations/${conversation.id}/messages`, { text: "vier" })).body;
    const t3 = await nextTurn(n);
    const ref = shortRef(m2.id);
    n = box.callsOf("turn.start").length;
    await box.emitAll(t3.runId, [
      { type: "text.delta", messageKey: "a", text: "[[re" },
      { type: "text.delta", messageKey: "a", text: `ply:${ref}]] Genau, zu zwei.` },
      { type: "turn.end", reason: "completed" },
    ]);
    msgs = await botMessages(conversation.id, bot.id, 3);
    expect(msgs[2]!.replyToId).toBe(m2.id);
    expect(msgs[2]!.parts).toEqual([{ type: "text", text: "Genau, zu zwei." }]);
    expect(eventsOf("message.delta").some((d) => d.messageId === msgs[2]!.id && d.text.includes("reply"))).toBe(false);
    void m4;

    // trigger no longer the latest message when the answer starts → quote
    const m5 = (await a.post(`/api/conversations/${conversation.id}/messages`, { text: "fünf" })).body;
    const t4 = await nextTurn(n);
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "sechs (dazwischen)" });
    n = box.callsOf("turn.start").length;
    await box.emitAll(t4.runId, [{ type: "text.delta", messageKey: "a", text: "Zu fünf" }, { type: "turn.end", reason: "completed" }]);
    msgs = await botMessages(conversation.id, bot.id, 4);
    expect(msgs[3]!.replyToId).toBe(m5.id);
    const t5 = await nextTurn(n);
    await box.emitAll(t5.runId, [{ type: "text.delta", messageKey: "a", text: "[[silent]]" }, { type: "turn.end", reason: "completed" }]);

    // group: always quote the waking message
    const g = (await a.post("/api/conversations", { title: "Runde", botIds: [bot.id] })).body;
    n = box.callsOf("turn.start").length;
    const gm = (await a.post(`/api/conversations/${g.id}/messages`, { text: "@Zitierer hallo" })).body;
    const tg = await nextTurn(n, (p) => p.sessionKey === g.id);
    await box.emitAll(tg.runId, [{ type: "text.delta", messageKey: "a", text: "Hallo Gruppe" }, { type: "turn.end", reason: "completed" }]);
    const gmsgs = await botMessages(g.id, bot.id, 1);
    expect(gmsgs[0]!.replyToId).toBe(gm.id);
  });

  it("chat_send accepts a short ref for replyToId", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Sender" })).body;
    const userMsg = (await env.core.chat.createMessage({ conversationId: conversation.id, userId, author: { kind: "user", id: userId }, parts: [{ type: "text", text: "Frage" }] }));
    const token = await env.core.gateway.issueToken({ userId, botId: bot.id, sessionKey: "x", conversationId: conversation.id, taskId: null, mode: "native" });
    const binding = (await env.core.gateway.authenticate(token))!;
    const res = await env.core.gateway.callTool(binding, "chat_send", { to: { kind: "conversation", id: conversation.id }, text: "Antwort", replyToId: shortRef(userMsg.id) });
    expect(res.isError).toBe(false);
    const sent = await botMessages(conversation.id, bot.id, 1);
    expect(sent[0]!.replyToId).toBe(userMsg.id);
    const bad = await env.core.gateway.callTool(binding, "chat_send", { to: { kind: "conversation", id: conversation.id }, text: "x", replyToId: "#zzzz" });
    expect(bad.isError).toBe(true);
  });

  it("notices from MCP tools join the running answer; undo still works; standalone without a turn", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Gründer", toolGroups: ["bots"] })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Mach einen Helfer" });
    const t = await nextTurn(n);
    const binding = (await env.core.gateway.authenticate(t.mcp.token))!;
    await box.emitAll(t.runId, [
      { type: "text.delta", messageKey: "a", text: "Mach ich!" },
      { type: "tool.start", callId: "c1", tool: "mcp__bibu__bots_create", title: "Bot anlegen", input: {} },
    ]);
    const res = await env.core.gateway.callTool(binding, "bots_create", { name: "Helferlein" });
    expect(res.isError).toBe(false);
    await box.emitAll(t.runId, [
      { type: "tool.end", callId: "c1", status: "done", output: "ok" },
      { type: "text.delta", messageKey: "b", text: "Helferlein ist da." },
      { type: "turn.end", reason: "completed" },
    ]);
    const msgs = await botMessages(conversation.id, bot.id, 2);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]!.parts).toEqual([{ type: "text", text: "Mach ich!" }]);
    expect(msgs[1]!.parts.map((p) => p.type)).toEqual(["tool", "notice", "text"]);
    const notice = msgs[1]!.parts[1]!;
    expect(notice.kind).toBe("bot.created");
    expect(notice.undoToken).toMatch(/^und_/);

    const undo = await a.post(`/api/undo/${notice.undoToken}`);
    expect(undo.status).toBe(200);
    const after = await botMessages(conversation.id, bot.id, 2);
    expect(after[1]!.parts[1]!.text).toContain("rückgängig gemacht");
    expect((await a.get("/api/bots")).body.some((b: { name: string }) => b.name === "Helferlein")).toBe(false);

    // no running turn for that session → standalone notice message
    const res2 = await env.core.gateway.callTool(binding, "bots_create", { name: "Zweiter" });
    expect(res2.isError).toBe(false);
    await sleep(50);
    const all = await botMessages(conversation.id, bot.id, 3);
    expect(all[2]!.parts.map((p) => p.type)).toEqual(["notice"]);
  });

  it("group loop protection counts a multi-bubble turn as one message", async () => {
    const x = (await a.post("/api/bots", { name: "Xana" })).body.bot;
    const y = (await a.post("/api/bots", { name: "Yuri" })).body.bot;
    const g = (await a.post("/api/conversations", { title: "Zwei", botIds: [x.id, y.id] })).body;
    await env.core.settings.updateInstance({ limits: { ...(await env.core.settings.instance()).limits, groupMaxConsecutiveBotMessages: 2 } });
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${g.id}/messages`, { text: "@Xana los" });
    const tx = await nextTurn(n, (p) => p.botId === x.id);
    const m = box.callsOf("turn.start").length;
    // three bubbles, one turn: Yuri must still be woken (1 consecutive bot turn < 2)
    await box.emitAll(tx.runId, [
      { type: "text.delta", messageKey: "a", text: "Eins[[split]]Zwei[[split]]@Yuri übernimm" },
      { type: "turn.end", reason: "completed" },
    ]);
    const ty = await nextTurn(m, (p) => p.botId === y.id);
    expect(ty.prompt.text).toContain("übernimm");
    await box.emitAll(ty.runId, [{ type: "turn.end", reason: "completed" }]);
  });
});
