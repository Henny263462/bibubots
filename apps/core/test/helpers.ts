import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BotEvent, BoxFrame, ServerEvent } from "@bibubots/shared";
import type { Hono } from "hono";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import type { BoxConnection } from "../src/box/connection.js";
import { loadConfig } from "../src/config.js";
import { Core } from "../src/core.js";
import type { AppEnv } from "../src/routes/helpers.js";

export interface TestEnv {
  core: Core;
  app: Hono<AppEnv>;
  events: { userId: string; event: ServerEvent }[];
  close(): Promise<void>;
}

/**
 * TEST_DATABASE_URL=postgres://… runs the suite against real Postgres: every env gets its own
 * fresh database (created via that URL, dropped on close). Default: in-memory PGlite.
 */
async function testDatabase(): Promise<{ url: string; drop(): Promise<void> }> {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) return { url: "pglite://memory", drop: async () => {} };
  const name = `bibu_t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = postgres(base, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database "${name}"`);
  await admin.end();
  const url = new URL(base);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    async drop() {
      const a = postgres(base, { max: 1, onnotice: () => {} });
      await a.unsafe(`drop database if exists "${name}" with (force)`);
      await a.end();
    },
  };
}

export async function makeEnv(): Promise<TestEnv> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bibu-test-"));
  const database = await testDatabase();
  const config = loadConfig(
    { NODE_ENV: "test" },
    {
      databaseUrl: database.url,
      dataDir,
      appUrl: "http://localhost",
      authBaseUrl: "http://localhost",
      trustedOrigins: ["http://localhost"],
      boxRuntime: "external",
      disableBackground: true,
      logLevel: (process.env.TEST_LOG_LEVEL as "error") ?? "error",
      mcpApprovalWaitSeconds: 1,
      boxWaitMs: 200,
    },
  );
  const core = await Core.create(config);
  await core.start();
  const app = createApp(core);
  const events: TestEnv["events"] = [];
  core.hub.onPublish((userId, event) => events.push({ userId, event }));
  return {
    core,
    app,
    events,
    async close() {
      await sleep(50);
      await core.close();
      await database.drop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(fn: () => T | Promise<T>, timeoutMs = 5000, label = "condition"): Promise<NonNullable<T>> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(20);
  }
}

/** Sign up via Better Auth; returns the bearer token from `set-auth-token`. */
export async function signUp(app: Hono<AppEnv>, email: string, name: string, password = "supersecret123"): Promise<{ status: number; token: string | null; body: any }> {
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ email, password, name }),
  });
  return { status: res.status, token: res.headers.get("set-auth-token"), body: await res.json().catch(() => null) };
}

export async function signIn(app: Hono<AppEnv>, email: string, password = "supersecret123"): Promise<string> {
  const res = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ email, password }),
  });
  const token = res.headers.get("set-auth-token");
  if (!token) throw new Error(`sign-in failed: ${res.status}`);
  return token;
}

export function api(app: Hono<AppEnv>, token: string) {
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json as any };
  };
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, body: unknown = {}) => call("POST", url, body),
    patch: (url: string, body: unknown) => call("PATCH", url, body),
    del: (url: string) => call("DELETE", url),
  };
}

type Handler = (params: any) => unknown;

/** In-process fake box-agent speaking the box.ts protocol. */
export class FakeBox {
  conn!: BoxConnection;
  calls: { method: string; params: any }[] = [];
  handlers: Record<string, Handler> = {};
  private displays = 10;

  constructor(
    private core: Core,
    private userId: string,
  ) {}

  async connect() {
    const box = await this.core.boxes.boxRow(this.userId, null);
    this.conn = this.core.boxes.attach(
      box,
      {
        send: (d) => this.onFrame(JSON.parse(d) as BoxFrame),
        close: () => {},
      },
      false,
    );
    await this.conn.receive(JSON.stringify({ kind: "req", reqId: "hello1", method: "hello", params: { boxId: box.id, version: "test", harnesses: [] } }));
    await waitFor(() => this.core.boxes.isOnline(box.id), 2000, "box online");
    return this;
  }

  private defaults: Record<string, Handler> = {
    "turn.start": () => ({ accepted: true }),
    "turn.interrupt": () => ({ ok: true }),
    "turn.steer": () => ({ accepted: false }),
    "approval.answer": () => ({ ok: true }),
    "screen.ensure": () => {
      const d = this.displays++;
      return { display: d, vncPort: 5900 + d, cdpPort: 9200 + d };
    },
    "screen.destroy": () => ({ ok: true }),
    "files.write": () => ({ ok: true }),
    "files.list": () => ({ entries: [] }),
    "skills.sync": () => ({ ok: true }),
    "harness.status": () => ({ states: [{ harness: "claude", status: "ready", method: "subscription" }] }),
    "harness.models": () => ({ models: [] }),
    "tool.exec": () => ({ isError: false, content: [{ type: "text", text: "ok" }] }),
  };

  private onFrame(f: BoxFrame) {
    if (f.kind !== "req") return;
    this.calls.push({ method: f.method, params: f.params });
    const h = this.handlers[f.method] ?? this.defaults[f.method];
    setTimeout(() => {
      try {
        const result = h ? h(f.params) : {};
        void this.conn.receive(JSON.stringify({ kind: "res", reqId: f.reqId, ok: true, result }));
      } catch (e) {
        void this.conn.receive(JSON.stringify({ kind: "res", reqId: f.reqId, ok: false, error: String(e) }));
      }
    }, 0);
  }

  lastCall(method: string) {
    return [...this.calls].reverse().find((c) => c.method === method);
  }

  callsOf(method: string) {
    return this.calls.filter((c) => c.method === method);
  }

  async emit(runId: string, event: BotEvent) {
    await this.conn.receive(JSON.stringify({ kind: "evt", event: { type: "run.event", runId, event } }));
  }

  async emitAll(runId: string, events: BotEvent[]) {
    for (const e of events) await this.emit(runId, e);
  }
}
