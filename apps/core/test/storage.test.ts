import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { usage } from "../src/db/schema.js";
import { newId } from "../src/ids.js";
import { formatBytes, quotaRatio } from "../src/services/storage.js";
import { dayRange, safeTimeZone } from "../src/services/usage.js";
import { api, FakeBox, makeEnv, signIn, signUp, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let token: string;
let userId: string;
let box: FakeBox;

const MB = 1024 * 1024;

beforeAll(async () => {
  env = await makeEnv();
  const s = await signUp(env.app, "s@example.de", "Sven");
  token = s.token!;
  userId = s.body.user.id;
  a = api(env.app, token);
  box = await new FakeBox(env.core, userId).connect();
});
afterAll(async () => env.close());

describe("pure helpers", () => {
  it("quota ratio and sizes", () => {
    expect(quotaRatio(9 * MB, 10 * MB)).toBeCloseTo(0.9);
    expect(quotaRatio(9 * MB, null)).toBeNull();
    expect(formatBytes(1536 * MB)).toBe("1,5 GB");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("day ranges in a time zone", () => {
    const days = dayRange(7, "Europe/Berlin", new Date("2026-12-17T23:30:00Z"));
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toBe("2026-12-18");
    expect(days[0]).toBe("2026-12-12");
    expect(safeTimeZone("Mars/Olympus")).toBe("Europe/Berlin");
  });
});

describe("harness installs", () => {
  it("refuses disabled and built-in harnesses", async () => {
    expect((await a.post("/api/harness/gemini/install")).status).toBe(404);
    expect((await a.post("/api/harness/claude/install")).status).toBe(400);
  });

  it("starts an install in the box and relays progress", async () => {
    const s = await env.core.settings.instance();
    await env.core.settings.updateInstance({ harnesses: s.harnesses.map((h) => (h.id === "gemini" ? { ...h, enabled: true } : h)) });
    box.handlers["harness.install"] = () => ({ started: true });
    const res = await a.post("/api/harness/gemini/install");
    expect(res.status).toBe(200);
    const installId = res.body.installId as string;
    expect(box.lastCall("harness.install")?.params.harness.id).toBe("gemini");

    // A second install while the first runs is refused.
    expect((await a.post("/api/harness/gemini/install")).status).toBe(409);

    const progress = { type: "install.progress", installId, harness: "gemini" };
    await box.conn.receive(JSON.stringify({ kind: "evt", event: { ...progress, state: "installing", line: "npm http fetch GET 200 x" } }));
    await box.conn.receive(JSON.stringify({ kind: "evt", event: { ...progress, state: "installed", version: "0.74.0" } }));
    const ev = await waitFor(() => env.events.find((e) => e.event.type === "harness.install" && e.event.state === "installed"));
    expect(ev.userId).toBe(userId);
    expect(env.events.some((e) => e.event.type === "harness.install" && e.event.line === "npm http fetch GET 200 x")).toBe(true);
    expect(env.events.some((e) => e.event.type === "toast" && e.event.text.includes("0.74.0"))).toBe(true);
    // Status is refreshed afterwards.
    await waitFor(() => box.callsOf("harness.status").length > 0);

    box.handlers["harness.uninstall"] = () => ({ started: true });
    expect((await a.del("/api/harness/gemini/install")).status).toBe(200);
  });
});

describe("storage", () => {
  const usageFixture = {
    disk: { total: 100 * 1024 * MB, free: 60 * 1024 * MB, used: 40 * 1024 * MB },
    homeBytes: 300 * MB,
    categories: [{ id: "bots", bytes: 100 * MB }],
    bots: [{ botId: "bot_x", bytes: 100 * MB }],
    taskDirs: [{ botId: "bot_x", taskId: "tsk_gone", bytes: 40 * MB }],
    cleanable: { caches: 20 * MB, npm: 5 * MB, browser: 0, temp: 0 },
    top: [],
    partial: false,
    measuredAt: new Date().toISOString(),
  };

  it("reports box and core usage", async () => {
    box.handlers["storage.usage"] = () => usageFixture;
    const form = new FormData();
    form.append("file", new Blob(["x".repeat(2048)], { type: "text/plain" }), "gross.txt");
    await env.app.request("/api/attachments", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    const res = await a.get("/api/storage");
    expect(res.status).toBe(200);
    expect(res.body.box.homeBytes).toBe(300 * MB);
    expect(res.body.core.attachmentsCount).toBe(1);
    expect(res.body.core.attachmentsBytes).toBe(2048);
    expect(res.body.largeAttachments[0].name).toBe("gross.txt");
    // Unknown task ids count as old leftovers.
    expect(res.body.cleanable).toMatchObject({ caches: 20 * MB, tasks: 40 * MB });
    expect(res.body.quotaBytes).toBeNull();
  });

  it("cleans with core-selected task folders", async () => {
    box.handlers["storage.clean"] = () => ({ freedBytes: 60 * MB, byCategory: { caches: 20 * MB, tasks: 40 * MB } });
    const res = await a.post("/api/storage/clean", { categories: ["caches", "tasks"] });
    expect(res.body.freedBytes).toBe(60 * MB);
    expect(box.lastCall("storage.clean")?.params).toEqual({ categories: ["caches", "tasks"], taskDirs: ["/home/bibu/bots/bot_x/tasks/tsk_gone"] });
    expect((await a.post("/api/storage/clean", { categories: ["home"] })).status).toBe(400);
  });

  it("deletes own attachments only", async () => {
    const id = (await a.get("/api/storage")).body.largeAttachments[0].id as string;
    expect((await a.del(`/api/attachments/${id}`)).status).toBe(200);
    expect((await env.app.request(`/api/attachments/${id}`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(404);
    expect((await a.del(`/api/attachments/${id}`)).status).toBe(404);
  });

  it("warns at 90 % of the soft quota", async () => {
    const s = await env.core.settings.instance();
    await env.core.settings.updateInstance({ limits: { ...s.limits, boxDiskQuotaGb: 1 } });
    box.handlers["storage.usage"] = () => ({ ...usageFixture, homeBytes: 950 * MB });
    await env.core.storage.checkQuota(userId);
    expect(env.events.some((e) => e.event.type === "toast" && e.event.level === "warning" && e.event.text.includes("93 %"))).toBe(true);
    const admin = await a.get("/api/admin/storage");
    expect(admin.status).toBe(200);
    expect(admin.body.quotaBytes).toBe(1024 * MB);
    expect(admin.body.users[0]).toMatchObject({ userId, userName: "Sven" });
  });
});

describe("usage", () => {
  it("aggregates tokens and the newest limits", async () => {
    const bot = (await a.post("/api/bots", { name: "Zähler" })).body.bot as { id: string };
    const now = Date.now();
    const row = (minutesAgo: number, v: Partial<typeof usage.$inferInsert>) => ({
      id: newId("use"),
      userId,
      botId: bot.id,
      runId: "run_1",
      harness: "claude",
      model: "opus",
      createdAt: new Date(now - minutesAgo * 60_000),
      ...v,
    });
    await env.core.db.insert(usage).values([
      row(5, { inputTokens: 1000, outputTokens: 200, costUsd: 0.5 }),
      row(3 * 24 * 60, { inputTokens: 500, outputTokens: 100, costUsd: 0.25, model: "sonnet" }),
      row(40 * 24 * 60, { inputTokens: 99999, outputTokens: 1 }),
      row(60, { limits: [{ label: "5h", usedPercent: 40 }] }),
      row(2, { limits: [{ label: "5h", usedPercent: 72, resetsAt: "2026-12-17T14:30:00.000Z" }, { label: "Kontext", usedPercent: 10 }] }),
      row(10, { limits: [{ label: "Woche", usedPercent: 15 }] }),
    ]);
    const res = await a.get("/api/usage?range=7d&tz=Europe/Berlin");
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(7);
    expect(res.body.totals).toMatchObject({ inputTokens: 1500, outputTokens: 300, costUsd: 0.75, turns: 2 });
    expect(res.body.limits).toEqual([
      { harness: "claude", label: "5h", usedPercent: 72, resetsAt: "2026-12-17T14:30:00.000Z", at: expect.any(String) },
      { harness: "claude", label: "Woche", usedPercent: 15, at: expect.any(String) },
    ]);
    expect(res.body.byBot).toEqual([{ botId: bot.id, name: "Zähler", inputTokens: 1500, outputTokens: 300, costUsd: 0.75 }]);
    expect(res.body.byModel.map((m: { model: string }) => m.model)).toEqual(["opus", "sonnet"]);
    expect((await a.get("/api/usage?range=30d")).body.totals.inputTokens).toBe(1500);
  });

  it("only admins may read other people's usage", async () => {
    await a.post("/api/admin/users", { email: "o@example.de", name: "Olga", password: "olgapasswort1" });
    const b = api(env.app, await signIn(env.app, "o@example.de", "olgapasswort1"));
    expect((await b.get(`/api/usage?userId=${userId}`)).status).toBe(403);
  });
});
