import type { ConnectorEndpoint, ConnectorRuntime } from "../box/connectors.js";
import { errorMessage, HttpError } from "../util.js";

/**
 * Typed client for the connector-agent HTTP API (apps/connector-agent). Every call goes through
 * ConnectorRuntime.ensure, so the person's connector container is started on demand.
 * Secrets (secretEnv, login input) are only ever sent in request bodies, never logged here.
 */

/** A stdio process the connector runs: an MCP server or a login command. */
export interface ConnectorProcessSpec {
  command: string;
  args: string[];
  /** Plain settings, e.g. PROTON_PROFILE. */
  env: Record<string, string>;
  /** Credentials (API keys…); passed to the child only. */
  secretEnv: Record<string, string>;
}

export type ConnectorLoginState = "running" | "input" | "done" | "error" | "cancelled";

export interface ConnectorLogin {
  loginId: string;
  state: ConnectorLoginState;
  /** German question while state is "input". */
  prompt: string | null;
  /** Mask the answer field. */
  secret: boolean;
  error: string | null;
  /** Account name to show after "done", e.g. the mail address. */
  label: string | null;
}

/** The server id is not registered in the connector (e.g. after a container restart): PUT it again. */
export class ConnectorUnknownServerError extends HttpError {
  constructor(readonly serverId: string) {
    super(409, "Der Erweiterungs-Server läuft nicht und muss neu gestartet werden.");
    this.name = "ConnectorUnknownServerError";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  timeoutMs?: number;
}

const enc = encodeURIComponent;

export class ConnectorClient {
  constructor(private runtime: ConnectorRuntime) {}

  /** (Re)start a stdio MCP server. An unchanged spec of a running server is kept unless `restart`. */
  async putServer(userId: string, serverId: string, spec: ConnectorProcessSpec, opts: { restart?: boolean } = {}): Promise<{ restarted: boolean }> {
    const res = await this.request<{ ok: true; restarted: boolean }>(userId, `/servers/${enc(serverId)}${opts.restart ? "?restart=1" : ""}`, {
      method: "PUT",
      body: spec,
      // npx may download the server package on first start.
      timeoutMs: 200_000,
    });
    return { restarted: res.restarted };
  }

  /** Stop and forget a server (its home directory and sessions stay in the volume). */
  async deleteServer(userId: string, serverId: string): Promise<boolean> {
    const res = await this.request<{ ok: true; removed: boolean }>(userId, `/servers/${enc(serverId)}`, { method: "DELETE" });
    return res.removed;
  }

  /**
   * Streamable HTTP endpoint for core's MCP client (stateless, JSON responses, POST only).
   * A 404 with {"error":"unknown_server"} from it means: putServer again, then retry.
   */
  async mcpUrl(userId: string, serverId: string): Promise<{ url: string; headers: Record<string, string> }> {
    const ep = await this.runtime.ensure(userId);
    return { url: `${ep.baseUrl}/servers/${enc(serverId)}/mcp`, headers: { authorization: `Bearer ${ep.token}` } };
  }

  /**
   * Start an interactive login command (JSON-lines protocol). `serverId` runs it in that server's
   * home, so the session it writes is the one the server uses.
   */
  async startLogin(userId: string, spec: ConnectorProcessSpec & { serverId?: string }): Promise<ConnectorLogin> {
    return this.request<ConnectorLogin>(userId, "/logins", { method: "POST", body: spec });
  }

  /**
   * Current state of a login. With `waitMs` (≤ 25 s) the call long-polls until state or prompt
   * differ from `known` (pass the last view you got).
   */
  async getLogin(userId: string, loginId: string, opts: { waitMs?: number; known?: Pick<ConnectorLogin, "state" | "prompt"> } = {}): Promise<ConnectorLogin> {
    const q = new URLSearchParams();
    if (opts.waitMs) q.set("wait", String(Math.min(opts.waitMs, 25_000)));
    if (opts.known) {
      q.set("state", opts.known.state);
      if (opts.known.prompt) q.set("prompt", opts.known.prompt);
    }
    const qs = q.toString();
    return this.request<ConnectorLogin>(userId, `/logins/${enc(loginId)}${qs ? `?${qs}` : ""}`, { timeoutMs: (opts.waitMs ?? 0) + 15_000 });
  }

  /** Answer the pending question (text goes only to the login process's stdin). */
  async loginInput(userId: string, loginId: string, text: string): Promise<ConnectorLogin> {
    return this.request<ConnectorLogin>(userId, `/logins/${enc(loginId)}/input`, { method: "POST", body: { text } });
  }

  async cancelLogin(userId: string, loginId: string): Promise<void> {
    await this.request<{ ok: true }>(userId, `/logins/${enc(loginId)}/cancel`, { method: "POST" });
  }

  private async request<T>(userId: string, path: string, opts: RequestOptions = {}): Promise<T> {
    let ep = await this.runtime.ensure(userId);
    let res: Response;
    try {
      res = await this.fetchOnce(ep, path, opts);
    } catch (e) {
      this.runtime.invalidate(userId);
      // A timeout may have reached the connector already: never repeat it (logins, inputs).
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new HttpError(503, "Der Connector antwortet nicht (Zeitüberschreitung).");
      }
      // Connector gone (restarted, removed): check it again once and retry.
      ep = await this.runtime.ensure(userId);
      try {
        res = await this.fetchOnce(ep, path, opts);
      } catch (e2) {
        throw new HttpError(503, `Der Connector ist nicht erreichbar: ${errorMessage(e2 ?? e)}`);
      }
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      // empty or not JSON
    }
    if (res.ok) return data as T;
    const err = (data && typeof data === "object" ? (data as { error?: unknown }).error : null) ?? null;
    if (res.status === 404 && err === "unknown_server") {
      throw new ConnectorUnknownServerError(decodeURIComponent(path.split("/")[2] ?? ""));
    }
    if (res.status === 401) this.runtime.invalidate(userId);
    const message = typeof err === "string" && err ? err : `Connector-Fehler (HTTP ${res.status}).`;
    const status = ([400, 404, 409, 413, 502] as const).find((s) => s === res.status) ?? 502;
    throw new HttpError(status, message);
  }

  private fetchOnce(ep: ConnectorEndpoint, path: string, opts: RequestOptions): Promise<Response> {
    return fetch(`${ep.baseUrl}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        authorization: `Bearer ${ep.token}`,
        ...(opts.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
  }
}
