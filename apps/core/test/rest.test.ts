import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, makeEnv, signUp, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let b: ReturnType<typeof api>;

beforeAll(async () => {
  env = await makeEnv();
  const first = await signUp(env.app, "a@example.de", "Anna");
  a = api(env.app, first.token!);
  await a.post("/api/admin/users", { email: "b@example.de", name: "Ben", password: "benpasswort1" });
  const { signIn } = await import("./helpers.js");
  b = api(env.app, await signIn(env.app, "b@example.de", "benpasswort1"));
});
afterAll(async () => env.close());

describe("REST happy paths", () => {
  it("bots from templates with direct chat, update, per-user scoping", async () => {
    const tpls = await a.get("/api/bot-templates");
    expect(tpls.body.map((t: { id: string }) => t.id)).toEqual(["postfach", "recherche", "termine", "chef", "allrounder"]);

    const created = await a.post("/api/bots", { name: "Postbote", templateId: "postfach" });
    expect(created.status).toBe(200);
    const bot = created.body.bot;
    expect(bot.id).toMatch(/^bot_/);
    expect(bot.role).toBe("Mail-Assistent");
    expect(bot.toolGroups).toEqual(expect.arrayContaining(["chat", "tasks", "memory", "web"]));
    expect(bot.appearance.accessory).toBe("headset");
    expect(created.body.conversation).toMatchObject({ kind: "direct", botId: bot.id, title: "Postbote" });

    const patched = await a.patch(`/api/bots/${bot.id}`, { description: "Nur Beschreibung" });
    expect(patched.body.description).toBe("Nur Beschreibung");
    // PATCH must not reset fields with zod defaults
    expect(patched.body.instructions).toContain("Postfach");
    expect(patched.body.role).toBe("Mail-Assistent");

    const renamed = await a.patch(`/api/bots/${bot.id}`, { name: "Post" });
    expect(renamed.body.name).toBe("Post");
    const convs = await a.get("/api/conversations");
    expect(convs.body.find((c: { botId: string }) => c.botId === bot.id).title).toBe("Post");

    expect((await b.get(`/api/bots/${bot.id}`)).status).toBe(404);
    expect((await b.get("/api/bots")).body).toEqual([]);
    expect((await b.get("/api/conversations")).body).toEqual([]);
    expect((await b.get(`/api/conversations/${created.body.conversation.id}/messages`)).status).toBe(404);
  });

  it("groups, messages, reactions, read state", async () => {
    const x = (await a.post("/api/bots", { name: "Xaver" })).body.bot;
    const y = (await a.post("/api/bots", { name: "Yvonne", templateId: "recherche" })).body.bot;
    const group = await a.post("/api/conversations", { title: "Familie", botIds: [x.id, y.id] });
    expect(group.status).toBe(200);
    expect(group.body.kind).toBe("group");
    expect(group.body.members).toHaveLength(3);
    expect(group.body.settings.wakeMode).toBe("mention");

    const foreign = (await b.post("/api/bots", { name: "Fremd" })).body.bot;
    expect((await a.post("/api/conversations", { title: "Mix", botIds: [x.id, foreign.id] })).status).toBe(400);

    const sent = await a.post(`/api/conversations/${group.body.id}/messages`, { text: "Hallo zusammen" });
    expect(sent.status).toBe(200);
    expect(sent.body.parts).toEqual([{ type: "text", text: "Hallo zusammen" }]);
    expect(sent.body.author.kind).toBe("user");

    expect((await a.post(`/api/conversations/${group.body.id}/messages`, { text: "  " })).status).toBe(400);

    const rx = await a.post(`/api/messages/${sent.body.id}/reactions`, { emoji: "👍" });
    expect(rx.body).toEqual([{ emoji: "👍", actor: { kind: "user", id: expect.stringMatching(/^usr_/) } }]);
    expect((await a.post(`/api/messages/${sent.body.id}/reactions`, { emoji: "👍" })).body).toEqual([]);

    const list = await a.get(`/api/conversations/${group.body.id}/messages?limit=10`);
    expect(list.body.hasMore).toBe(false);
    expect(list.body.messages.map((m: { id: string }) => m.id)).toContain(sent.body.id);

    const upd = await a.patch(`/api/conversations/${group.body.id}`, { settings: { wakeMode: "all" }, title: "Fam" });
    expect(upd.body).toMatchObject({ title: "Fam", settings: { wakeMode: "all", muted: false } });

    expect((await a.del(`/api/conversations/${group.body.id}`)).status).toBe(200);
    expect((await a.get("/api/conversations")).body.some((c: { id: string }) => c.id === group.body.id)).toBe(false);
  });

  it("memories, skills, routines, policy rules", async () => {
    const bot = (await a.post("/api/bots", { name: "Merker" })).body.bot;
    const mem = await a.post("/api/memories", { botId: bot.id, content: "Papa trinkt Kaffee schwarz", tags: ["kaffee"] });
    expect(mem.body.id).toMatch(/^mem_/);
    expect((await a.get("/api/memories?q=kaffee")).body).toHaveLength(1);
    expect((await b.get("/api/memories")).body).toHaveLength(0);
    expect((await a.patch(`/api/memories/${mem.body.id}`, { content: "Kaffee mit Milch" })).body.content).toBe("Kaffee mit Milch");

    const skill = await a.post("/api/skills", { botId: null, name: "mail-triage", description: "Mails sortieren", body: "# Schritte" });
    expect(skill.status).toBe(200);
    expect((await a.post("/api/skills", { botId: null, name: "mail-triage", description: "x", body: "y" })).status).toBe(409);

    expect((await a.post("/api/routines", { botId: bot.id, name: "Kaputt", cron: "nope", prompt: "x", enabled: true })).status).toBe(400);
    const r = await a.post("/api/routines", { botId: bot.id, name: "Morgens", cron: "30 7 * * *", prompt: "Tageszusammenfassung", enabled: true });
    expect(r.status).toBe(200);
    expect(r.body.nextRunAt).toBeTruthy();
    const paused = await a.patch(`/api/routines/${r.body.id}`, { enabled: false });
    expect(paused.body).toMatchObject({ enabled: false, nextRunAt: null, cron: "30 7 * * *" });

    const rule = await a.post("/api/policy-rules", { botId: bot.id, toolPattern: "harness:Bash", decision: "deny" });
    expect(rule.body).toMatchObject({ toolPattern: "harness:Bash", decision: "deny", createdFrom: "user" });
    expect((await b.get("/api/policy-rules")).body).toHaveLength(0);
    expect((await b.del(`/api/policy-rules/${rule.body.id}`)).status).toBe(404);
    expect((await a.del(`/api/policy-rules/${rule.body.id}`)).status).toBe(200);
  });

  it("admin settings PATCH merges and never returns the firecrawl key", async () => {
    const s1 = await a.patch("/api/admin/settings", { firecrawl: { mode: "cloud", apiKey: "fc-secret" } });
    expect(s1.body.firecrawl).toEqual({ mode: "cloud", url: "", apiKey: "set" });
    const s2 = await a.patch("/api/admin/settings", { limits: { maxTasksPerUser: 5 } });
    expect(s2.body.limits.maxTasksPerUser).toBe(5);
    expect(s2.body.limits.maxBotsPerUser).toBe(20);
    expect(s2.body.firecrawl.mode).toBe("cloud");
    expect((await env.core.settings.instance()).firecrawl.apiKey).toBe("fc-secret");
    expect((await b.get("/api/admin/settings")).status).toBe(403);
    const status = await a.get("/api/admin/status");
    expect(status.body.boxes.length).toBeGreaterThan(0);
    expect(status.body.boxes[0].devToken).toMatch(/^bbx_/);
  });

  it("user settings and kill switch", async () => {
    const s = await a.patch("/api/me/settings", { theme: "dark" });
    expect(s.body).toMatchObject({ theme: "dark", killSwitch: false, notifications: { approvals: true } });
    const k = await a.post("/api/me/kill-switch", { on: true });
    expect(k.body.killSwitch).toBe(true);
    expect((await a.post("/api/me/kill-switch", { on: false })).body.killSwitch).toBe(false);
    expect((await a.get("/api/push/vapid-key")).body.publicKey).toBeTruthy();
  });

  it("attachments upload and owner-only download", async () => {
    const { signIn } = await import("./helpers.js");
    const token = await signIn(env.app, "a@example.de");
    const form = new FormData();
    form.append("file", new Blob(["hallo welt"], { type: "text/plain" }), "notiz.txt");
    const up = await env.app.request("/api/attachments", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    const info = (await up.json()) as { id: string; name: string; size: number };
    expect(info).toMatchObject({ name: "notiz.txt", size: 10 });
    const dl = await env.app.request(`/api/attachments/${info.id}`, { headers: { authorization: `Bearer ${token}` } });
    expect(await dl.text()).toBe("hallo welt");
    const other = await b.get(`/api/attachments/${info.id}`);
    expect(other.status).toBe(404);
  });
});
