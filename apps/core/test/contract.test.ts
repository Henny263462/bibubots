import { DEFAULT_HARNESSES } from "@bibubots/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceSettings, jobs } from "../src/db/schema.js";
import { normalizeHarnesses } from "../src/services/settings.js";
import { api, FakeBox, makeEnv, signUp, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let token: string;
let userId: string;

beforeAll(async () => {
  env = await makeEnv();
  const health = await env.app.request("/api/health");
  expect(await health.json()).toMatchObject({ ok: true, needsSetup: true });
  const s = await signUp(env.app, "c@example.de", "Clara");
  token = s.token!;
  userId = s.body.user.id;
  a = api(env.app, token);
});
afterAll(async () => env.close());

describe("contract follow-ups", () => {
  it("health reports needsSetup=false once a user exists", async () => {
    const res = await env.app.request("/api/health");
    expect(await res.json()).toMatchObject({ ok: true, needsSetup: false });
  });

  it("bot PATCH: effort null clears, archived sets/clears archivedAt; DELETE hides", async () => {
    const { bot } = (await a.post("/api/bots", { name: "Archivar", effort: "high" })).body;
    expect(bot.effort).toBe("high");
    const cleared = await a.patch(`/api/bots/${bot.id}`, { effort: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.effort).toBeUndefined();

    const archived = await a.patch(`/api/bots/${bot.id}`, { archived: true });
    expect(archived.body.archivedAt).toEqual(expect.any(String));
    expect(archived.body.status).toBe("sleeping");
    const listed = (await a.get("/api/bots")).body.find((b: { id: string }) => b.id === bot.id);
    expect(listed.archivedAt).not.toBeNull();
    const restored = await a.patch(`/api/bots/${bot.id}`, { archived: false });
    expect(restored.body.archivedAt).toBeNull();
    expect(restored.body.status).toBe("idle");

    expect((await a.del(`/api/bots/${bot.id}`)).status).toBe(200);
    expect((await a.get(`/api/bots/${bot.id}`)).status).toBe(404);
    expect((await a.get("/api/bots")).body.some((b: { id: string }) => b.id === bot.id)).toBe(false);
  });

  it("conversation archived flag via PATCH, still listed", async () => {
    const { conversation } = (await a.post("/api/bots", { name: "Gesprächig" })).body;
    expect(conversation.archived).toBe(false);
    const res = await a.patch(`/api/conversations/${conversation.id}`, { archived: true });
    expect(res.body.archived).toBe(true);
    const listed = (await a.get("/api/conversations")).body.find((c: { id: string }) => c.id === conversation.id);
    expect(listed.archived).toBe(true);
    const boot = await a.get("/api/bootstrap");
    expect(boot.body.conversations.some((c: { id: string; archived: boolean }) => c.id === conversation.id && c.archived)).toBe(true);
    expect((await a.patch(`/api/conversations/${conversation.id}`, { archived: false })).body.archived).toBe(false);
  });

  it("GET /api/approvals/:id is owner-only", async () => {
    const box = await new FakeBox(env.core, userId).connect();
    const { bot, conversation } = (await a.post("/api/bots", { name: "Fragend" })).body;
    const n = box.callsOf("turn.start").length;
    await a.post(`/api/conversations/${conversation.id}/messages`, { text: "los" });
    const turn = await waitFor(() => box.callsOf("turn.start")[n]);
    await box.emit(turn.params.runId, { type: "approval.request", requestId: "q1", tool: "Bash", input: { command: "rm x" }, summary: "Datei löschen", risk: "destructive" });
    const pending = await waitFor(async () => (await a.get("/api/approvals")).body.find((p: { botId: string }) => p.botId === bot.id));
    const one = await a.get(`/api/approvals/${pending.id}`);
    expect(one.body).toMatchObject({ id: pending.id, status: "pending", summary: "Datei löschen" });
    expect((await a.get("/api/approvals/apr_nope")).status).toBe(404);
    await box.emit(turn.params.runId, { type: "turn.end", reason: "completed" });
  });

  it("attachments accept ?token=", async () => {
    const form = new FormData();
    form.append("file", new Blob(["abc"], { type: "text/plain" }), "a.txt");
    const up = await env.app.request("/api/attachments", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    const info = (await up.json()) as { id: string };
    const dl = await env.app.request(`/api/attachments/${info.id}?token=${encodeURIComponent(token)}`);
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("abc");
    expect((await env.app.request(`/api/attachments/${info.id}?token=falsch`)).status).toBe(401);
  });

  it("Expo sign-in with expo-origin header gets a bearer token", async () => {
    const res = await env.app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", "expo-origin": "bibubots://" },
      body: JSON.stringify({ email: "c@example.de", password: "supersecret123" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-auth-token")).toBeTruthy();
  });

  it("CORS exposes set-auth-token to trusted origins", async () => {
    const res = await env.app.request("/api/health", { headers: { origin: "http://localhost" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost");
    expect(res.headers.get("access-control-expose-headers")?.toLowerCase()).toContain("set-auth-token");
  });

  it("stored harnesses without supportsSteer get the built-in default", async () => {
    const legacy = DEFAULT_HARNESSES.map((h) => Object.fromEntries(Object.entries(h).filter(([k]) => k !== "supportsSteer")));
    expect(normalizeHarnesses(legacy).find((h) => h.id === "claude")?.supportsSteer).toBe(true);
    expect(normalizeHarnesses([{ ...legacy[0], supportsSteer: false }])[0]?.supportsSteer).toBe(false);

    const [row] = await env.core.db.select().from(instanceSettings).where(eq(instanceSettings.key, "instance"));
    const value = { ...(row!.value as Record<string, unknown>), harnesses: legacy };
    await env.core.db.update(instanceSettings).set({ value }).where(eq(instanceSettings.key, "instance"));
    (env.core.settings as unknown as { cache: unknown }).cache = null;
    const codex = await env.core.settings.harness("codex");
    expect(codex?.supportsSteer).toBe(true);
  });

  it("scheduler claims and runs due jobs (raw SQL with timestamps)", async () => {
    await env.core.scheduler.enqueue("cleanup", {}, new Date(Date.now() - 1000));
    await env.core.scheduler.enqueue("cleanup", {}, new Date(Date.now() + 3_600_000));
    await env.core.scheduler.tick();
    const left = await env.core.db.select().from(jobs).where(eq(jobs.kind, "cleanup"));
    expect(left).toHaveLength(1);
    expect(left[0]!.runAt.getTime()).toBeGreaterThan(Date.now());
  });
});
