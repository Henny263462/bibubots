import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { handleMcpRequest } from "./bridge.js";
import { isSafeId, type ProcessSpec } from "./env.js";
import { errMsg, log } from "./log.js";
import { LoginManager, LoginStateError, type LoginState } from "./logins.js";
import { ServerRegistry, UnknownServerError } from "./servers.js";

export interface AppOptions {
  token: string;
  dataDir: string;
  startTimeoutMs?: number;
  callTimeoutMs?: number;
}

const envMap = z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(64_000)).default({});

const ProcessSpecSchema = z.object({
  command: z.string().min(1).max(1000),
  args: z.array(z.string().max(64_000)).max(200).default([]),
  env: envMap,
  secretEnv: envMap,
});

const LoginStartSchema = ProcessSpecSchema.extend({
  /** Run the login in the home of this server, so the session it writes is the server's. */
  serverId: z.string().optional(),
});

const InputSchema = z.object({ text: z.string().max(4096) });

const LOGIN_STATES: LoginState[] = ["running", "input", "done", "error", "cancelled"];

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function jsonBody<T>(c: Context, schema: z.ZodType<T>): Promise<T | Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Ungültiges JSON." }, 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return c.json({ error: "Ungültige Anfrage.", issues: parsed.error.issues.map((i) => i.path.join(".")) }, 400);
  return parsed.data;
}

/** HTTP API of the connector container. Every route requires `Authorization: Bearer <CONNECTOR_TOKEN>`. */
export function createApp(opts: AppOptions) {
  if (!opts.token) throw new Error("CONNECTOR_TOKEN is required");
  const servers = new ServerRegistry({ dataDir: opts.dataDir, ...(opts.startTimeoutMs ? { startTimeoutMs: opts.startTimeoutMs } : {}) });
  const logins = new LoginManager({ dataDir: opts.dataDir });
  const app = new Hono();

  app.use("*", async (c, next) => {
    const auth = c.req.header("authorization") ?? "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!given || !sameToken(given, opts.token)) return c.json({ error: "Nicht autorisiert." }, 401);
    await next();
  });
  app.use("*", bodyLimit({ maxSize: 8 * 1024 * 1024, onError: (c) => c.json({ error: "Anfrage zu groß." }, 413) }));

  app.onError((e, c) => {
    log.error("request failed", { path: c.req.path, error: errMsg(e) });
    return c.json({ error: "Interner Fehler im Connector." }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true, servers: servers.ids().map((id) => ({ id, running: servers.isRunning(id) })) }));

  app.put("/servers/:id", async (c) => {
    const id = c.req.param("id");
    if (!isSafeId(id)) return c.json({ error: "Ungültige Server-ID." }, 400);
    const body = await jsonBody(c, ProcessSpecSchema);
    if (body instanceof Response) return body;
    try {
      const res = await servers.put(id, body as ProcessSpec, c.req.query("restart") === "1");
      return c.json({ ok: true, ...res });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 502);
    }
  });

  app.delete("/servers/:id", async (c) => {
    const id = c.req.param("id");
    if (!isSafeId(id)) return c.json({ error: "Ungültige Server-ID." }, 400);
    const removed = await servers.delete(id);
    return c.json({ ok: true, removed });
  });

  app.all("/servers/:id/mcp", async (c) => {
    const id = c.req.param("id");
    if (!isSafeId(id)) return c.json({ error: "Ungültige Server-ID." }, 400);
    // Stateless endpoint: no SSE stream to resume, no session to delete.
    if (c.req.method !== "POST") return c.json({ error: "Nur POST wird unterstützt." }, 405, { Allow: "POST" });
    let client;
    try {
      client = await servers.client(id);
    } catch (e) {
      if (e instanceof UnknownServerError) return c.json({ error: "unknown_server", message: e.message }, 404);
      return c.json({ error: errMsg(e) }, 502);
    }
    return handleMcpRequest(c.req.raw, client, { ...(opts.callTimeoutMs ? { callTimeoutMs: opts.callTimeoutMs } : {}) });
  });

  app.post("/logins", async (c) => {
    const body = await jsonBody(c, LoginStartSchema);
    if (body instanceof Response) return body;
    const { serverId, ...spec } = body;
    if (serverId !== undefined && !isSafeId(serverId)) return c.json({ error: "Ungültige Server-ID." }, 400);
    const home = serverId ? servers.homeFor(serverId) : path.join(opts.dataDir, "logins");
    try {
      const view = logins.start(spec as ProcessSpec, home);
      return c.json(view, 201);
    } catch (e) {
      log.warn("login start failed", { error: errMsg(e) });
      return c.json({ error: "Die Anmeldung konnte nicht gestartet werden." }, 500);
    }
  });

  app.get("/logins/:id", async (c) => {
    const id = c.req.param("id");
    const waitMs = Math.min(Math.max(Number(c.req.query("wait") ?? 0) || 0, 0), 25_000);
    const state = c.req.query("state");
    const known = state && (LOGIN_STATES as string[]).includes(state) ? { state: state as LoginState, prompt: c.req.query("prompt") ?? null } : undefined;
    const view = waitMs > 0 ? await logins.wait(id, waitMs, known) : logins.get(id);
    if (!view) return c.json({ error: "Anmeldung nicht gefunden." }, 404);
    return c.json(view);
  });

  app.post("/logins/:id/input", async (c) => {
    const body = await jsonBody(c, InputSchema);
    if (body instanceof Response) return body;
    try {
      const view = logins.input(c.req.param("id"), body.text);
      if (!view) return c.json({ error: "Anmeldung nicht gefunden." }, 404);
      return c.json(view);
    } catch (e) {
      if (e instanceof LoginStateError) return c.json({ error: e.message }, 409);
      throw e;
    }
  });

  app.post("/logins/:id/cancel", (c) => {
    if (!logins.cancel(c.req.param("id"))) return c.json({ error: "Anmeldung nicht gefunden." }, 404);
    return c.json({ ok: true });
  });

  const shutdown = async () => {
    logins.cancelAll();
    await servers.stopAll();
  };

  return { app, servers, logins, shutdown };
}
