import { ClientEvent, type ServerEvent } from "@bibubots/shared";
import { upgradeWebSocket } from "@hono/node-server";
import type { Hono } from "hono";
import type { WSContext } from "hono/ws";
import WebSocket from "ws";
import type { BoxConnection } from "../box/connection.js";
import type { Core } from "../core.js";
import type { ClientConn } from "../hub.js";
import { newId } from "../ids.js";
import { logger } from "../util.js";
import type { AppEnv } from "./helpers.js";

const log = logger("ws");

function bearerFrom(c: { req: { header(n: string): string | undefined; query(n: string): string | undefined } }): string | null {
  const auth = c.req.header("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return c.req.query("token") ?? null;
}

/** Cookie (web) or ?token= (mobile/desktop) for browser-initiated WebSockets. */
async function userFromWs(core: Core, c: { req: { raw: Request; query(n: string): string | undefined } }) {
  const token = c.req.query("token");
  const headers = new Headers(c.req.raw.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return core.resolveUser(headers);
}

const toText = (data: unknown): string => (typeof data === "string" ? data : Buffer.from(data as ArrayBuffer).toString("utf8"));

export function registerWsRoutes(app: Hono<AppEnv>, core: Core) {
  // ---------------- client realtime
  app.get("/api/ws", async (c) => {
    const user = await userFromWs(core, c);
    if (!user) return c.json({ error: "Bitte melde dich an." }, 401);
    let conn: ClientConn | null = null;
    return upgradeWebSocket(c, {
      onOpen(_e, ws) {
        conn = {
          id: newId("run"),
          userId: user.id,
          focus: null,
          send: (d) => ws.send(d),
          close: () => ws.close(4001, "logout"),
        };
        core.hub.add(conn);
        const hello: ServerEvent = { type: "hello", userId: user.id, serverTime: new Date().toISOString() };
        ws.send(JSON.stringify(hello));
      },
      onMessage(e) {
        if (!conn) return;
        let data: unknown;
        try {
          data = JSON.parse(toText(e.data));
        } catch {
          return;
        }
        const parsed = ClientEvent.safeParse(data);
        if (!parsed.success) return;
        const ev = parsed.data;
        if (ev.type === "conversation.focus") conn.focus = ev.conversationId;
        else if (ev.type === "conversation.read") void core.chat.markRead(user.id, ev.conversationId, ev.messageId).catch(() => {});
      },
      onClose() {
        if (conn) core.hub.remove(conn);
      },
    });
  });

  // ---------------- box-agent
  app.get("/box/ws", async (c) => {
    const box = await core.boxes.authenticate(bearerFrom(c) ?? "");
    if (!box) return c.json({ error: "Ungültiges Box-Token." }, 401);
    let conn: BoxConnection | null = null;
    return upgradeWebSocket(c, {
      onOpen(_e, ws) {
        conn = core.boxes.attach(box, { send: (d) => ws.send(d), close: (code, reason) => ws.close(code, reason) });
      },
      onMessage(e) {
        void conn?.receive(toText(e.data));
      },
      onClose() {
        if (conn) core.boxes.detach(box.id, conn);
      },
    });
  });

  // ---------------- noVNC proxy (owner only)
  app.get("/api/screens/:id/vnc", async (c) => {
    const user = await userFromWs(core, c);
    if (!user) return c.json({ error: "Bitte melde dich an." }, 401);
    const screen = await core.screens.get(user.id, c.req.param("id")).catch(() => null);
    if (!screen) return c.json({ error: "Bildschirm nicht gefunden." }, 404);
    if (!screen.vncPort || !core.boxes.isOnline(screen.boxId)) return c.json({ error: "Der Bildschirm ist gerade nicht erreichbar." }, 409);
    const target = `ws://${core.boxes.vncHost(screen.boxId)}:${screen.vncPort}/`;
    let upstream: WebSocket | null = null;
    const pending: Buffer[] = [];
    let lastTouch = 0;
    const touch = () => {
      const now = Date.now();
      if (now - lastTouch < 15_000) return;
      lastTouch = now;
      void core.screens.touchIfHuman(screen.id).catch(() => {});
    };
    return upgradeWebSocket(c, {
      onOpen(_e, ws: WSContext) {
        upstream = new WebSocket(target, ["binary"]);
        upstream.binaryType = "nodebuffer";
        upstream.on("open", () => {
          for (const b of pending.splice(0)) upstream?.send(b);
        });
        upstream.on("message", (data: Buffer, isBinary: boolean) => {
          const raw = ws.raw as { send?: (d: Buffer | string) => void } | undefined;
          if (raw?.send) raw.send(isBinary ? data : data.toString("utf8"));
          else ws.send(isBinary ? new Uint8Array(data) : data.toString("utf8"));
        });
        upstream.on("close", () => ws.close(1000, "upstream closed"));
        upstream.on("error", (err) => {
          log.warn(`vnc upstream error: ${err.message}`);
          ws.close(1011, "upstream error");
        });
      },
      onMessage(e) {
        const buf = typeof e.data === "string" ? Buffer.from(e.data) : Buffer.from(e.data as ArrayBuffer);
        touch();
        if (upstream && upstream.readyState === WebSocket.OPEN) upstream.send(buf);
        else pending.push(buf);
      },
      onClose() {
        upstream?.close();
      },
    });
  });
}
