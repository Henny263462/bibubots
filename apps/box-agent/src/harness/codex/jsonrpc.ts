import type { Readable, Writable } from "node:stream";

/**
 * Minimal JSON-RPC 2.0 peer over newline-delimited JSON streams (as spoken by `codex app-server`).
 * Codex omits the "jsonrpc" field on the wire; we accept both and do not send it.
 */
export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export class JsonRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

export type ServerRequestHandler = (method: string, params: unknown) => Promise<unknown>;
export type NotificationHandler = (method: string, params: unknown) => void;

export class JsonRpcPeer {
  private nextId = 1;
  private pending = new Map<number | string, { resolve: (v: unknown) => void; reject: (e: unknown) => void; method: string }>();
  private buf = "";
  private closed = false;

  constructor(
    private readonly input: Readable,
    private readonly output: Writable,
    private readonly onRequest: ServerRequestHandler,
    private readonly onNotification: NotificationHandler,
  ) {
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => this.onData(chunk));
    input.on("end", () => this.close(new Error("stream ended")));
    input.on("error", (e) => this.close(e));
  }

  request<T = unknown>(method: string, params?: unknown, timeoutMs = 0): Promise<T> {
    if (this.closed) return Promise.reject(new Error("connection closed"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`timeout calling ${method}`));
        }, timeoutMs);
      }
      this.pending.set(id, {
        method,
        resolve: (v) => {
          if (timer) clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          if (timer) clearTimeout(timer);
          reject(e);
        },
      });
      this.write({ id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  notify(method: string, params?: unknown): void {
    this.write({ method, ...(params === undefined ? {} : { params }) });
  }

  close(error: unknown = new Error("connection closed")): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private write(msg: Record<string, unknown>): void {
    if (this.closed) return;
    this.output.write(`${JSON.stringify(msg)}\n`);
  }

  private onData(chunk: string): void {
    this.buf += chunk;
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (line) this.onLine(line);
    }
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return; // ignore non-JSON log noise
    }
    const hasId = msg.id !== undefined && msg.id !== null;
    if (typeof msg.method === "string") {
      if (hasId) {
        const id = msg.id as number | string;
        this.onRequest(msg.method, msg.params)
          .then((result) => this.write({ id, result: result ?? {} }))
          .catch((e: unknown) => {
            const err = e instanceof JsonRpcError ? e : new JsonRpcError(-32603, e instanceof Error ? e.message : String(e));
            this.write({ id, error: { code: err.code, message: err.message, ...(err.data !== undefined ? { data: err.data } : {}) } });
          });
      } else {
        this.onNotification(msg.method, msg.params);
      }
      return;
    }
    if (hasId) {
      const p = this.pending.get(msg.id as number | string);
      if (!p) return;
      this.pending.delete(msg.id as number | string);
      if (msg.error) {
        const e = msg.error as RpcError;
        p.reject(new JsonRpcError(e.code, `${p.method}: ${e.message}`, e.data));
      } else p.resolve(msg.result);
    }
  }
}
