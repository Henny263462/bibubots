import {
  ServerEvent,
  type AttachmentInfo,
  type ClientEvent,
  type RouteBody,
  type RouteKey,
  type RouteOutput,
  type RouteParams,
  type RouteQuery,
} from "@bibubots/shared";

export interface ApiClientOptions {
  /** Origin of the BibuBots server, e.g. "https://bibu.example.com". Empty string = same origin (web). */
  baseUrl: string;
  /** Bearer token for mobile/desktop. Web uses the session cookie instead. */
  getToken?: () => string | null | Promise<string | null>;
  fetch?: typeof fetch;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type CallArgs<K extends RouteKey> = (keyof RouteParams<K> extends never ? { params?: undefined } : { params: RouteParams<K> }) &
  (RouteQuery<K> extends undefined ? { query?: undefined } : { query?: RouteQuery<K> }) &
  (RouteBody<K> extends undefined ? { body?: undefined } : { body: RouteBody<K> });

const fillPath = (path: string, params?: Record<string, string>) =>
  path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params?.[name];
    if (value === undefined) throw new Error(`Missing path param :${name}`);
    return encodeURIComponent(value);
  });

export function createApiClient(opts: ApiClientOptions) {
  const doFetch = opts.fetch ?? fetch.bind(globalThis);

  async function headers(json: boolean): Promise<Record<string, string>> {
    const h: Record<string, string> = {};
    if (json) h["content-type"] = "application/json";
    const token = await opts.getToken?.();
    if (token) h.authorization = `Bearer ${token}`;
    return h;
  }

  async function handle<T>(res: Response): Promise<T> {
    const text = await res.text();
    const data: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) {
      const msg =
        (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
          ? (data as { error: string }).error
          : res.statusText) || `HTTP ${res.status}`;
      throw new ApiError(res.status, msg, data);
    }
    return data as T;
  }

  async function call<K extends RouteKey>(key: K, ...[args]: {} extends CallArgs<K> ? [CallArgs<K>?] : [CallArgs<K>]): Promise<RouteOutput<K>> {
    const space = key.indexOf(" ");
    const method = key.slice(0, space);
    const a = (args ?? {}) as { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown };
    let url = opts.baseUrl + fillPath(key.slice(space + 1), a.params);
    if (a.query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(a.query)) if (v !== undefined && v !== null) qs.set(k, String(v));
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const res = await doFetch(url, {
      method,
      headers: await headers(a.body !== undefined),
      body: a.body !== undefined ? JSON.stringify(a.body) : undefined,
      credentials: "include",
    });
    return handle<RouteOutput<K>>(res);
  }

  /**
   * Upload a file. `file` is a Blob/File (web) or a FormData-compatible RN object `{ uri, name, type }`.
   * With `onProgress` (0..1) the upload uses XMLHttpRequest, which reports upload progress.
   */
  async function upload(
    file: Blob | { uri: string; name: string; type: string },
    name?: string,
    uploadOpts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ): Promise<AttachmentInfo> {
    const form = new FormData();
    if (typeof Blob !== "undefined" && file instanceof Blob) form.append("file", file, name ?? (file as File).name ?? "file");
    else form.append("file", file as unknown as Blob);
    const hdrs = await headers(false);
    const url = `${opts.baseUrl}/api/attachments`;

    if (uploadOpts.onProgress && typeof XMLHttpRequest !== "undefined") {
      const onProgress = uploadOpts.onProgress;
      return new Promise<AttachmentInfo>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.withCredentials = true;
        for (const [k, v] of Object.entries(hdrs)) xhr.setRequestHeader(k, v);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
        };
        xhr.onload = () => {
          let body: unknown = null;
          try {
            body = JSON.parse(xhr.responseText);
          } catch {
            /* not JSON */
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress(1);
            resolve(body as AttachmentInfo);
          } else {
            const msg = (body as { error?: string } | null)?.error ?? `HTTP ${xhr.status}`;
            reject(new ApiError(xhr.status, msg, body));
          }
        };
        xhr.onerror = () => reject(new ApiError(0, "Netzwerkfehler beim Hochladen", null));
        xhr.onabort = () => reject(new ApiError(0, "Hochladen abgebrochen", null));
        uploadOpts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
        xhr.send(form);
      });
    }

    const res = await doFetch(url, { method: "POST", headers: hdrs, body: form, credentials: "include", signal: uploadOpts.signal });
    return handle<AttachmentInfo>(res);
  }

  const attachmentUrl = (id: string) => `${opts.baseUrl}/api/attachments/${encodeURIComponent(id)}`;

  return { call, upload, attachmentUrl, baseUrl: opts.baseUrl };
}
export type ApiClient = ReturnType<typeof createApiClient>;

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---------------- Realtime ----------------

export type SocketState = "connecting" | "open" | "closed";

export interface SocketOptions {
  /** ws(s):// URL of /api/ws, or a function building it (to add ?token=). */
  url: string | (() => string | Promise<string>);
  onEvent: (event: ServerEvent) => void;
  onState?: (state: SocketState) => void;
  /** Validate frames with zod (default: true in development). */
  validate?: boolean;
  WebSocketImpl?: typeof WebSocket;
}

/** Reconnecting WebSocket with exponential backoff and keep-alive pings (Cloudflare tunnel friendly). */
export function createSocket(opts: SocketOptions) {
  const WS = opts.WebSocketImpl ?? WebSocket;
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let attempt = 0;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const setState = (s: SocketState) => opts.onState?.(s);

  async function connect() {
    if (closedByUser) return;
    setState("connecting");
    const url = typeof opts.url === "function" ? await opts.url() : opts.url;
    const sock = new WS(url);
    ws = sock;
    sock.onopen = () => {
      attempt = 0;
      setState("open");
      pingTimer = setInterval(() => send({ type: "ping" }), 25_000);
    };
    sock.onmessage = (ev) => {
      let data: unknown;
      try {
        data = JSON.parse(typeof ev.data === "string" ? ev.data : "");
      } catch {
        return;
      }
      if (opts.validate) {
        const parsed = ServerEvent.safeParse(data);
        if (!parsed.success) return;
        opts.onEvent(parsed.data);
      } else {
        opts.onEvent(data as ServerEvent);
      }
    };
    sock.onclose = () => {
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = null;
      ws = null;
      setState("closed");
      if (closedByUser) return;
      const delay = Math.min(15_000, 500 * 2 ** attempt) + Math.random() * 300;
      attempt++;
      retryTimer = setTimeout(connect, delay);
    };
    sock.onerror = () => sock.close();
  }

  function send(event: ClientEvent) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(event));
  }

  void connect();

  return {
    send,
    /** Force an immediate reconnect (e.g. app returned to foreground). */
    reconnect() {
      if (retryTimer) clearTimeout(retryTimer);
      attempt = 0;
      if (ws) ws.close();
      else void connect();
    },
    close() {
      closedByUser = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    },
  };
}
export type Socket = ReturnType<typeof createSocket>;
