import { BOX_DESKTOP_VNC_PORT, TerminalClientMsg, type TerminalServerMsg } from "@bibubots/shared";
import { upgradeWebSocket } from "@hono/node-server";
import type { Hono } from "hono";
import type { WSContext } from "hono/ws";
import WebSocket from "ws";
import type { BoxSpace } from "../box/boxspace.js";
import type { Core } from "../core.js";
import { logger } from "../util.js";
import type { AppEnv } from "./helpers.js";

const log = logger("boxspace-ws");

const toText = (data: unknown): string => (typeof data === "string" ? data : Buffer.from(data as ArrayBuffer).toString("utf8"));

/** Cookie (web) or ?token= (mobile/desktop app) for browser-initiated WebSockets. */
async function userFromWs(core: Core, c: { req: { raw: Request; query(n: string): string | undefined } }) {
  const token = c.req.query("token");
  const headers = new Headers(c.req.raw.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return core.resolveUser(headers);
}

/** WebSockets of the box page: desktop noVNC proxy and terminals. Owner only, the person's own box. */
export function registerBoxSpaceWs(app: Hono<AppEnv>, core: Core, space: BoxSpace) {
  // ---------------- desktop noVNC proxy
  app.get("/api/box/desktop/vnc", async (c) => {
    const user = await userFromWs(core, c);
    if (!user) return c.json({ error: "Bitte melde dich an." }, 401);
    const box = await core.boxes.boxRow(user.id, null);
    if (!core.boxes.isOnline(box.id)) return c.json({ error: "Die Box ist gerade nicht erreichbar." }, 409);
    const target = `ws://${core.boxes.vncHost(box.id)}:${BOX_DESKTOP_VNC_PORT}/`;
    let upstream: WebSocket | null = null;
    let release: (() => void) | null = null;
    const pending: Buffer[] = [];
    let closing = false;
    return upgradeWebSocket(c, {
      onOpen(_e, ws: WSContext) {
        release = space.viewDesktop(box.id);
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
          if (closing) return; // websockify echoes an empty close as 1005, which ws rejects
          log.warn(`desktop vnc upstream error: ${err.message}`);
          ws.close(1011, "upstream error");
        });
      },
      onMessage(e) {
        const buf = typeof e.data === "string" ? Buffer.from(e.data) : Buffer.from(e.data as ArrayBuffer);
        if (upstream && upstream.readyState === WebSocket.OPEN) upstream.send(buf);
        else if (pending.length < 256) pending.push(buf);
      },
      onClose() {
        closing = true;
        release?.();
        upstream?.close(1000);
      },
    });
  });

  // ---------------- terminal
  app.get("/api/box/terminals/:id/ws", async (c) => {
    const user = await userFromWs(core, c);
    if (!user) return c.json({ error: "Bitte melde dich an." }, 401);
    const id = c.req.param("id");
    try {
      space.owned(user.id, id);
    } catch {
      return c.json({ error: "Terminal nicht gefunden." }, 404);
    }
    let detach: (() => void) | null = null;
    return upgradeWebSocket(c, {
      onOpen(_e, ws: WSContext) {
        const send = (m: TerminalServerMsg) => {
          try {
            ws.send(JSON.stringify(m));
          } catch {
            // socket gone
          }
        };
        try {
          detach = space.attach(user.id, id, { send, close: (code, reason) => ws.close(code, reason) });
        } catch {
          send({ t: "exit", code: null });
          ws.close(1000, "gone");
        }
      },
      onMessage(e) {
        let data: unknown;
        try {
          data = JSON.parse(toText(e.data));
        } catch {
          return;
        }
        const parsed = TerminalClientMsg.safeParse(data);
        if (!parsed.success) return;
        const m = parsed.data;
        try {
          if (m.t === "in") space.input(user.id, id, m.d);
          else space.resize(user.id, id, m.cols, m.rows);
        } catch {
          // terminal ended meanwhile
        }
      },
      onClose() {
        detach?.();
      },
    });
  });
}
