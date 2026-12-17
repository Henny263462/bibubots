import { BOX_HOME, MAX_BOX_TERMINALS, type BoxEvent, type BoxTerminal, type TerminalServerMsg } from "@bibubots/shared";
import path from "node:path/posix";
import type { Core } from "../core.js";
import { newId } from "../ids.js";
import { HttpError, logger } from "../util.js";
import type { BoxRef } from "./manager.js";

const log = logger("boxspace");

/** Scrollback kept per terminal for re-attaching (memory only, never logged or stored). */
const SCROLLBACK_BYTES = 256 * 1024;
/** Kill a terminal this long after its last viewer left (or after creation if nobody attached). */
export const TERMINAL_GRACE_MS = 30_000;
const TERMINAL_FIRST_ATTACH_MS = 60_000;
const DESKTOP_TOUCH_MS = 60_000;

/**
 * Normalize a box path from a client and make sure it stays in /home/bibu (the box checks again
 * with realpath). Pure (tested).
 */
export function normBoxPath(p: string | undefined): string {
  const raw = (p ?? "").trim() || BOX_HOME;
  if (raw.includes("\0")) throw new HttpError(400, "Ungültiger Pfad.");
  const abs = raw.startsWith("/") ? raw : `${BOX_HOME}/${raw}`;
  const norm = path.normalize(abs).replace(/\/+$/, "") || "/";
  if (norm !== BOX_HOME && !norm.startsWith(`${BOX_HOME}/`)) throw new HttpError(400, "Der Pfad liegt außerhalb deiner Box.");
  return norm;
}

export interface TerminalSink {
  send(msg: TerminalServerMsg): void;
  close(code?: number, reason?: string): void;
}

interface TermState {
  id: string;
  userId: string;
  boxId: string;
  title: string;
  createdAt: string;
  sinks: Set<TerminalSink>;
  scrollback: string[];
  scrollbackBytes: number;
  killTimer: ReturnType<typeof setTimeout> | null;
}

/** Terminals and desktop viewers of the person's own box (the "Box" page). */
export class BoxSpace {
  private terms = new Map<string, TermState>();
  private viewers = new Map<string, { count: number; timer: ReturnType<typeof setInterval> }>();

  constructor(private core: Core) {
    core.boxes.onEvent((box, e) => this.onEvent(box, e));
    core.boxes.onState((box, online) => {
      if (online) void this.reconcile(box.boxId).catch((err) => log.warn(`terminal reconcile failed: ${String(err)}`));
    });
  }

  /** The person's own box, started if needed. */
  async box(userId: string, waitMs = 30_000) {
    const box = await this.core.boxes.boxRow(userId, null);
    await this.core.boxes.ensureOnline(box, waitMs);
    return box;
  }

  // ------------------------------------------------------------ terminals

  list(userId: string): BoxTerminal[] {
    return [...this.terms.values()]
      .filter((t) => t.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((t) => ({ id: t.id, title: t.title, createdAt: t.createdAt }));
  }

  owned(userId: string, id: string): TermState {
    const t = this.terms.get(id);
    if (!t || t.userId !== userId) throw new HttpError(404, "Terminal nicht gefunden.");
    return t;
  }

  async open(userId: string, cols: number, rows: number): Promise<BoxTerminal> {
    const mine = this.list(userId);
    if (mine.length >= MAX_BOX_TERMINALS) throw new HttpError(409, `Es sind höchstens ${MAX_BOX_TERMINALS} Terminals gleichzeitig möglich.`);
    const box = await this.box(userId);
    const used = new Set(mine.map((t) => t.title));
    let n = 1;
    while (used.has(`Terminal ${n}`)) n++;
    const id = newId("run").replace("run_", "term_");
    const t: TermState = {
      id,
      userId,
      boxId: box.id,
      title: `Terminal ${n}`,
      createdAt: new Date().toISOString(),
      sinks: new Set(),
      scrollback: [],
      scrollbackBytes: 0,
      killTimer: null,
    };
    this.terms.set(id, t);
    try {
      await this.core.boxes.call(box.id, "terminal.open", { terminalId: id, cols, rows }, 15_000);
    } catch (e) {
      this.terms.delete(id);
      throw e;
    }
    this.scheduleKill(t, TERMINAL_FIRST_ATTACH_MS);
    return { id, title: t.title, createdAt: t.createdAt };
  }

  async close(userId: string, id: string): Promise<void> {
    const t = this.owned(userId, id);
    this.drop(t, null);
    await this.core.boxes.call(t.boxId, "terminal.close", { terminalId: id }, 10_000).catch(() => undefined);
  }

  /** Attach a browser socket; replays the scrollback first. Returns the detach function. */
  attach(userId: string, id: string, sink: TerminalSink): () => void {
    const t = this.owned(userId, id);
    if (t.killTimer) clearTimeout(t.killTimer);
    t.killTimer = null;
    if (t.scrollback.length) sink.send({ t: "out", d: t.scrollback.join("") });
    t.sinks.add(sink);
    return () => {
      t.sinks.delete(sink);
      if (t.sinks.size === 0 && this.terms.get(id) === t) this.scheduleKill(t, TERMINAL_GRACE_MS);
    };
  }

  input(userId: string, id: string, data: string): void {
    const t = this.owned(userId, id);
    // Fire and forget; keystrokes are never logged.
    void this.core.boxes.call(t.boxId, "terminal.input", { terminalId: id, data }, 10_000).catch(() => undefined);
  }

  resize(userId: string, id: string, cols: number, rows: number): void {
    const t = this.owned(userId, id);
    void this.core.boxes.call(t.boxId, "terminal.resize", { terminalId: id, cols, rows }, 10_000).catch(() => undefined);
  }

  private scheduleKill(t: TermState, ms: number) {
    if (t.killTimer) clearTimeout(t.killTimer);
    t.killTimer = setTimeout(() => {
      if (t.sinks.size > 0 || this.terms.get(t.id) !== t) return;
      void this.close(t.userId, t.id).catch(() => undefined);
    }, ms);
    t.killTimer.unref?.();
  }

  /** Forget a terminal and tell its viewers it ended. */
  private drop(t: TermState, code: number | null) {
    if (this.terms.get(t.id) !== t) return;
    this.terms.delete(t.id);
    if (t.killTimer) clearTimeout(t.killTimer);
    for (const s of t.sinks) {
      s.send({ t: "exit", code });
      s.close(1000, "terminal closed");
    }
    t.sinks.clear();
  }

  private onEvent(box: BoxRef, e: BoxEvent) {
    if (e.type !== "terminal.output" && e.type !== "terminal.exit") return;
    const t = this.terms.get(e.terminalId);
    if (!t || t.boxId !== box.boxId) return;
    if (e.type === "terminal.exit") {
      this.drop(t, e.code);
      return;
    }
    t.scrollback.push(e.data);
    t.scrollbackBytes += e.data.length;
    while (t.scrollbackBytes > SCROLLBACK_BYTES && t.scrollback.length > 1) t.scrollbackBytes -= t.scrollback.shift()!.length;
    for (const s of t.sinks) s.send({ t: "out", d: e.data });
  }

  /** After a (re)connect: drop terminals the box lost, close box terminals core does not know. */
  private async reconcile(boxId: string) {
    const { terminalIds } = await this.core.boxes.call(boxId, "terminal.list", {}, 10_000);
    const alive = new Set(terminalIds);
    for (const t of [...this.terms.values()]) if (t.boxId === boxId && !alive.has(t.id)) this.drop(t, null);
    for (const id of terminalIds) {
      if (!this.terms.has(id)) await this.core.boxes.call(boxId, "terminal.close", { terminalId: id }, 10_000).catch(() => undefined);
    }
  }

  // ------------------------------------------------------------ desktop viewers

  /** A noVNC viewer connected: keep the desktop alive while anyone watches. Returns the release fn. */
  viewDesktop(boxId: string): () => void {
    let v = this.viewers.get(boxId);
    if (!v) {
      const timer = setInterval(() => {
        void this.core.boxes.call(boxId, "desktop.touch", {}, 10_000).catch(() => undefined);
      }, DESKTOP_TOUCH_MS);
      timer.unref?.();
      v = { count: 0, timer };
      this.viewers.set(boxId, v);
    }
    v.count++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.viewers.get(boxId);
      if (!cur) return;
      cur.count--;
      if (cur.count <= 0) {
        clearInterval(cur.timer);
        this.viewers.delete(boxId);
      }
    };
  }
}
