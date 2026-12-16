import { and, eq } from "drizzle-orm";
import type { BoxConnection } from "../box/connection.js";
import type { Core } from "../core.js";
import { screens } from "../db/schema.js";
import { newId } from "../ids.js";
import { deferred, HttpError, logger, notFound, type Deferred } from "../util.js";
import * as lease from "./lease.js";
import { toScreen, type BotRow, type ScreenRow, type TaskRow } from "./serialize.js";

const log = logger("screens");

export interface Holder {
  kind: "session" | "task";
  id: string;
}

const REQUEST_WAIT_MS = 40_000;

/** Bot screens: records, exclusive lease for computer use, human takeover, extra screens. */
export class ScreenService {
  private chains = new Map<string, Promise<unknown>>();
  private grantWaiters = new Map<string, Deferred<void>[]>();
  /** Screens ensured on the current box connection (box restarts lose displays). */
  private ensured = new WeakMap<BoxConnection, Set<string>>();

  constructor(private core: Core) {}

  private serial<T>(screenId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(screenId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.chains.set(
      screenId,
      next.catch(() => {}),
    );
    return next;
  }

  async rowsForBot(botId: string): Promise<ScreenRow[]> {
    return this.core.db.select().from(screens).where(eq(screens.botId, botId));
  }

  async get(userId: string, id: string): Promise<ScreenRow> {
    const [row] = await this.core.db.select().from(screens).where(and(eq(screens.id, id), eq(screens.userId, userId)));
    if (!row) throw notFound("Bildschirm");
    return row;
  }

  /** Main screen of a bot, created lazily via box `screen.ensure`. */
  async ensureMain(bot: BotRow): Promise<ScreenRow> {
    const box = await this.core.boxes.boxForBot(bot);
    const existing = (await this.rowsForBot(bot.id)).find((s) => s.kind === "main");
    const conn = this.core.boxes.connection(box.id);
    const ensuredSet = conn ? (this.ensured.get(conn) ?? new Set<string>()) : undefined;
    if (existing && existing.boxId === box.id && (!conn || ensuredSet?.has(existing.id))) return existing;
    if (!this.core.boxes.isOnline(box.id)) {
      if (existing) return existing;
      throw new HttpError(503, "Die Box ist nicht verbunden.");
    }
    const info = await this.core.boxes.call(box.id, "screen.ensure", { botId: bot.id, kind: "main" });
    let row: ScreenRow;
    if (existing) {
      const [u] = await this.core.db
        .update(screens)
        .set({ boxId: box.id, display: info.display, vncPort: info.vncPort, cdpPort: info.cdpPort })
        .where(eq(screens.id, existing.id))
        .returning();
      row = u!;
    } else {
      const [c] = await this.core.db
        .insert(screens)
        .values({
          id: newId("scr"),
          userId: bot.userId,
          boxId: box.id,
          botId: bot.id,
          display: info.display,
          kind: "main",
          vncPort: info.vncPort,
          cdpPort: info.cdpPort,
          state: lease.emptyLease(),
        })
        .returning();
      row = c!;
      this.core.hub.publish(bot.userId, { type: "screen.updated", screen: toScreen(row) });
    }
    if (conn) {
      const set = ensuredSet ?? new Set<string>();
      set.add(row.id);
      this.ensured.set(conn, set);
    }
    return row;
  }

  async list(userId: string, bot: BotRow) {
    let rows = await this.rowsForBot(bot.id);
    if (!rows.some((r) => r.kind === "main")) {
      try {
        await this.ensureMain(bot);
        rows = await this.rowsForBot(bot.id);
      } catch {
        // box offline: no screen yet
      }
    }
    return rows.filter((r) => r.userId === userId).map(toScreen);
  }

  /** Apply a lease transition, persist, broadcast and react to its events. */
  private mutate(screenId: string, fn: (s: lease.LeaseState, row: ScreenRow) => lease.LeaseResult): Promise<{ row: ScreenRow; events: lease.LeaseEvent[] }> {
    return this.serial(screenId, async () => {
      const [row] = await this.core.db.select().from(screens).where(eq(screens.id, screenId));
      if (!row) throw notFound("Bildschirm");
      const res = fn(row.state as lease.LeaseState, row);
      const [updated] = await this.core.db.update(screens).set({ state: res.state }).where(eq(screens.id, screenId)).returning();
      const next = updated ?? row;
      if (res.events.length || JSON.stringify(row.state) !== JSON.stringify(res.state)) {
        this.core.hub.publish(next.userId, { type: "screen.updated", screen: toScreen(next) });
      }
      await this.handleEvents(next, res.events);
      return { row: next, events: res.events };
    });
  }

  private async describeHolder(h: { kind: string; id: string | null }): Promise<string> {
    if (h.kind === "session") return "dein Haupt-Chat";
    if (h.kind === "human") return "der Mensch (Live-Ansicht)";
    if (h.kind === "task" && h.id) {
      const t = await this.core.tasks.byId(h.id);
      return t ? `Auftrag „${t.title}“ (${t.id})` : `Auftrag ${h.id}`;
    }
    return "niemand";
  }

  private async handleEvents(row: ScreenRow, events: lease.LeaseEvent[]) {
    for (const ev of events) {
      if (ev.type === "granted") {
        for (const w of this.grantWaiters.get(ev.to.id) ?? []) w.resolve();
        this.grantWaiters.delete(ev.to.id);
        if (ev.to.kind === "task") void this.notifyTask(ev.to.id, "Der Bildschirm gehört jetzt dir. Du kannst mit computer_* weitermachen.");
      } else if (ev.type === "conflict" && ev.requester.kind === "task") {
        const bot = await this.core.bots.byId(row.botId);
        if (!bot) continue;
        const who = await this.describeHolder(ev.requester);
        const holder = await this.describeHolder(ev.holder);
        await this.core.orchestrator.systemInput(
          bot.userId,
          bot.id,
          `Bildschirm-Konflikt: ${who} möchte deinen Bildschirm (Grund: ${ev.requester.reason || "–"}). Gerade hat ihn ${holder}. ` +
            `Entscheide in 30 Sekunden: screen_assign (taskId ${ev.requester.id}) = sofort übergeben (der aktuelle Halter pausiert), ` +
            `screen_queue = warten lassen, screen_open_extra = Zusatzbildschirm öffnen. Ohne Entscheidung wartet der Auftrag.`,
        );
      } else if (ev.type === "paused" && ev.holder.kind === "task" && ev.holder.id) {
        void this.notifyTask(ev.holder.id, "Pause: Du hast den Bildschirm gerade nicht mehr. Warte, bis er wieder frei ist (screen_request).");
      }
    }
  }

  private async notifyTask(taskId: string, text: string) {
    for (const run of this.core.orchestrator.runs.values()) {
      if (run.taskId === taskId && !run.ended && run.harness.supportsSteer) {
        await this.core.boxes.call(run.boxId, "turn.steer", { runId: run.runId, text }).catch(() => {});
      }
    }
  }

  /** screen_request: grant immediately, or wait up to ~40 s (covers the 30 s decision window). */
  async request(bot: BotRow, holder: Holder, reason: string): Promise<{ result: "granted" | "queued" | "conflict"; screen: ScreenRow; position?: number }> {
    const owned = await this.screenHeldBy(bot.id, holder.id);
    if (owned) {
      await this.mutate(owned.id, (s) => ({ state: lease.activity(s), events: [] }));
      return { result: "granted", screen: owned };
    }
    const main = await this.ensureMain(bot);
    let outcome = "conflict" as "granted" | "queued" | "conflict";
    await this.mutate(main.id, (s) => {
      const r = lease.request(s, { ...holder, reason });
      outcome = r.result;
      return r;
    });
    if (outcome === "granted") return { result: "granted", screen: (await this.screenHeldBy(bot.id, holder.id)) ?? main };
    const d = deferred<void>();
    const list = this.grantWaiters.get(holder.id) ?? [];
    list.push(d);
    this.grantWaiters.set(holder.id, list);
    const timer = setTimeout(() => d.reject(new Error("timeout")), REQUEST_WAIT_MS);
    timer.unref?.();
    try {
      await d.promise;
      clearTimeout(timer);
      return { result: "granted", screen: (await this.screenHeldBy(bot.id, holder.id)) ?? main };
    } catch {
      const [row] = await this.core.db.select().from(screens).where(eq(screens.id, main.id));
      const st = (row?.state ?? main.state) as lease.LeaseState;
      const pos = st.queue.findIndex((q) => q.id === holder.id);
      return { result: pos >= 0 ? "queued" : "conflict", screen: row ?? main, ...(pos >= 0 ? { position: pos + 1 } : {}) };
    }
  }

  async screenHeldBy(botId: string, holderId: string): Promise<ScreenRow | undefined> {
    const rows = await this.rowsForBot(botId);
    return rows.find((r) => lease.isHolder(r.state as lease.LeaseState, holderId));
  }

  async releaseHolder(bot: BotRow, holderId: string) {
    for (const r of await this.rowsForBot(bot.id)) {
      await this.mutate(r.id, (s) => lease.release(s, holderId));
    }
  }

  private async mainOf(bot: BotRow) {
    return this.ensureMain(bot);
  }

  async assign(bot: BotRow, taskId: string) {
    const main = await this.mainOf(bot);
    let error: string | undefined;
    const res = await this.mutate(main.id, (s) => {
      const r = lease.assign(s, taskId);
      if (!r.ok) error = r.error;
      return r;
    });
    if (error) throw new HttpError(409, error);
    return res.row;
  }

  async enqueue(bot: BotRow, taskId: string) {
    const main = await this.mainOf(bot);
    let ok = false;
    const res = await this.mutate(main.id, (s) => {
      const r = lease.enqueue(s, taskId);
      ok = r.ok;
      return r;
    });
    if (!ok) throw new HttpError(409, "Dieser Auftrag wartet nicht auf den Bildschirm.");
    return res.row;
  }

  /** Extra temporary screen (copy of the main browser profile) for a waiting task. */
  async openExtra(bot: BotRow, taskId: string): Promise<ScreenRow> {
    const task = await this.core.tasks.byId(taskId);
    if (!task || task.botId !== bot.id) throw new HttpError(404, "Auftrag nicht gefunden.");
    const settings = await this.core.settings.instance();
    const all = await this.core.db.select({ id: screens.id }).from(screens).where(eq(screens.userId, bot.userId));
    if (all.length >= settings.limits.maxScreensPerUser) {
      throw new HttpError(409, `Höchstzahl von ${settings.limits.maxScreensPerUser} Bildschirmen erreicht.`);
    }
    const main = await this.mainOf(bot);
    const info = await this.core.boxes.call(main.boxId, "screen.ensure", { botId: bot.id, kind: "extra", copyProfileFromDisplay: main.display }, 60_000);
    const now = Date.now();
    const state: lease.LeaseState = { ...lease.emptyLease(now), holder: { kind: "task", id: taskId, since: now, reason: "Zusatzbildschirm" } };
    const [row] = await this.core.db
      .insert(screens)
      .values({
        id: newId("scr"),
        userId: bot.userId,
        boxId: main.boxId,
        botId: bot.id,
        display: info.display,
        kind: "extra",
        vncPort: info.vncPort,
        cdpPort: info.cdpPort,
        state,
      })
      .returning();
    await this.mutate(main.id, (s) => lease.release(s, taskId));
    this.core.hub.publish(bot.userId, { type: "screen.updated", screen: toScreen(row!) });
    for (const w of this.grantWaiters.get(taskId) ?? []) w.resolve();
    this.grantWaiters.delete(taskId);
    void this.notifyTask(taskId, `Du hast einen eigenen Zusatzbildschirm (:${info.display}).`);
    return row!;
  }

  async takeover(userId: string, screenId: string) {
    await this.get(userId, screenId);
    return toScreen((await this.mutate(screenId, (s) => lease.takeover(s, userId))).row);
  }

  async humanRelease(userId: string, screenId: string) {
    await this.get(userId, screenId);
    return toScreen((await this.mutate(screenId, (s) => lease.humanRelease(s))).row);
  }

  /** Display a box tool should run on: the screen the caller holds, else the bot's main screen. */
  async displayFor(bot: BotRow, holderId: string): Promise<number> {
    const held = await this.screenHeldBy(bot.id, holderId);
    if (held) return held.display;
    return (await this.ensureMain(bot)).display;
  }

  async touch(screenId: string) {
    await this.mutate(screenId, (s) => ({ state: lease.activity(s), events: [] }));
  }

  /** Live-view traffic only counts as activity while the human holds the screen. */
  async touchIfHuman(screenId: string) {
    await this.mutate(screenId, (s) => ({ state: s.holder.kind === "human" ? lease.activity(s) : s, events: [] }));
  }

  async onActivity(boxId: string, display: number) {
    const [row] = await this.core.db.select().from(screens).where(and(eq(screens.boxId, boxId), eq(screens.display, display)));
    if (row) await this.touch(row.id);
  }

  /** Task ended: release everything it held; extra screens it used are destroyed. */
  async releaseTask(task: TaskRow) {
    const bot = await this.core.bots.byId(task.botId);
    if (!bot) return;
    for (const r of await this.rowsForBot(bot.id)) {
      const st = r.state as lease.LeaseState;
      const involved = st.holder.id === task.id || st.queue.some((q) => q.id === task.id) || st.conflicts.some((q) => q.id === task.id);
      if (!involved) continue;
      if (r.kind === "extra" && st.holder.id === task.id) {
        await this.destroyExtra(r);
        continue;
      }
      await this.mutate(r.id, (s) => lease.removeParticipant(s, task.id));
    }
    this.grantWaiters.delete(task.id);
  }

  private async destroyExtra(row: ScreenRow) {
    await this.core.boxes.call(row.boxId, "screen.destroy", { display: row.display }).catch((e) => log.warn("screen.destroy failed", e));
    await this.core.db.delete(screens).where(eq(screens.id, row.id));
    this.core.hub.publish(row.userId, { type: "screen.deleted", screenId: row.id, botId: row.botId });
  }

  /** Timer: 30 s conflicts → queue, 120 s idle holder → release. */
  async tick(now = Date.now()) {
    const rows = await this.core.db.select().from(screens);
    for (const r of rows) {
      const st = r.state as lease.LeaseState;
      if (st.holder.kind === "none" && st.conflicts.length === 0 && st.queue.length === 0) continue;
      await this.mutate(r.id, (s) => lease.tick(s, now));
    }
  }

  /** Holder id used by gateway tools: task id for tasks, conversation id for main sessions. */
  static holderOf(binding: { taskId: string | null; sessionKey: string }): Holder {
    return binding.taskId ? { kind: "task", id: binding.taskId } : { kind: "session", id: binding.sessionKey };
  }
}
