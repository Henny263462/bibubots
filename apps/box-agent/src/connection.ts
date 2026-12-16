import WebSocket from "ws";
import { ulid } from "ulid";
import { BoxFrame, CoreRpc, type BoxEvent, type CoreRpcMethod } from "@bibubots/shared";
import type { z } from "zod";
import { errMsg, log } from "./log.js";

export type RequestHandler = (method: string, params: unknown) => Promise<unknown>;

export interface ConnectionOptions {
  url: string;
  token: string;
  /** Called once per (re)connection before buffered events are flushed. */
  onOpen: (conn: CoreConnection) => Promise<void>;
  handleRequest: RequestHandler;
  pingIntervalMs?: number;
  maxBufferedEvents?: number;
}

/** Exponential backoff with jitter, capped. Pure for tests. */
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30_000, random = Math.random): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(exp / 2 + (random() * exp) / 2);
}

/**
 * Outbound WebSocket to core with reconnect, keepalive, bidirectional RPC and an event buffer.
 * Events pushed while disconnected are buffered (bounded) and flushed after `onOpen` succeeds.
 */
export class CoreConnection {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private ready = false;
  private buffer: BoxEvent[] = [];
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: NodeJS.Timeout }>();
  private pingTimer: NodeJS.Timeout | null = null;
  private alive = true;

  constructor(private readonly opts: ConnectionOptions) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.ws?.close(1000, "shutdown");
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** Push an event to core (buffered while disconnected). */
  emit(event: BoxEvent): void {
    if (this.ready && this.ws?.readyState === WebSocket.OPEN) {
      this.send({ kind: "evt", event });
      return;
    }
    this.buffer.push(event);
    const max = this.opts.maxBufferedEvents ?? 5000;
    if (this.buffer.length > max) {
      // Drop oldest streaming deltas first; keep structural events.
      const idx = this.buffer.findIndex((e) => e.type === "run.event" && /delta$/.test(e.event.type));
      this.buffer.splice(idx >= 0 ? idx : 0, 1);
    }
  }

  /** Call a CoreRpc method. */
  async call<M extends CoreRpcMethod>(
    method: M,
    params: z.input<(typeof CoreRpc)[M]["params"]>,
    timeoutMs = 15_000,
  ): Promise<z.infer<(typeof CoreRpc)[M]["result"]>> {
    const raw = await this.request(method, params, timeoutMs);
    return CoreRpc[method].result.parse(raw) as z.infer<(typeof CoreRpc)[M]["result"]>;
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("not connected"));
        return;
      }
      const reqId = `b_${ulid()}`;
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`timeout calling ${method}`));
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      this.send({ kind: "req", reqId, method, params });
    });
  }

  private send(frame: BoxFrame): void {
    try {
      this.ws?.send(JSON.stringify(frame));
    } catch (e) {
      log.warn("send failed", { error: errMsg(e) });
    }
  }

  private connect(): void {
    if (this.stopped) return;
    log.info("connecting to core", { url: this.opts.url });
    const ws = new WebSocket(this.opts.url, {
      headers: { Authorization: `Bearer ${this.opts.token}` },
      handshakeTimeout: 15_000,
      maxPayload: 64 * 1024 * 1024,
    });
    this.ws = ws;

    ws.on("open", () => {
      this.attempt = 0;
      this.alive = true;
      this.startPing(ws);
      void this.onOpen();
    });
    ws.on("pong", () => {
      this.alive = true;
    });
    ws.on("message", (data) => this.onMessage(data.toString()));
    ws.on("close", (code, reason) => {
      log.warn("core connection closed", { code, reason: reason.toString() });
      this.onClose();
    });
    ws.on("error", (e) => {
      log.warn("core connection error", { error: errMsg(e) });
    });
    ws.on("unexpected-response", (_req, res) => {
      log.error("core rejected connection", { status: res.statusCode });
    });
  }

  private async onOpen(): Promise<void> {
    try {
      await this.opts.onOpen(this);
      this.ready = true;
      const buffered = this.buffer.splice(0);
      for (const event of buffered) this.send({ kind: "evt", event });
      log.info("connected to core", { flushed: buffered.length });
    } catch (e) {
      log.error("handshake failed", { error: errMsg(e) });
      this.ws?.close(4000, "handshake failed");
    }
  }

  private startPing(ws: WebSocket): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (!this.alive) {
        log.warn("core connection stale, terminating");
        ws.terminate();
        return;
      }
      this.alive = false;
      try {
        ws.ping();
      } catch {
        // close handler takes over
      }
    }, this.opts.pingIntervalMs ?? 20_000);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private onClose(): void {
    this.ready = false;
    this.stopPing();
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("connection closed"));
      this.pending.delete(id);
    }
    this.ws = null;
    if (this.stopped) return;
    const delay = backoffDelay(this.attempt++);
    log.info("reconnecting", { inMs: delay });
    setTimeout(() => this.connect(), delay);
  }

  private onMessage(text: string): void {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      log.warn("invalid json from core");
      return;
    }
    const parsed = BoxFrame.safeParse(json);
    if (!parsed.success) {
      log.warn("invalid frame from core", { issue: parsed.error.issues[0]?.message });
      return;
    }
    const frame = parsed.data;
    this.alive = true;
    switch (frame.kind) {
      case "ping":
        this.send({ kind: "pong" });
        return;
      case "pong":
        return;
      case "res": {
        const p = this.pending.get(frame.reqId);
        if (!p) return;
        this.pending.delete(frame.reqId);
        clearTimeout(p.timer);
        if (frame.ok) p.resolve(frame.result);
        else p.reject(new Error(frame.error ?? "core error"));
        return;
      }
      case "req": {
        const { reqId, method, params } = frame;
        this.opts
          .handleRequest(method, params)
          .then((result) => this.send({ kind: "res", reqId, ok: true, result }))
          .catch((e: unknown) => this.send({ kind: "res", reqId, ok: false, error: errMsg(e) }));
        return;
      }
      case "evt":
        // core does not push events to the box
        return;
    }
  }
}
