import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, makeEnv, signIn, signUp, type TestEnv } from "./helpers.js";

let env: TestEnv;
beforeAll(async () => {
  env = await makeEnv();
});
afterAll(async () => env.close());

describe("auth bootstrap", () => {
  it("first user becomes admin, sign-up closes afterwards, admin creates users", async () => {
    const health = await api(env.app, "x").get("/api/health");
    expect(health.body).toMatchObject({ ok: true, needsSetup: true });

    const first = await signUp(env.app, "papa@example.de", "Papa");
    expect(first.status).toBe(200);
    expect(first.token).toBeTruthy();
    expect(first.body.user.role).toBe("admin");
    expect(first.body.user.id).toMatch(/^usr_/);

    const second = await signUp(env.app, "kind@example.de", "Kind");
    expect(second.status).toBe(403);
    expect(second.body.message).toMatch(/Registrierung ist geschlossen/);

    const admin = api(env.app, first.token!);
    const boot = await admin.get("/api/bootstrap");
    expect(boot.status).toBe(200);
    expect(boot.body.user).toMatchObject({ email: "papa@example.de", role: "admin" });
    expect(boot.body.instance.harnesses.map((h: { id: string }) => h.id)).toContain("claude");

    const created = await admin.post("/api/admin/users", { email: "kind@example.de", name: "Kind", password: "kindpasswort1" });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ email: "kind@example.de", role: "user" });

    const dup = await admin.post("/api/admin/users", { email: "kind@example.de", name: "Kind", password: "kindpasswort1" });
    expect(dup.status).toBe(409);

    const kidToken = await signIn(env.app, "kind@example.de", "kindpasswort1");
    const kid = api(env.app, kidToken);
    expect((await kid.get("/api/bootstrap")).body.user.role).toBe("user");
    expect((await kid.get("/api/admin/users")).status).toBe(403);

    const users = await admin.get("/api/admin/users");
    expect(users.body).toHaveLength(2);

    const patched = await admin.patch(`/api/admin/users/${created.body.id}`, { name: "Kind 2", password: "neuespasswort1" });
    expect(patched.body.name).toBe("Kind 2");
    await signIn(env.app, "kind@example.de", "neuespasswort1");

    const selfDemote = await admin.patch(`/api/admin/users/${first.body.user.id}`, { role: "user" });
    expect(selfDemote.status).toBe(409);

    expect((await admin.del(`/api/admin/users/${created.body.id}`)).status).toBe(200);
    expect((await admin.get("/api/admin/users")).body).toHaveLength(1);
  });

  it("passkeys: plugin endpoints with the app host as relying party", async () => {
    const token = await signIn(env.app, "papa@example.de");
    const auth = api(env.app, token);
    const list = await auth.get("/api/auth/passkey/list-user-passkeys");
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
    const opts = await auth.get("/api/auth/passkey/generate-register-options?name=Laptop");
    expect(opts.status).toBe(200);
    expect(opts.body.rp).toEqual({ id: "localhost", name: "BibuBots" });
    expect(opts.body.challenge).toBeTruthy();
    expect((await api(env.app, "invalid").get("/api/auth/passkey/list-user-passkeys")).status).toBe(401);
    const signInOpts = await env.app.request("/api/auth/passkey/generate-authenticate-options", { headers: { origin: "http://localhost" } });
    expect(signInOpts.status).toBe(200);
  });

  it("rejects unauthenticated requests with JSON errors", async () => {
    const res = await api(env.app, "invalid").get("/api/bots");
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });
});
