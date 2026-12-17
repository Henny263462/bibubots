import { SILENT, botDir, type ServerEvent, type TurnStartParams } from "@bibubots/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, FakeBox, makeEnv, signUp, sleep, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let userId: string;
let box: FakeBox;

beforeAll(async () => {
  env = await makeEnv();
  const s = await signUp(env.app, "papa@example.de", "Papa");
  a = api(env.app, s.token!);
  userId = s.body.user.id;
  box = await new FakeBox(env.core, userId).connect();
});
afterAll(async () => env.close());

const eventsOf = <T extends ServerEvent["type"]>(type: T) =>
  env.events.filter((e) => e.event.type === type && e.userId === userId).map((e) => e.event as Extract<ServerEvent, { type: T }>);

async function nextTurn(after: number): Promise<TurnStartParams> {
  const call = await waitFor(() => box.callsOf("turn.start")[after], 5000, "turn.start");
  return call.params as TurnStartParams;
}

describe("orchestrator", () => {
  it("turns a scripted BotEvent sequence into a streamed, stored bot message", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Postfach", templateId: "postfach" })).body;
    const before = box.callsOf("turn.start").length;
    const sent = await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Was gibt es Neues?" });
    expect(sent.status).toBe(200);
    const turn = await nextTurn(before);
    expect(turn.botId).toBe(bot.id);
    expect(turn.sessionKey).toBe(conversation.id);
    expect(turn.cwd).toBe(botDir(bot.id));
    expect(turn.prompt.text).toContain("Was gibt es Neues?");
    expect(turn.systemPrompt).toContain("Schreib wie ein Kollege im Messenger");
    expect(turn.systemPrompt).toContain("task_start");
    expect(turn.systemPrompt).toContain(SILENT);
    expect(turn.systemPrompt).toContain("Europe/Berlin");
    expect(turn.mcp.mode).toBe("native");
    expect(turn.mcp.token).toMatch(/^mcp_/);
    expect(turn.resumeSessionId).toBeUndefined();
    expect(turn.contextPack).toBeUndefined();
    expect(turn.display).toBeTypeOf("number");

    await box.emitAll(turn.runId, [
      { type: "session", nativeSessionId: "native-1" },
      { type: "thinking.delta", messageKey: "t1", text: "Überlege…" },
      { type: "text.delta", messageKey: "m1", text: "Hallo" },
      { type: "tool.start", callId: "c1", tool: "Read", title: "Liest Datei", input: { path: "a.md" } },
      { type: "tool.end", callId: "c1", status: "done", output: "inhalt" },
      { type: "text.delta", messageKey: "m1", text: " Papa!" },
      { type: "usage", inputTokens: 10, outputTokens: 5 },
      { type: "turn.end", reason: "completed", finalText: "Hallo Papa!" },
    ]);

    // no send_message: the final text is posted as the answer; steps and thinking go to its worklog
    const msgs = await waitFor(async () => {
      const r = await a.get(`/api/conversations/${conversation.id}/messages`);
      const bots = r.body.messages.filter((m: { author: { kind: string } }) => m.author.kind === "bot");
      return bots.length === 1 && bots.every((m: { status: string }) => m.status === "done") ? bots : null;
    });
    const [botMsg] = msgs;
    expect(botMsg.replyToId).toBeNull();
    expect(botMsg.parts).toEqual([
      { type: "thinking", text: "Überlege…" },
      { type: "tool", callId: "c1", tool: "Read", title: "Liest Datei", input: { path: "a.md" }, output: "inhalt", status: "done", startedAt: expect.any(String), endedAt: expect.any(String) },
      { type: "text", text: "Hallo Papa!" },
    ]);
    expect(eventsOf("message.created").filter((e) => e.message.conversationId === conversation.id && e.message.author.kind === "bot")).toHaveLength(1);

    const created = eventsOf("message.created").find((e) => e.message.id === botMsg.id);
    expect(created?.message.status).toBe("streaming");
    // free text streams as a worklog note (thinking), never as chat text
    const deltas = eventsOf("message.delta").filter((e) => e.messageId === botMsg.id);
    expect(deltas.filter((d) => d.partType === "thinking").map((d) => d.text).join("")).toContain("Papa!");
    expect(deltas.some((d) => d.partType === "text")).toBe(false);
    expect(eventsOf("message.updated").some((e) => e.message.id === botMsg.id && e.message.parts.some((p) => p.type === "tool"))).toBe(true);
    // run end (status idle) is published right after the final message update
    await waitFor(() => eventsOf("bot.activity").some((e) => e.botId === bot.id && e.activity === "idle"), 5000, "idle");
    expect(eventsOf("bot.activity").map((e) => e.activity)).toEqual(expect.arrayContaining(["thinking", "working", "idle"]));
    const conv = eventsOf("conversation.updated").filter((e) => e.conversation.id === conversation.id).pop();
    expect(conv?.conversation.lastMessagePreview).toBe("Hallo Papa!");
    // one push for the answer (the test user has no focused client)
    expect(env.core.push.sent.filter((p) => p.payload.category === "message" && p.payload.data.conversationId === conversation.id).map((p) => p.payload.body)).toEqual(["Hallo Papa!"]);
    const botNow = (await a.get(`/api/bots/${bot.id}`)).body;
    expect(botNow.status).toBe("idle");

    // second turn resumes the native session
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Danke" });
    const turn2 = await nextTurn(n);
    expect(turn2.resumeSessionId).toBe("native-1");
    expect(turn2.prompt.text).toContain("Danke");
    expect(turn2.prompt.text).not.toContain("Was gibt es Neues?");

    // a silent answer posts nothing and never streams [[silent]]
    const idles = eventsOf("bot.activity").filter((e) => e.botId === bot.id && e.activity === "idle").length;
    await box.emitAll(turn2.runId, [
      { type: "thinking.delta", messageKey: "t", text: "Nichts zu sagen" },
      { type: "text.delta", messageKey: "m", text: "[[sil" },
      { type: "text.delta", messageKey: "m", text: "ent]]" },
      { type: "turn.end", reason: "completed" },
    ]);
    await waitFor(() => eventsOf("bot.activity").filter((e) => e.botId === bot.id && e.activity === "idle").length > idles, 5000, "idle");
    expect(eventsOf("message.delta").some((d) => d.text.includes("[[s"))).toBe(false);
    const after = await a.get(`/api/conversations/${conversation.id}/messages`);
    const botAfter = after.body.messages.filter((m: { author: { kind: string } }) => m.author.kind === "bot");
    // the thinking stays as a hidden, text-less message
    expect(botAfter).toHaveLength(2);
    expect(botAfter[1].parts).toEqual([{ type: "thinking", text: "Nichts zu sagen" }]);
  });

  it("queues messages during a turn (FIFO, combined) and applies the stop button", async () => {
    const { conversation } = (await a.post("/api/bots", { name: "Queue" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "eins" });
    const t1 = await nextTurn(n);
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "zwei" });
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "drei" });
    await sleep(100);
    expect(box.callsOf("turn.start").length).toBe(n + 1);
    await box.emitAll(t1.runId, [
      { type: "text.delta", messageKey: "x", text: "Antwort eins" },
      { type: "turn.end", reason: "completed" },
    ]);
    const t2 = await nextTurn(n + 1);
    expect(t2.prompt.text).toContain("zwei");
    expect(t2.prompt.text).toContain("drei");
    expect(t2.prompt.text.indexOf("zwei")).toBeLessThan(t2.prompt.text.indexOf("drei"));
    expect(t2.prompt.text).not.toContain("eins");

    const stop = await a.post(`/api/conversations/${conversation.id}/stop`);
    expect(stop.status).toBe(200);
    expect(box.lastCall("turn.interrupt")?.params).toEqual({ runId: t2.runId });
    await box.emit(t2.runId, { type: "turn.end", reason: "interrupted" });
  });

  it("group: only mentioned bots wake; bot replies wake others with loop protection", async () => {
    const x = (await a.post("/api/bots", { name: "Xaver" })).body.bot;
    const y = (await a.post("/api/bots", { name: "Yvonne" })).body.bot;
    const g = (await a.post("/api/conversations", { title: "Team", botIds: [x.id, y.id] })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${g.id}/messages`, { text: "Hallo ohne Erwähnung" });
    await sleep(150);
    expect(box.callsOf("turn.start").length).toBe(n);
    await a.post(`/api/conversations/${g.id}/messages`, { text: "@Xaver frag mal @Yvonne", mentions: [] });
    const tx = await waitFor(() => box.callsOf("turn.start").slice(n).find((c) => c.params.botId === x.id && c.params.sessionKey === g.id));
    const ty = await waitFor(() => box.callsOf("turn.start").slice(n).find((c) => c.params.botId === y.id && c.params.sessionKey === g.id));
    expect(tx.params.prompt.text).toContain("Hallo ohne Erwähnung");
    expect(tx.params.prompt.text).toContain("Neue Nachrichten in der Gruppe");
    await box.emitAll(ty.params.runId, [{ type: "text.delta", messageKey: "a", text: SILENT }, { type: "turn.end", reason: "completed" }]);
    const m = box.callsOf("turn.start").length;
    await box.emitAll(tx.params.runId, [{ type: "text.delta", messageKey: "a", text: "@Yvonne kannst du übernehmen?" }, { type: "turn.end", reason: "completed" }]);
    const ty2 = await waitFor(() => box.callsOf("turn.start").slice(m).find((c) => c.params.botId === y.id));
    expect(ty2.params.prompt.text).toContain("kannst du übernehmen");

    // tight limit: the next bot message wakes nobody
    await env.core.settings.updateInstance({ limits: { ...(await env.core.settings.instance()).limits, groupMaxConsecutiveBotMessages: 2 } });
    const k = box.callsOf("turn.start").length;
    await box.emitAll(ty2.params.runId, [{ type: "text.delta", messageKey: "a", text: "@Xaver mach du" }, { type: "turn.end", reason: "completed" }]);
    await sleep(200);
    expect(box.callsOf("turn.start").slice(k).filter((c) => c.params.botId === x.id)).toHaveLength(0);
  });

  it("harness approval: ask → card + push → human allows → box gets approval.answer", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Frager" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Schick die Mail" });
    const t = await nextTurn(n);
    await box.emit(t.runId, { type: "approval.request", requestId: "r1", tool: "Bash", input: { command: "sendmail" }, summary: "Mail an Chef senden", risk: "external" });
    const pending = await waitFor(async () => (await a.get("/api/approvals")).body[0]);
    expect(pending).toMatchObject({ tool: "harness:Bash", status: "pending", risk: "external", source: "harness", botId: bot.id });
    await waitFor(() => env.core.push.sent.some((p) => p.payload.category === "approval" && p.payload.data.approvalId === pending.id), 5000, "push");
    await waitFor(async () => {
      const msgs = (await a.get(`/api/conversations/${conversation.id}/messages`)).body.messages;
      return msgs.some((m: { parts: { type: string; approvalId?: string }[] }) => m.parts.some((p) => p.type === "approval" && p.approvalId === pending.id));
    }, 5000, "approval card");
    expect((await a.get(`/api/bots/${bot.id}`)).body.status).toBe("waiting");

    const ans = await a.post(`/api/approvals/${pending.id}/answer`, { answer: "allow_always" });
    expect(ans.body.status).toBe("allowed");
    await waitFor(() => box.callsOf("approval.answer").find((c) => c.params.requestId === "r1"));
    expect(box.lastCall("approval.answer")?.params).toMatchObject({ runId: t.runId, requestId: "r1", decision: "allow" });

    // allow_always created a rule → next request is answered without asking
    await box.emit(t.runId, { type: "approval.request", requestId: "r2", tool: "Bash", input: { command: "ls" }, summary: "ls", risk: "external" });
    await waitFor(() => box.callsOf("approval.answer").find((c) => c.params.requestId === "r2"));
    expect((await a.get("/api/approvals")).body).toHaveLength(0);
    await box.emit(t.runId, { type: "turn.end", reason: "completed", finalText: "Erledigt." });
  });

  it("tasks: task_start via gateway runs its own session, result comes back to the main chat", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Macher" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "Sortier meine Mails" });
    const t = await nextTurn(n);
    const binding = (await env.core.gateway.authenticate(t.mcp.token))!;
    expect(binding).toMatchObject({ botId: bot.id, sessionKey: conversation.id, taskId: null });

    const res = await env.core.gateway.callTool(binding, "task_start", { title: "Mails sortieren", prompt: "Sortiere alle Mails nach Wichtigkeit." });
    expect(res.isError).toBe(false);
    const taskTurn = await waitFor(() => box.callsOf("turn.start").find((c) => c.params.sessionKey.startsWith("tsk_")));
    const tp = taskTurn.params as TurnStartParams;
    expect(tp.cwd).toBe(`${botDir(bot.id)}/tasks/${tp.sessionKey}`);
    expect(tp.systemPrompt).toContain("Auftrag im Hintergrund");
    const taskBinding = (await env.core.gateway.authenticate(tp.mcp.token))!;
    expect(taskBinding.taskId).toBe(tp.sessionKey);
    // depth 1: a task cannot start tasks
    expect((await env.core.gateway.callTool(taskBinding, "task_start", { title: "x", prompt: "y" })).isError).toBe(true);

    const tasks = await a.get("/api/tasks");
    expect(tasks.body[0]).toMatchObject({ id: tp.sessionKey, status: "running", title: "Mails sortieren" });
    const card = (await a.get(`/api/conversations/${conversation.id}/messages`)).body.messages.find((m: { parts: { type: string }[] }) =>
      m.parts.some((p) => p.type === "task"),
    );
    expect(card).toBeTruthy();

    await box.emitAll(t.runId, [{ type: "text.delta", messageKey: "a", text: "Ich starte einen Auftrag." }, { type: "turn.end", reason: "completed" }]);
    const m = box.callsOf("turn.start").length;
    await box.emitAll(tp.runId, [
      { type: "text.delta", messageKey: "a", text: "12 Mails sortiert." },
      { type: "turn.end", reason: "completed", finalText: "12 Mails sortiert." },
    ]);
    const done = await waitFor(async () => {
      const r = await a.get(`/api/tasks/${tp.sessionKey}`);
      return r.body.task.status === "done" ? r.body : null;
    });
    expect(done.task.result).toBe("12 Mails sortiert.");
    expect(done.messages[0].taskId).toBe(tp.sessionKey);
    const report = await waitFor(() => box.callsOf("turn.start").slice(m).find((c) => c.params.sessionKey === conversation.id));
    expect(report.params.prompt.text).toContain("[System] Auftrag „Mails sortieren“");
    expect(report.params.prompt.text).toContain("12 Mails sortiert.");
    await box.emit(report.params.runId, { type: "turn.end", reason: "completed" });
  });
  it("bots_create via MCP caps the new bot's tool groups to the creator's", async () => {
    const creator = (await a.post("/api/bots", { name: "Chefin", toolGroups: ["bots", "web"] })).body.bot;
    expect(creator.toolGroups).toEqual(expect.arrayContaining(["bots", "web", "chat", "tasks", "memory"]));
    expect(creator.toolGroups).not.toContain("browser");
    const token = await env.core.gateway.issueToken({ userId, botId: creator.id, sessionKey: "test", conversationId: null, taskId: null, mode: "native" });
    const binding = (await env.core.gateway.authenticate(token))!;
    const res = await env.core.gateway.callTool(binding, "bots_create", { name: "Helfer", toolGroups: ["browser", "web", "screen", "notify"] });
    expect(res.isError).toBe(false);
    const created = (await a.get("/api/bots")).body.find((b: { name: string }) => b.name === "Helfer");
    expect(created.toolGroups).toContain("web");
    expect(created.toolGroups).not.toContain("browser");
    expect(created.toolGroups).not.toContain("screen");
    expect(created.toolGroups).not.toContain("notify");
    expect(created.createdByBotId).toBe(creator.id);
  });
});
