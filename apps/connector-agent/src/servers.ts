import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { childEnv, redact, type ProcessSpec } from "./env.js";
import { errMsg, log } from "./log.js";
import { LineSplitter } from "./protocol.js";

export interface RegistryOptions {
  dataDir: string;
  /** How long a child may take to answer `initialize` (npx downloads included). */
  startTimeoutMs?: number;
}

interface Managed {
  id: string;
  spec: ProcessSpec;
  fingerprint: string;
  home: string;
  client: Client | null;
  connecting: Promise<Client> | null;
  /** Last stderr lines (secret values redacted), only used in start error messages. */
  stderrTail: string[];
}

const STDERR_LINES = 8;

function fingerprint(spec: ProcessSpec): string {
  const sorted = (o: Record<string, string>) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
  return createHash("sha256")
    .update(JSON.stringify([spec.command, spec.args, sorted(spec.env), sorted(spec.secretEnv)]))
    .digest("hex");
}

/** Error raised when a server id is not registered (core has to PUT it again, e.g. after a restart). */
export class UnknownServerError extends Error {
  constructor(id: string) {
    super(`Unbekannter Server: ${id}`);
    this.name = "UnknownServerError";
  }
}

/**
 * Stdio MCP servers of one person. Each runs as a child process with its own home under
 * DATA_DIR/servers/<id>; the agent is its only MCP client. Specs live in memory only, so secrets
 * never touch the disk: after a restart of the container core has to PUT them again.
 */
export class ServerRegistry {
  private servers = new Map<string, Managed>();
  private readonly startTimeoutMs: number;

  constructor(private readonly opts: RegistryOptions) {
    this.startTimeoutMs = opts.startTimeoutMs ?? 180_000;
  }

  homeFor(id: string): string {
    return path.join(this.opts.dataDir, "servers", id);
  }

  has(id: string): boolean {
    return this.servers.has(id);
  }

  ids(): string[] {
    return [...this.servers.keys()];
  }

  isRunning(id: string): boolean {
    return Boolean(this.servers.get(id)?.client);
  }

  /**
   * Register or replace a server and start it. An unchanged spec of a running server is kept
   * (unless `force`). Throws when the child does not come up; the spec stays registered so later
   * requests retry.
   */
  async put(id: string, spec: ProcessSpec, force = false): Promise<{ restarted: boolean }> {
    const fp = fingerprint(spec);
    const existing = this.servers.get(id);
    if (existing && existing.fingerprint === fp && !force && (existing.client || existing.connecting)) {
      await this.client(id);
      return { restarted: false };
    }
    if (existing) await this.stopChild(existing);
    const m: Managed = { id, spec, fingerprint: fp, home: this.homeFor(id), client: null, connecting: null, stderrTail: [] };
    this.servers.set(id, m);
    await this.client(id);
    return { restarted: true };
  }

  /** Stop and forget a server. Its home directory stays (sessions of a later PUT). */
  async delete(id: string): Promise<boolean> {
    const m = this.servers.get(id);
    if (!m) return false;
    this.servers.delete(id);
    await this.stopChild(m);
    log.info("server removed", { id });
    return true;
  }

  /** Connected MCP client of a server; (re)starts the child when it is not running. */
  async client(id: string): Promise<Client> {
    const m = this.servers.get(id);
    if (!m) throw new UnknownServerError(id);
    if (m.client) return m.client;
    if (!m.connecting) {
      m.connecting = this.startChild(m).finally(() => {
        m.connecting = null;
      });
    }
    return m.connecting;
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.servers.values()].map((m) => this.stopChild(m)));
  }

  private async startChild(m: Managed): Promise<Client> {
    await mkdir(m.home, { recursive: true });
    m.stderrTail = [];
    const transport = new StdioClientTransport({
      command: m.spec.command,
      args: m.spec.args,
      env: childEnv(m.spec, m.home, this.opts.dataDir),
      cwd: m.home,
      stderr: "pipe",
    });
    const splitter = new LineSplitter((line) => {
      const clean = redact(line, m.spec.secretEnv).slice(0, 500);
      if (!clean.trim()) return;
      m.stderrTail.push(clean);
      if (m.stderrTail.length > STDERR_LINES) m.stderrTail.shift();
      log.debug("server stderr", { id: m.id, line: clean });
    });
    transport.stderr?.on("data", (chunk: Buffer) => splitter.push(chunk.toString("utf8")));

    // No elicitation/sampling capabilities: core's MCP requests are stateless, so a child cannot
    // ask the person anything mid-call. Servers that need it have to fail with a clear message.
    const client = new Client({ name: "bibubots-connector", version: "0.1.0" }, { capabilities: {} });
    client.onclose = () => {
      if (m.client === client) {
        m.client = null;
        log.warn("server exited", { id: m.id });
      }
    };
    client.onerror = (e) => log.debug("server transport error", { id: m.id, error: redact(errMsg(e), m.spec.secretEnv) });
    try {
      await client.connect(transport, { timeout: this.startTimeoutMs });
    } catch (e) {
      await client.close().catch(() => {});
      const tail = m.stderrTail.slice(-4).join(" | ");
      const reason = redact(errMsg(e), m.spec.secretEnv);
      log.warn("server start failed", { id: m.id, error: reason });
      throw new Error(`Der Server „${m.id}“ ließ sich nicht starten: ${reason}${tail ? ` (${tail})` : ""}`);
    }
    // A server deleted or replaced while it was starting must not stay alive.
    if (this.servers.get(m.id) !== m) {
      await client.close().catch(() => {});
      throw new UnknownServerError(m.id);
    }
    m.client = client;
    log.info("server started", { id: m.id, pid: transport.pid });
    return client;
  }

  private async stopChild(m: Managed): Promise<void> {
    const pending = m.connecting;
    const client = m.client;
    m.client = null;
    if (client) await client.close().catch(() => {});
    if (pending) {
      const c = await pending.catch(() => null);
      if (c) await c.close().catch(() => {});
    }
  }
}
