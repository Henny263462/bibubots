import type { BoxEvent, BoxRpcMethod, BoxRpcParams, BoxRpcResult } from "@bibubots/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Core } from "../core.js";
import { boxes, users } from "../db/schema.js";
import { hmac, newId, randomToken, sha256 } from "../ids.js";
import type { BotRow, BoxRow } from "../services/serialize.js";
import { deferred, errorMessage, HttpError, logger, type Deferred } from "../util.js";
import { BoxConnection, DEFAULT_RPC_TIMEOUT_MS, type BoxTransport } from "./connection.js";
import { DockerRuntime } from "./docker.js";

const log = logger("boxes");

export interface BoxRef {
  boxId: string;
  userId: string;
  botId: string | null;
}

type EventHandler = (box: BoxRef, event: BoxEvent) => void;
type StateHandler = (box: BoxRef, online: boolean) => void;

/** Box lifecycle (docker | external), box WebSocket connections and typed RPC. */
export class BoxManager {
  private conns = new Map<string, BoxConnection>();
  private refs = new Map<string, BoxRef>();
  private onlineWaiters = new Map<string, Deferred<void>[]>();
  private eventHandlers = new Set<EventHandler>();
  private stateHandlers = new Set<StateHandler>();
  private starting = new Map<string, Promise<void>>();
  readonly docker: DockerRuntime | null;

  constructor(private core: Core) {
    this.docker = core.config.boxRuntime === "docker" ? new DockerRuntime(core.config) : null;
  }

  onEvent(fn: EventHandler) {
    this.eventHandlers.add(fn);
    return () => this.eventHandlers.delete(fn);
  }

  onState(fn: StateHandler) {
    this.stateHandlers.add(fn);
    return () => this.stateHandlers.delete(fn);
  }

  /** Deterministic dev token for BOX_RUNTIME=external (stable across restarts). */
  externalToken(boxId: string) {
    return `bbx_${hmac(this.core.config.authSecret, `box:${boxId}`)}`;
  }

  /** Box row for a user (botId null) or an isolated / per-bot box. Creates the row if missing. */
  async boxRow(userId: string, botId: string | null): Promise<BoxRow> {
    const where = botId ? and(eq(boxes.userId, userId), eq(boxes.botId, botId)) : and(eq(boxes.userId, userId), isNull(boxes.botId));
    const [row] = await this.core.db.select().from(boxes).where(where);
    if (row) return row;
    const id = newId("box");
    const tokenHash = this.core.config.boxRuntime === "external" ? sha256(this.externalToken(id)) : null;
    const [created] = await this.core.db.insert(boxes).values({ id, userId, botId, status: "offline", tokenHash }).returning();
    return created!;
  }

  /** Which box serves a bot: isolated bots and boxMode per_bot get their own box. */
  async boxForBot(bot: Pick<BotRow, "id" | "userId" | "isolated">): Promise<BoxRow> {
    const settings = await this.core.settings.instance();
    const own = bot.isolated || settings.boxMode === "per_bot";
    return this.boxRow(bot.userId, own ? bot.id : null);
  }

  isOnline(boxId: string): boolean {
    const c = this.conns.get(boxId);
    return Boolean(c && !c.closed && c.helloDone);
  }

  connection(boxId: string): BoxConnection | undefined {
    return this.conns.get(boxId);
  }

  /** Make sure the box runs (docker) and wait until it said hello. */
  async ensureOnline(box: BoxRow, waitMs = 45_000): Promise<void> {
    if (this.isOnline(box.id)) return;
    if (this.docker) {
      let p = this.starting.get(box.id);
      if (!p) {
        p = this.startContainer(box).finally(() => this.starting.delete(box.id));
        this.starting.set(box.id, p);
      }
      await p;
    }
    if (this.isOnline(box.id)) return;
    if (waitMs <= 0) throw new HttpError(503, "Die Box ist nicht erreichbar.");
    await this.waitOnline(box.id, waitMs);
  }

  private async startContainer(box: BoxRow) {
    const docker = this.docker!;
    try {
      await docker.ensureNetwork(box.id);
      const existing = await docker.exists(box.id);
      // A newer box image replaces the container on the next start (the home volume stays).
      if (existing?.outdated) log.info(`box ${box.id}: new image, recreating container`);
      if (existing && existing.isolated && box.tokenHash && !existing.outdated) {
        if (!existing.running) await docker.start(box.id);
        await this.setStatus(box.id, "starting");
        return;
      }
      // Unknown token or old shared network: recreate (the home volume stays).
      if (existing) await docker.remove(box.id, { keepNetwork: true });
      const token = `bbx_${randomToken(32)}`;
      await this.core.db.update(boxes).set({ tokenHash: sha256(token), status: "starting" }).where(eq(boxes.id, box.id));
      const containerId = await docker.create({ boxId: box.id, userId: box.userId, botId: box.botId, token });
      await this.core.db.update(boxes).set({ containerId }).where(eq(boxes.id, box.id));
    } catch (e) {
      await this.setStatus(box.id, "error");
      log.error(`starting box ${box.id} failed`, e);
      throw new HttpError(503, `Die Box konnte nicht gestartet werden: ${errorMessage(e)}`);
    }
  }

  waitOnline(boxId: string, ms: number): Promise<void> {
    if (this.isOnline(boxId)) return Promise.resolve();
    const d = deferred<void>();
    const list = this.onlineWaiters.get(boxId) ?? [];
    list.push(d);
    this.onlineWaiters.set(boxId, list);
    const timer = setTimeout(() => d.reject(new HttpError(503, "Die Box ist nicht erreichbar.")), ms);
    timer.unref?.();
    return d.promise.finally(() => clearTimeout(timer));
  }

  private async setStatus(boxId: string, status: "starting" | "online" | "offline" | "error") {
    await this.core.db.update(boxes).set({ status }).where(eq(boxes.id, boxId));
  }

  /** Authenticate a box WebSocket by its bearer token. */
  async authenticate(token: string): Promise<BoxRow | null> {
    if (!token) return null;
    const [row] = await this.core.db.select().from(boxes).where(eq(boxes.tokenHash, sha256(token)));
    return row ?? null;
  }

  /** Attach a freshly opened socket. Replaces an older connection of the same box. */
  attach(box: BoxRow, transport: BoxTransport, keepAlive = true): BoxConnection {
    const old = this.conns.get(box.id);
    if (old) {
      old.close(4001, "replaced");
      this.conns.delete(box.id);
    }
    const ref: BoxRef = { boxId: box.id, userId: box.userId, botId: box.botId };
    this.refs.set(box.id, ref);
    let lastSeenWrite = 0;
    const conn: BoxConnection = new BoxConnection(
      box.id,
      transport,
      {
        onHello: async (p) => {
          if (p.boxId && p.boxId !== box.id) throw new Error("BOX_ID passt nicht zum Token.");
          await this.core.db
            .update(boxes)
            .set({ status: "online", version: p.version, info: { harnesses: p.harnesses }, lastSeenAt: new Date() })
            .where(eq(boxes.id, box.id));
          // Mark online right after the response is sent.
          queueMicrotask(() => this.markOnline(ref));
          return { userId: box.userId, botId: box.botId, mcpUrl: `${this.core.config.coreInternalUrl}/mcp` };
        },
        onEvent: (evt) => {
          for (const h of this.eventHandlers) {
            try {
              h(ref, evt);
            } catch (e) {
              log.error("box event handler failed", e);
            }
          }
        },
        onActivity: () => {
          const now = Date.now();
          if (now - lastSeenWrite > 30_000) {
            lastSeenWrite = now;
            void this.core.db.update(boxes).set({ lastSeenAt: new Date() }).where(eq(boxes.id, box.id)).catch(() => {});
          }
        },
      },
      keepAlive,
    );
    this.conns.set(box.id, conn);
    return conn;
  }

  private markOnline(ref: BoxRef) {
    log.info(`box ${ref.boxId} online (user ${ref.userId})`);
    for (const w of this.onlineWaiters.get(ref.boxId) ?? []) w.resolve();
    this.onlineWaiters.delete(ref.boxId);
    for (const h of this.stateHandlers) {
      try {
        h(ref, true);
      } catch (e) {
        log.error("box state handler failed", e);
      }
    }
  }

  /** Socket closed. */
  detach(boxId: string, conn: BoxConnection) {
    conn.dispose();
    if (this.conns.get(boxId) !== conn) return;
    this.conns.delete(boxId);
    void this.setStatus(boxId, "offline").catch(() => {});
    const ref = this.refs.get(boxId);
    log.info(`box ${boxId} offline`);
    if (ref) for (const h of this.stateHandlers) h(ref, false);
  }

  /** Typed RPC to a box. Throws a German HttpError if the box is offline. */
  async call<M extends BoxRpcMethod>(boxId: string, method: M, params: BoxRpcParams<M>, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<BoxRpcResult<M>> {
    const conn = this.conns.get(boxId);
    if (!conn || conn.closed) throw new HttpError(503, "Die Box ist nicht verbunden.");
    try {
      return await conn.call(method, params, timeoutMs);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(502, errorMessage(e));
    }
  }

  /** Call the box serving a bot, starting it if needed. */
  async callForBot<M extends BoxRpcMethod>(
    bot: Pick<BotRow, "id" | "userId" | "isolated">,
    method: M,
    params: BoxRpcParams<M>,
    timeoutMs?: number,
  ): Promise<BoxRpcResult<M>> {
    const box = await this.boxForBot(bot);
    await this.ensureOnline(box, 30_000);
    return this.call(box.id, method, params, timeoutMs);
  }

  /** Call the user's own box (harness logins, drafts). */
  async callForUser<M extends BoxRpcMethod>(userId: string, method: M, params: BoxRpcParams<M>, timeoutMs?: number, waitMs = 30_000): Promise<BoxRpcResult<M>> {
    const box = await this.boxRow(userId, null);
    await this.ensureOnline(box, waitMs);
    return this.call(box.id, method, params, timeoutMs);
  }

  /** Startup: external runtime logs one dev token per user; docker runtime restarts known boxes. */
  async startup() {
    const allUsers = await this.core.db.select({ id: users.id, email: users.email }).from(users);
    await this.core.db.update(boxes).set({ status: "offline" });
    if (this.core.config.boxRuntime === "external") {
      for (const u of allUsers) {
        const box = await this.boxRow(u.id, null);
        const token = this.externalToken(box.id);
        if (box.tokenHash !== sha256(token)) await this.core.db.update(boxes).set({ tokenHash: sha256(token) }).where(eq(boxes.id, box.id));
        log.info(`external box for ${u.email}: BOX_ID=${box.id} BOX_TOKEN=${token}`);
      }
      return;
    }
    const rows = await this.core.db.select().from(boxes);
    for (const row of rows) {
      void this.ensureOnline(row, 0).catch(() => {});
    }
  }

  /** For BOX_RUNTIME=external: the dev token of a box (admin status). */
  devToken(boxId: string): string | undefined {
    return this.core.config.boxRuntime === "external" ? this.externalToken(boxId) : undefined;
  }

  /** Remove all boxes of a user (user deleted). Keeps the home volume. */
  async removeUserBoxes(userId: string) {
    const rows = await this.core.db.select().from(boxes).where(eq(boxes.userId, userId));
    for (const r of rows) {
      this.conns.get(r.id)?.close(4002, "user removed");
      if (this.docker) await this.docker.remove(r.id);
    }
  }

  /** Host where the box's websockify ports are reachable from core. */
  vncHost(boxId: string): string {
    return this.docker ? this.docker.hostFor(boxId) : this.core.config.externalBoxHost;
  }

  onlineBoxIds(): string[] {
    return [...this.conns.keys()].filter((id) => this.isOnline(id));
  }

  closeAll() {
    for (const c of this.conns.values()) c.close(1001, "core shutdown");
    this.conns.clear();
  }
}
