import { BoxEvent, BoxFrame, BoxRpc, CoreRpc, type BoxRpcMethod, type BoxRpcParams, type BoxRpcResult } from "@bibubots/shared";
import { newId } from "../ids.js";
import { errorMessage, logger } from "../util.js";

const log = logger("box");

export interface BoxTransport {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface BoxConnectionHandlers {
  onHello(params: { boxId: string; version: string; harnesses: { id: string; installed: boolean; version?: string }[] }): Promise<unknown>;
  onEvent(event: BoxEvent): void;
  onActivity(): void;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

export const DEFAULT_RPC_TIMEOUT_MS = 30_000;

/** One authenticated box-agent WebSocket: RPC in both directions, events, keep-alive. */
export class BoxConnection {
  private pending = new Map<string, Pending>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  lastFrameAt = Date.now();
  closed = false;
  helloDone = false;

  constructor(
    public readonly boxId: string,
    private transport: BoxTransport,
    private handlers: BoxConnectionHandlers,
    keepAlive = true,
  ) {
    if (keepAlive) {
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.lastFrameAt > 75_000) {
          log.warn(`box ${boxId} unresponsive, closing`);
          this.transport.close(4000, "timeout");
          return;
        }
        this.sendFrame({ kind: "ping" });
      }, 25_000);
      this.pingTimer.unref?.();
    }
  }

  private sendFrame(frame: BoxFrame) {
    if (this.closed) return;
    try {
      this.transport.send(JSON.stringify(frame));
    } catch (e) {
      log.warn(`send to box ${this.boxId} failed`, e);
    }
  }

  /** Feed one raw frame from the socket. */
  async receive(raw: string): Promise<void> {
    this.lastFrameAt = Date.now();
    this.handlers.onActivity();
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = BoxFrame.safeParse(data);
    if (!parsed.success) {
      log.debug(`invalid frame from box ${this.boxId}`);
      return;
    }
    const frame = parsed.data;
    switch (frame.kind) {
      case "ping":
        this.sendFrame({ kind: "pong" });
        return;
      case "pong":
        return;
      case "res": {
        const p = this.pending.get(frame.reqId);
        if (!p) return;
        this.pending.delete(frame.reqId);
        clearTimeout(p.timer);
        if (frame.ok) p.resolve(frame.result);
        else p.reject(new Error(frame.error ?? `Box-Fehler bei ${p.method}`));
        return;
      }
      case "evt":
        this.handlers.onEvent(frame.event);
        return;
      case "req":
        await this.handleRequest(frame.reqId, frame.method, frame.params);
        return;
    }
  }

  private async handleRequest(reqId: string, method: string, params: unknown) {
    try {
      if (method === "hello") {
        const p = CoreRpc.hello.params.parse(params);
        const result = await this.handlers.onHello(p);
        this.helloDone = true;
        this.sendFrame({ kind: "res", reqId, ok: true, result });
        return;
      }
      this.sendFrame({ kind: "res", reqId, ok: false, error: `Unknown method ${method}` });
    } catch (e) {
      this.sendFrame({ kind: "res", reqId, ok: false, error: errorMessage(e) });
    }
  }

  call<M extends BoxRpcMethod>(method: M, params: BoxRpcParams<M>, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<BoxRpcResult<M>> {
    if (this.closed) return Promise.reject(new Error("Box ist nicht verbunden."));
    const reqId = newId("run").replace("run_", "req_");
    return new Promise<BoxRpcResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Box antwortet nicht (${method}).`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(reqId, {
        method,
        timer,
        reject,
        resolve: (raw) => {
          const schema = BoxRpc[method].result;
          const r = schema.safeParse(raw);
          if (r.success) resolve(r.data as BoxRpcResult<M>);
          else reject(new Error(`Ungültige Box-Antwort für ${method}`));
        },
      });
      this.sendFrame({ kind: "req", reqId, method, params });
    });
  }

  /** Called when the socket closed. Rejects all pending calls. */
  dispose() {
    if (this.closed) return;
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Verbindung zur Box getrennt."));
      this.pending.delete(id);
    }
  }

  close(code = 1000, reason = "closing") {
    this.transport.close(code, reason);
    this.dispose();
  }
}
