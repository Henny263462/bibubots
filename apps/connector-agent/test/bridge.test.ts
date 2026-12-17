import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = "test-token-0123456789";
const dataDir = mkdtempSync(path.join(os.tmpdir(), "bibu-conn-"));
const { app, shutdown } = createApp({ token: TOKEN, dataDir, startTimeoutMs: 20_000 });

const auth = { authorization: `Bearer ${TOKEN}` };
const spec = {
  command: process.execPath,
  args: [path.join(here, "fixtures/fake-server.mjs")],
  env: { FAKE_PLAIN: "plain" },
  secretEnv: { FAKE_SECRET: "s3cret-value" },
};

function call(method: string, url: string, body?: unknown, headers: Record<string, string> = auth) {
  return app.fetch(
    new Request(`http://connector${url}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

let rpcId = 0;
async function rpc(serverId: string, method: string, params: Record<string, unknown> = {}) {
  const res = await app.fetch(
    new Request(`http://connector/servers/${serverId}/mcp`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

beforeAll(async () => {
  const res = await call("PUT", "/servers/fake", spec);
  expect(res.status).toBe(200);
});

afterAll(async () => {
  await shutdown();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("auth", () => {
  it("rejects requests without the token", async () => {
    expect((await call("GET", "/health", undefined, {})).status).toBe(401);
    expect((await call("GET", "/health", undefined, { authorization: "Bearer wrong" })).status).toBe(401);
    const ok = await call("GET", "/health");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true });
  });
});

describe("MCP bridge", () => {
  it("answers initialize with the child's identity and instructions", async () => {
    const { status, body } = await rpc("fake", "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(status).toBe(200);
    expect(body.result.serverInfo).toEqual({ name: "fake", version: "1.2.3" });
    expect(body.result.instructions).toBe("Fake server for tests.");
  });

  it("forwards tools/list with annotations", async () => {
    const { body } = await rpc("fake", "tools/list");
    const tools = body.result.tools as Array<{ name: string; annotations?: Record<string, boolean> }>;
    expect(tools.map((t) => t.name).sort()).toEqual(["crash", "echo", "send", "whoami"]);
    expect(tools.find((t) => t.name === "echo")?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tools.find((t) => t.name === "send")?.annotations).toMatchObject({ destructiveHint: true });
  });

  it("forwards tools/call including isError", async () => {
    const echo = await rpc("fake", "tools/call", { name: "echo", arguments: { text: "hi" } });
    expect(echo.body.result.content[0].text).toBe("echo:hi");
    const send = await rpc("fake", "tools/call", { name: "send", arguments: {} });
    expect(send.body.result.isError).toBe(true);
  });

  it("gives the child env and secretEnv but not the agent's environment", async () => {
    process.env.CONNECTOR_TOKEN = "must-not-leak";
    await call("PUT", "/servers/fake?restart=1", spec);
    const { body } = await rpc("fake", "tools/call", { name: "whoami", arguments: {} });
    const env = JSON.parse(body.result.content[0].text);
    expect(env).toMatchObject({ secret: "s3cret-value", plain: "plain", token: null });
    expect(env.home).toBe(path.join(dataDir, "servers", "fake"));
    delete process.env.CONNECTOR_TOKEN;
  });

  it("restarts a child that died", async () => {
    await rpc("fake", "tools/call", { name: "crash", arguments: {} });
    await new Promise((r) => setTimeout(r, 500));
    const echo = await rpc("fake", "tools/call", { name: "echo", arguments: { text: "again" } });
    expect(echo.body.result.content[0].text).toBe("echo:again");
  });

  it("returns 404 for unknown servers and removes servers", async () => {
    const res = await call("POST", "/servers/nope/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "unknown_server" });
    await call("PUT", "/servers/temp", spec);
    expect(await (await call("DELETE", "/servers/temp")).json()).toEqual({ ok: true, removed: true });
    expect((await call("POST", "/servers/temp/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(404);
  });

  it("reports a command that does not start", async () => {
    const res = await call("PUT", "/servers/broken", { command: process.execPath, args: ["-e", "process.exit(1)"], env: {}, secretEnv: {} });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toMatch(/broken/);
  });
});

describe("logins", () => {
  const loginSpec = { command: process.execPath, args: [path.join(here, "fixtures/fake-login.mjs")], env: {}, secretEnv: {} };

  async function waitFor(loginId: string, state: string, prompt: string | null = null) {
    const q = new URLSearchParams({ wait: "5000", state, ...(prompt ? { prompt } : {}) });
    return (await (await call("GET", `/logins/${loginId}?${q}`)).json()) as Record<string, any>;
  }

  async function until(loginId: string, want: string) {
    let view = (await (await call("GET", `/logins/${loginId}`)).json()) as Record<string, any>;
    for (let i = 0; i < 20 && view.state !== want; i++) view = await waitFor(loginId, view.state, view.prompt);
    return view;
  }

  it("runs the question/answer protocol to success", async () => {
    const start = (await (await call("POST", "/logins", { ...loginSpec, serverId: "fake" })).json()) as Record<string, any>;
    expect(start.state).toBe("running");
    let view = await until(start.loginId, "input");
    expect(view).toMatchObject({ prompt: "E-Mail-Adresse", secret: false });
    view = (await (await call("POST", `/logins/${start.loginId}/input`, { text: "user@proton.me" })).json()) as Record<string, any>;
    expect(view.state).toBe("running");
    view = await until(start.loginId, "input");
    expect(view).toMatchObject({ prompt: "Passwort", secret: true });
    await call("POST", `/logins/${start.loginId}/input`, { text: "right" });
    view = await until(start.loginId, "done");
    expect(view).toMatchObject({ state: "done", label: "user@proton.me", error: null, prompt: null });
  });

  it("reports errors from the command and refuses input when nothing is asked", async () => {
    const start = (await (await call("POST", "/logins", loginSpec)).json()) as Record<string, any>;
    await until(start.loginId, "input");
    await call("POST", `/logins/${start.loginId}/input`, { text: "a@b.c" });
    await until(start.loginId, "input");
    await call("POST", `/logins/${start.loginId}/input`, { text: "wrong" });
    const view = await until(start.loginId, "error");
    expect(view.error).toBe("Falsches Passwort.");
    expect((await call("POST", `/logins/${start.loginId}/input`, { text: "x" })).status).toBe(409);
  });

  it("cancels", async () => {
    const start = (await (await call("POST", "/logins", loginSpec)).json()) as Record<string, any>;
    expect(await (await call("POST", `/logins/${start.loginId}/cancel`)).json()).toEqual({ ok: true });
    expect(((await (await call("GET", `/logins/${start.loginId}`)).json()) as Record<string, any>).state).toBe("cancelled");
    expect((await call("GET", "/logins/unknown")).status).toBe(404);
  });
});
