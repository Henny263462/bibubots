import type { ServerEvent, TurnStartParams } from "@bibubots/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Binding } from "../src/mcp/tools.js";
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

type Part = { type: string; text?: string; tool?: string; kind?: string; undoToken?: string };
type Msg = { id: string; replyToId: string | null; status: string; author: { kind: string; id: string | null }; parts: Part[] };

const eventsOf = <T extends ServerEvent["type"]>(type: T) =>
  env.events.filter((e) => e.event.type === type && e.userId === userId).map((e) => e.event as Extract<ServerEvent, { type: T }>);

async function nextTurn(after: number, pred: (p: TurnStartParams) => boolean = () => true): Promise<TurnStartParams> {
  const call = await waitFor(() => box.callsOf("turn.start").slice(after).find((c) => pred(c.params as TurnStartParams)), 5000, "turn.start");
  return call.params as TurnStartParams;
}

async function messagesOf(convId: string, botId: string): Promise<Msg[]> {
  return ((await a.get(`/api/conversations/${convId}/messages`)).body.messages as Msg[]).filter((m) => m.author.id === botId);
}

/** Bot messages once the turn is over (nothing streaming any more). */
async function botMessages(convId: string, botId: string, count: number): Promise<Msg[]> {
  return waitFor(async () => {
    const list = await messagesOf(convId, botId);
    return list.length >= count && list.every((m) => m.status !== "streaming") ? list : null;
  }, 5000, `${count} bot messages`);
}

const visible = (msgs: Msg[]) => msgs.filter((m) => m.parts.some((p) => p.type === "text"));
const texts = (m: Msg) => m.parts.filter((p) => p.type === "text").map((p) => p.text);

async function bindingOf(t: TurnStartParams): Promise<Binding> {
  return (await env.core.gateway.authenticate(t.mcp.token))!;
}

const send = async (b: Binding, text: string, replyTo?: string) => {
  const res = await env.core.gateway.callTool(b, "send_message", { text, ...(replyTo ? { replyTo } : {}) });
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("") };
};

async function startTurn(convId: string, text: string, pred?: (p: TurnStartParams) => boolean) {
  const n = box.callsOf("turn.start").length;
  const userMsg = (await a.post(`/api/conversations/${convId}/messages`, { text })).body as { id: string };
  const t = await nextTurn(n, pred);
  return { t, b: await bindingOf(t), userMsg };
}

describe("messenger: chat messages are send_message tool calls", () => {
  it("posts complete messages in order; free text and steps go to the worklog of the next message", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Sender" })).body;
    const { t, b } = await startTurn(conversation.id, "Hi");
    expect(t.systemPrompt).toContain("send_message");
    expect(t.systemPrompt).not.toContain("[[split]]");
    expect(t.systemPrompt).toContain("replyTo");

    await box.emitAll(t.runId, [
      { type: "thinking.delta", messageKey: "m1", text: "Hmm" },
      { type: "text.delta", messageKey: "m1", text: "Ich schaue " },
      { type: "text.delta", messageKey: "m1", text: "mal nach" },
      { type: "tool.start", callId: "s1", tool: "mcp__bibu__send_message", title: "Nutzt Werkzeug send_message", input: { text: "Schau ich mir an!" } },
    ]);
    const r1 = await send(b, "Schau ich mir an!");
    expect(r1.isError).toBe(false);
    expect(r1.text).toMatch(/^Gesendet \(#/);
    await box.emitAll(t.runId, [
      { type: "tool.end", callId: "s1", status: "done", output: "ok" },
      { type: "tool.start", callId: "c1", tool: "Read", title: "Liest Datei", input: { path: "a.md" } },
      { type: "tool.end", callId: "c1", status: "done", output: "inhalt" },
      { type: "text.delta", messageKey: "m2", text: "Gefunden." },
    ]);
    await send(b, "Hier ist es.");
    await send(b, "Und noch was.");
    await box.emitAll(t.runId, [
      { type: "tool.start", callId: "r1", tool: "mcp__bibu__chat_react", title: "Reagiert", input: { messageId: "#x", emoji: "👍" } },
      { type: "tool.end", callId: "r1", status: "done" },
      { type: "tool.start", callId: "c2", tool: "Write", title: "Schreibt Datei", input: { path: "b.md" } },
      { type: "tool.end", callId: "c2", status: "done" },
      { type: "turn.end", reason: "completed", finalText: "Notiz am Ende" },
    ]);
    await waitFor(() => eventsOf("bot.activity").some((e) => e.botId === bot.id && e.activity === "idle"), 5000, "idle");

    const msgs = await botMessages(conversation.id, bot.id, 3);
    expect(msgs).toHaveLength(3);
    expect(msgs.every((m) => m.status === "done")).toBe(true);
    expect(msgs.map((m) => m.parts.map((p) => (p.type === "tool" ? `tool:${p.tool}` : `${p.type}:${p.text}`)))).toEqual([
      ["thinking:Hmm", "thinking:Ich schaue mal nach", "text:Schau ich mir an!"],
      ["tool:Read", "thinking:Gefunden.", "text:Hier ist es."],
      ["text:Und noch was.", "tool:Write"],
    ]);
    // the first message of a single direct message is not quoted
    expect(msgs[0]!.replyToId).toBeNull();
    // free text is only streamed as thinking, never as chat text
    const ids = new Set(env.events.map((e) => e.event).filter((e) => e.type === "message.created" && e.message.author.id === bot.id).map((e) => (e as Extract<ServerEvent, { type: "message.created" }>).message.id));
    const deltas = eventsOf("message.delta").filter((d) => ids.has(d.messageId));
    expect(deltas.some((d) => d.partType === "thinking" && d.text.includes("Ich schaue"))).toBe(true);
    expect(deltas.some((d) => d.partType === "text")).toBe(false);
    // each sent message notifies; the preview follows the last one
    const pushes = env.core.push.sent.filter((p) => p.payload.data.conversationId === conversation.id).map((p) => p.payload.body);
    expect(pushes).toEqual(["Schau ich mir an!", "Hier ist es.", "Und noch was."]);
    const conv = eventsOf("conversation.updated").filter((e) => e.conversation.id === conversation.id).pop();
    expect(conv?.conversation.lastMessagePreview).toBe("Und noch was.");
  });

  it("fallback: the final text is posted ([[split]], [[reply:]]); SILENT and text-less turns post nothing visible", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Altmodisch" })).body;
    let { t } = await startTurn(conversation.id, "Hallo");
    await box.emitAll(t.runId, [
      { type: "tool.start", callId: "c1", tool: "Read", title: "Liest", input: {} },
      { type: "tool.end", callId: "c1", status: "done" },
      { type: "text.delta", messageKey: "a", text: "Okay![[sp" },
      { type: "text.delta", messageKey: "a", text: "lit]]\nZweite" },
      { type: "turn.end", reason: "completed", finalText: "Okay![[split]]\nZweite" },
    ]);
    let msgs = await botMessages(conversation.id, bot.id, 2);
    expect(msgs.map((m) => m.parts.map((p) => p.type))).toEqual([["tool", "text"], ["text"]]);
    expect(msgs.map(texts)).toEqual([["Okay!"], ["Zweite"]]);
    expect(env.core.push.sent.filter((p) => p.payload.data.conversationId === conversation.id).map((p) => p.payload.body)).toEqual(["Zweite"]);

    // explicit reply marker in the fallback text
    const m2 = (await env.core.chat.createMessage({ conversationId: conversation.id, userId, author: { kind: "user", id: userId }, parts: [{ type: "text", text: "Frage A" }] }));
    ({ t } = await startTurn(conversation.id, "Frage B"));
    await box.emitAll(t.runId, [
      { type: "text.delta", messageKey: "a", text: `[[reply:${shortRef(m2.id)}]] Genau.` },
      { type: "turn.end", reason: "completed" },
    ]);
    msgs = await botMessages(conversation.id, bot.id, 3);
    expect(msgs[2]!.replyToId).toBe(m2.id);
    expect(texts(msgs[2]!)).toEqual(["Genau."]);

    // SILENT: nothing posted, never streamed
    ({ t } = await startTurn(conversation.id, "Psst"));
    await box.emitAll(t.runId, [
      { type: "text.delta", messageKey: "s", text: "[[sil" },
      { type: "text.delta", messageKey: "s", text: "ent]]" },
      { type: "turn.end", reason: "completed", finalText: "[[silent]]" },
    ]);
    await waitFor(() => eventsOf("bot.activity").filter((e) => e.botId === bot.id && e.activity === "idle").length >= 3, 5000, "idle");
    expect(await messagesOf(conversation.id, bot.id)).toHaveLength(3);
    expect(eventsOf("message.delta").some((d) => d.text.includes("[[sil"))).toBe(false);

    // only steps: one hidden, finished message without text
    ({ t } = await startTurn(conversation.id, "Mach still"));
    await box.emitAll(t.runId, [
      { type: "tool.start", callId: "c9", tool: "Bash", title: "Führt aus", input: {} },
      { type: "tool.end", callId: "c9", status: "done" },
      { type: "turn.end", reason: "completed" },
    ]);
    msgs = await botMessages(conversation.id, bot.id, 4);
    expect(msgs[3]!.status).toBe("done");
    expect(msgs[3]!.parts.map((p) => p.type)).toEqual(["tool"]);
    expect(visible(msgs)).toHaveLength(3);
  });

  it("replyTo: explicit refs, unknown refs, automatic quote for the first message only, order after newer messages", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Zitierer" })).body;
    const { t, b, userMsg } = await startTurn(conversation.id, "eins");
    expect((await send(b, "Antwort ohne Zitat")).isError).toBe(false);
    const quoted = await send(b, "Zitat", shortRef(userMsg.id));
    expect(quoted.isError).toBe(false);
    const unknown = await send(b, "Unbekannt", "#zzzz");
    expect(unknown.isError).toBe(false);
    expect(unknown.text).toContain("nicht gefunden");
    expect((await send(b, "[[silent]]")).isError).toBe(true);
    await box.emit(t.runId, { type: "turn.end", reason: "completed" });
    let msgs = await botMessages(conversation.id, bot.id, 3);
    expect(msgs.map((m) => m.replyToId)).toEqual([null, userMsg.id, null]);

    // the person writes while the bot works: the message lands below it and quotes the stale trigger
    const second = await startTurn(conversation.id, "zwei");
    await box.emitAll(second.t.runId, [
      { type: "tool.start", callId: "c1", tool: "Read", title: "Liest", input: {} },
      { type: "tool.end", callId: "c1", status: "done" },
    ]);
    const working = await waitFor(async () => (await messagesOf(conversation.id, bot.id)).find((m) => m.status === "streaming"), 5000, "working message");
    const between = (await a.post(`/api/conversations/${conversation.id}/messages`, { text: "dazwischen" })).body as { id: string };
    await send(second.b, "Zu zwei");
    await box.emit(second.t.runId, { type: "turn.end", reason: "completed" });
    msgs = await botMessages(conversation.id, bot.id, 4);
    const last = msgs[msgs.length - 1]!;
    expect(texts(last)).toEqual(["Zu zwei"]);
    expect(last.replyToId).toBe(second.userMsg.id);
    expect(last.id > between.id).toBe(true);
    expect(last.parts.map((p) => p.type)).toEqual(["tool", "text"]);
    expect(eventsOf("message.deleted").some((e) => e.messageId === working.id)).toBe(true);

    // groups: the first message quotes the waking message, later ones do not
    const g = (await a.post("/api/conversations", { title: "Runde", botIds: [bot.id] })).body;
    const gt = await startTurn(g.id, "@Zitierer hallo", (p) => p.sessionKey === g.id);
    await send(gt.b, "Hallo Gruppe");
    await send(gt.b, "Noch was");
    await box.emit(gt.t.runId, { type: "turn.end", reason: "completed" });
    const gmsgs = await botMessages(g.id, bot.id, 2);
    expect(gmsgs.map((m) => m.replyToId)).toEqual([gt.userMsg.id, null]);
  });

  it("send_message without a running turn posts on its own; tasks cannot use it", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Solo" })).body;
    const token = await env.core.gateway.issueToken({ userId, botId: bot.id, sessionKey: conversation.id, conversationId: conversation.id, taskId: null, mode: "native" });
    const b = (await env.core.gateway.authenticate(token))!;
    expect((await send(b, "Von mir aus")).isError).toBe(false);
    const msgs = await botMessages(conversation.id, bot.id, 1);
    expect(msgs[0]!.parts).toEqual([{ type: "text", text: "Von mir aus" }]);
    const taskToken = await env.core.gateway.issueToken({ userId, botId: bot.id, sessionKey: "tsk_x", conversationId: conversation.id, taskId: "tsk_x", mode: "native" });
    const tb = (await env.core.gateway.authenticate(taskToken))!;
    expect((await send(tb, "Nein")).isError).toBe(true);
  });

  it("a failed turn keeps an error message only when needed", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Wackel" })).body;
    let { t, b } = await startTurn(conversation.id, "Los");
    await box.emitAll(t.runId, [
      { type: "tool.start", callId: "c1", tool: "Read", title: "Liest", input: {} },
      { type: "error", message: "Kaputt", retryable: false },
      { type: "turn.end", reason: "error" },
    ]);
    let msgs = await botMessages(conversation.id, bot.id, 1);
    expect(msgs[0]!.status).toBe("error");
    expect(msgs[0]!.parts.map((p) => p.type)).toEqual(["tool", "text"]);
    expect(msgs[0]!.parts[0]).toMatchObject({ status: "error" });

    ({ t, b } = await startTurn(conversation.id, "Nochmal"));
    await send(b, "Mach ich");
    await box.emitAll(t.runId, [
      { type: "text.delta", messageKey: "x", text: "nur Notiz" },
      { type: "turn.end", reason: "interrupted" },
    ]);
    msgs = await botMessages(conversation.id, bot.id, 2);
    expect(msgs).toHaveLength(2);
    expect(msgs[1]!.parts.map((p) => `${p.type}:${p.text}`)).toEqual(["text:Mach ich", "thinking:nur Notiz"]);
  });

  it("chat_send accepts a short ref for replyToId", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Postbote" })).body;
    const userMsg = await env.core.chat.createMessage({ conversationId: conversation.id, userId, author: { kind: "user", id: userId }, parts: [{ type: "text", text: "Frage" }] });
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
    const { t, b } = await startTurn(conversation.id, "Mach einen Helfer");
    await send(b, "Mach ich!");
    await box.emit(t.runId, { type: "tool.start", callId: "c1", tool: "mcp__bibu__bots_create", title: "Bot anlegen", input: {} });
    const res = await env.core.gateway.callTool(b, "bots_create", { name: "Helferlein" });
    expect(res.isError).toBe(false);
    await box.emit(t.runId, { type: "tool.end", callId: "c1", status: "done", output: "ok" });
    await send(b, "Helferlein ist da.");
    await box.emit(t.runId, { type: "turn.end", reason: "completed" });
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
    expect((await a.get("/api/bots")).body.some((x: { name: string }) => x.name === "Helferlein")).toBe(false);

    // no running turn for that session → standalone notice message
    const res2 = await env.core.gateway.callTool(b, "bots_create", { name: "Zweiter" });
    expect(res2.isError).toBe(false);
    await sleep(50);
    const all = await botMessages(conversation.id, bot.id, 3);
    expect(all[2]!.parts.map((p) => p.type)).toEqual(["notice"]);
  });

  it("group loop protection counts a multi-message turn as one message", async () => {
    const x = (await a.post("/api/bots", { name: "Xana" })).body.bot;
    const y = (await a.post("/api/bots", { name: "Yuri" })).body.bot;
    const g = (await a.post("/api/conversations", { title: "Zwei", botIds: [x.id, y.id] })).body;
    await env.core.settings.updateInstance({ limits: { ...(await env.core.settings.instance()).limits, groupMaxConsecutiveBotMessages: 2 } });
    const { t, b } = await startTurn(g.id, "@Xana los", (p) => p.botId === x.id);
    const m = box.callsOf("turn.start").length;
    // three messages, one turn: Yuri must still be woken (1 consecutive bot turn < 2)
    await send(b, "Eins");
    await send(b, "Zwei");
    await send(b, "@Yuri übernimm");
    await box.emit(t.runId, { type: "turn.end", reason: "completed" });
    const ty = await nextTurn(m, (p) => p.botId === y.id);
    expect(ty.prompt.text).toContain("übernimm");
    await box.emit(ty.runId, { type: "turn.end", reason: "completed" });
  });
});
