import { botDir, type MessagePart, type Routine, type SkillFile } from "@bibubots/shared";
import { Cron } from "croner";
import { and, asc, desc, eq, ilike, isNull, lte, or, sql } from "drizzle-orm";
import type { Core } from "../core.js";
import { bots, memories, routines, skills, undoTokens } from "../db/schema.js";
import { newId, randomToken } from "../ids.js";
import { HttpError, logger, notFound } from "../util.js";
import { toBot, toRoutine, type BotRow, type MemoryRow, type RoutineRow, type SkillRow } from "./serialize.js";

const log = logger("content");
export const TZ = "Europe/Berlin";

// ---------------------------------------------------------------- memory

export class MemoryService {
  constructor(private core: Core) {}

  async list(userId: string, opts: { botId?: string; q?: string }): Promise<MemoryRow[]> {
    const conds = [eq(memories.userId, userId)];
    if (opts.botId) conds.push(or(eq(memories.botId, opts.botId), isNull(memories.botId))!);
    if (opts.q) conds.push(or(ilike(memories.content, `%${opts.q}%`), sql`array_to_string(${memories.tags}, ' ') ilike ${`%${opts.q}%`}`)!);
    return this.core.db
      .select()
      .from(memories)
      .where(and(...conds))
      .orderBy(desc(memories.updatedAt))
      .limit(500);
  }

  async get(userId: string, id: string): Promise<MemoryRow> {
    const [row] = await this.core.db.select().from(memories).where(and(eq(memories.id, id), eq(memories.userId, userId)));
    if (!row) throw notFound("Erinnerung");
    return row;
  }

  /** Keyword search with a simple relevance score (term hits in content and tags). */
  async search(userId: string, botId: string, query: string, scope: "bot" | "shared" | "all", limit: number): Promise<MemoryRow[]> {
    const terms = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}@._-]+/u)
      .filter((t) => t.length >= 2)
      .slice(0, 8);
    const scopeCond =
      scope === "bot" ? eq(memories.botId, botId) : scope === "shared" ? isNull(memories.botId) : or(eq(memories.botId, botId), isNull(memories.botId))!;
    const termConds = terms.map((t) => or(ilike(memories.content, `%${t}%`), sql`array_to_string(${memories.tags}, ' ') ilike ${`%${t}%`}`)!);
    const rows = await this.core.db
      .select()
      .from(memories)
      .where(and(eq(memories.userId, userId), scopeCond, ...(termConds.length ? [or(...termConds)!] : [])))
      .orderBy(desc(memories.updatedAt))
      .limit(300);
    const scored = rows.map((r) => {
      const hay = `${r.content} ${r.tags.join(" ")}`.toLowerCase();
      return { r, score: terms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0) };
    });
    scored.sort((a, b) => b.score - a.score || b.r.updatedAt.getTime() - a.r.updatedAt.getTime());
    return scored.slice(0, limit).map((s) => s.r);
  }

  async create(userId: string, botId: string | null, content: string, tags: string[]): Promise<MemoryRow> {
    if (botId) await this.core.bots.get(userId, botId);
    const [row] = await this.core.db.insert(memories).values({ id: newId("mem"), userId, botId, content, tags }).returning();
    return row!;
  }

  async update(userId: string, id: string, patch: { content?: string; tags?: string[] }): Promise<MemoryRow> {
    await this.get(userId, id);
    const [row] = await this.core.db
      .update(memories)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(memories.id, id))
      .returning();
    return row!;
  }

  async delete(userId: string, id: string): Promise<MemoryRow> {
    const row = await this.get(userId, id);
    await this.core.db.delete(memories).where(eq(memories.id, id));
    return row;
  }
}

// ---------------------------------------------------------------- skills

export class SkillService {
  constructor(private core: Core) {}

  async list(userId: string, botId?: string): Promise<SkillRow[]> {
    const conds = [eq(skills.userId, userId)];
    if (botId) conds.push(or(eq(skills.botId, botId), isNull(skills.botId))!);
    return this.core.db
      .select()
      .from(skills)
      .where(and(...conds))
      .orderBy(asc(skills.name));
  }

  async get(userId: string, id: string): Promise<SkillRow> {
    const [row] = await this.core.db.select().from(skills).where(and(eq(skills.id, id), eq(skills.userId, userId)));
    if (!row) throw notFound("Skill");
    return row;
  }

  /** Bot-specific skills override shared skills with the same name. */
  async forBot(bot: Pick<BotRow, "id" | "userId">): Promise<Required<SkillFile>[]> {
    const rows = await this.list(bot.userId, bot.id);
    const byName = new Map<string, SkillRow>();
    for (const r of rows) {
      const prev = byName.get(r.name);
      if (!prev || (r.botId && !prev.botId)) byName.set(r.name, r);
    }
    return [...byName.values()]
      .filter((r) => r.enabled)
      .map((r) => ({ name: r.name, description: r.description, body: r.body, files: (r.files ?? {}) as Record<string, string> }));
  }

  /** Create or update by (user, bot|shared, name). */
  async upsert(userId: string, botId: string | null, name: string, description: string, body: string): Promise<{ row: SkillRow; previous: SkillRow | null }> {
    if (botId) await this.core.bots.get(userId, botId);
    const [existing] = await this.core.db
      .select()
      .from(skills)
      .where(and(eq(skills.userId, userId), botId ? eq(skills.botId, botId) : isNull(skills.botId), eq(skills.name, name)));
    let row: SkillRow;
    if (existing) {
      const [u] = await this.core.db.update(skills).set({ description, body, updatedAt: new Date() }).where(eq(skills.id, existing.id)).returning();
      row = u!;
    } else {
      const [c] = await this.core.db.insert(skills).values({ id: newId("skl"), userId, botId, name, description, body }).returning();
      row = c!;
    }
    void this.syncAfterChange(userId, botId);
    return { row, previous: existing ?? null };
  }

  async create(userId: string, botId: string | null, name: string, description: string, body: string): Promise<SkillRow> {
    const [existing] = await this.core.db
      .select({ id: skills.id })
      .from(skills)
      .where(and(eq(skills.userId, userId), botId ? eq(skills.botId, botId) : isNull(skills.botId), eq(skills.name, name)));
    if (existing) throw new HttpError(409, `Ein Skill „${name}“ existiert bereits.`);
    return (await this.upsert(userId, botId, name, description, body)).row;
  }

  /** Import (or re-import) a skill from GitHub / a plugin. Same name → replaced. */
  async importSkill(
    userId: string,
    s: { name: string; description: string; body: string; files: Record<string, string>; source: string; pluginId: string | null },
  ): Promise<SkillRow> {
    const { row } = await this.upsert(userId, null, s.name, s.description, s.body);
    const [u] = await this.core.db
      .update(skills)
      .set({ files: s.files, source: s.source, pluginId: s.pluginId, updatedAt: new Date() })
      .where(eq(skills.id, row.id))
      .returning();
    void this.syncAfterChange(userId, null);
    return u!;
  }

  async update(userId: string, id: string, patch: { description?: string; body?: string; enabled?: boolean }): Promise<SkillRow> {
    const cur = await this.get(userId, id);
    const [row] = await this.core.db
      .update(skills)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(skills.id, id))
      .returning();
    void this.syncAfterChange(userId, cur.botId);
    return row!;
  }

  async delete(userId: string, id: string): Promise<SkillRow> {
    const row = await this.get(userId, id);
    await this.core.db.delete(skills).where(eq(skills.id, id));
    void this.syncAfterChange(userId, row.botId);
    return row;
  }

  async restore(row: SkillRow) {
    await this.core.db
      .insert(skills)
      .values(row)
      .onConflictDoUpdate({ target: skills.id, set: { description: row.description, body: row.body, name: row.name, updatedAt: new Date() } });
    void this.syncAfterChange(row.userId, row.botId);
  }

  private async syncAfterChange(userId: string, botId: string | null) {
    try {
      if (botId) {
        const bot = await this.core.bots.byId(botId);
        if (bot) await this.syncBot(bot);
      } else {
        for (const bot of await this.core.bots.list(userId)) await this.syncBot(bot);
      }
    } catch (e) {
      log.debug(`skills.sync skipped: ${String(e)}`);
    }
  }

  /** Push the bot's skills into its box folder (.claude/skills and .agents/skills). */
  async syncBot(bot: BotRow) {
    const box = await this.core.boxes.boxForBot(bot);
    if (!this.core.boxes.isOnline(box.id)) return;
    await this.core.boxes.call(box.id, "skills.sync", { botId: bot.id, cwd: botDir(bot.id), skills: await this.forBot(bot) });
  }
}

// ---------------------------------------------------------------- routines

export function nextRun(cron: string, from = new Date()): Date | null {
  return new Cron(cron, { timezone: TZ, paused: true }).nextRun(from);
}

export function validateCron(cron: string): void {
  try {
    const parts = cron.trim().split(/\s+/);
    if (parts.length < 5 || parts.length > 6) throw new Error("fields");
    nextRun(cron);
  } catch {
    throw new HttpError(400, `Ungültiger Cron-Ausdruck „${cron}“ (5 Felder, z. B. "30 7 * * *").`);
  }
}

export class RoutineService {
  constructor(private core: Core) {}

  async list(userId: string, botId?: string): Promise<RoutineRow[]> {
    const conds = [eq(routines.userId, userId)];
    if (botId) conds.push(eq(routines.botId, botId));
    return this.core.db
      .select()
      .from(routines)
      .where(and(...conds))
      .orderBy(asc(routines.createdAt));
  }

  async get(userId: string, id: string): Promise<RoutineRow> {
    const [row] = await this.core.db.select().from(routines).where(and(eq(routines.id, id), eq(routines.userId, userId)));
    if (!row) throw notFound("Routine");
    return row;
  }

  private publish(row: RoutineRow) {
    this.core.hub.publish(row.userId, { type: "routine.updated", routine: toRoutine(row) });
  }

  async create(userId: string, input: Pick<Routine, "botId" | "name" | "cron" | "prompt" | "enabled">): Promise<RoutineRow> {
    await this.core.bots.get(userId, input.botId);
    validateCron(input.cron);
    const [row] = await this.core.db
      .insert(routines)
      .values({
        id: newId("rtn"),
        userId,
        botId: input.botId,
        name: input.name,
        cron: input.cron.trim(),
        prompt: input.prompt,
        enabled: input.enabled,
        nextRunAt: input.enabled ? nextRun(input.cron) : null,
      })
      .returning();
    this.publish(row!);
    return row!;
  }

  async update(userId: string, id: string, patch: Partial<Pick<Routine, "name" | "cron" | "prompt" | "enabled">>): Promise<RoutineRow> {
    const cur = await this.get(userId, id);
    if (patch.cron !== undefined) validateCron(patch.cron);
    const cron = patch.cron?.trim() ?? cur.cron;
    const enabled = patch.enabled ?? cur.enabled;
    const [row] = await this.core.db
      .update(routines)
      .set({ ...patch, ...(patch.cron ? { cron } : {}), nextRunAt: enabled ? nextRun(cron) : null })
      .where(eq(routines.id, id))
      .returning();
    this.publish(row!);
    return row!;
  }

  async delete(userId: string, id: string): Promise<RoutineRow> {
    const row = await this.get(userId, id);
    await this.core.db.delete(routines).where(eq(routines.id, id));
    this.publish({ ...row, enabled: false, nextRunAt: null });
    return row;
  }

  async restore(row: RoutineRow) {
    const nextRunAt = row.enabled ? nextRun(row.cron) : null;
    const [r] = await this.core.db
      .insert(routines)
      .values({ ...row, nextRunAt })
      .onConflictDoUpdate({ target: routines.id, set: { name: row.name, cron: row.cron, prompt: row.prompt, enabled: row.enabled, nextRunAt } })
      .returning();
    if (r) this.publish(r);
  }

  async disableForBot(botId: string) {
    await this.core.db.update(routines).set({ enabled: false, nextRunAt: null }).where(eq(routines.botId, botId));
  }

  /** Routine run = system message into the bot's main session. */
  async run(row: RoutineRow, manual = false) {
    const now = new Date();
    const [updated] = await this.core.db
      .update(routines)
      .set({ lastRunAt: now, nextRunAt: row.enabled ? nextRun(row.cron, now) : null })
      .where(eq(routines.id, row.id))
      .returning();
    if (updated) this.publish(updated);
    const [bot] = await this.core.db.select().from(bots).where(and(eq(bots.id, row.botId), isNull(bots.archivedAt)));
    if (!bot) return;
    if (await this.core.settings.killed(row.userId)) return;
    await this.core.orchestrator.systemInput(
      row.userId,
      row.botId,
      `Routine „${row.name}“ ist ${manual ? "von Hand gestartet" : "fällig"}:\n${row.prompt}`,
    );
  }

  /** Due routines (claimed with an optimistic update so two runners never fire one twice). */
  async runDue(now = new Date()) {
    const due = await this.core.db
      .select()
      .from(routines)
      .where(and(eq(routines.enabled, true), lte(routines.nextRunAt, now)))
      .limit(50);
    for (const r of due) {
      const [claimed] = await this.core.db
        .update(routines)
        .set({ nextRunAt: nextRun(r.cron, now) })
        .where(and(eq(routines.id, r.id), eq(routines.nextRunAt, r.nextRunAt!)))
        .returning();
      if (!claimed) continue;
      await this.run(claimed).catch((e) => log.warn(`routine ${r.id} failed`, e));
    }
  }
}

// ---------------------------------------------------------------- undo + notices

export type UndoAction =
  | { kind: "bot.restore"; botId: string; before: { name: string; description: string; appearance: unknown } }
  | { kind: "bot.archive"; botId: string }
  | { kind: "memory.delete"; id: string }
  | { kind: "memory.restore"; row: MemoryRow }
  | { kind: "routine.delete"; id: string }
  | { kind: "routine.restore"; row: RoutineRow }
  | { kind: "skill.delete"; id: string }
  | { kind: "skill.restore"; row: SkillRow };

const UNDO_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class UndoService {
  constructor(private core: Core) {}

  /** Post a self-management notice into a conversation, optionally with an undo token. */
  async notice(opts: {
    userId: string;
    conversationId: string | null;
    botId: string;
    kind: string;
    text: string;
    undo?: UndoAction;
    taskId?: string | null;
    /** MCP session of the caller: the notice joins that session's running answer if there is one. */
    sessionKey?: string | null;
  }) {
    let token: string | undefined;
    if (opts.undo) {
      token = `und_${randomToken(18)}`;
      await this.core.db.insert(undoTokens).values({
        id: token,
        userId: opts.userId,
        kind: opts.undo.kind,
        payload: opts.undo,
        expiresAt: new Date(Date.now() + UNDO_TTL_MS),
      });
    }
    const convId = opts.conversationId ?? (await this.core.chat.directConversation(opts.botId))?.id;
    if (!convId) return token;
    const part: MessagePart = { type: "notice", kind: opts.kind, text: opts.text, ...(token ? { undoToken: token } : {}) };
    let messageId = opts.sessionKey ? await this.core.orchestrator.attachNotice(opts.botId, opts.sessionKey, part) : null;
    if (!messageId) {
      const msg = await this.core.chat.createMessage({
        conversationId: convId,
        userId: opts.userId,
        author: { kind: "bot", id: opts.botId },
        parts: [part],
      });
      messageId = msg.id;
    }
    if (token) await this.core.db.update(undoTokens).set({ messageId }).where(eq(undoTokens.id, token));
    return token;
  }

  async apply(userId: string, token: string) {
    const [row] = await this.core.db.select().from(undoTokens).where(and(eq(undoTokens.id, token), eq(undoTokens.userId, userId)));
    if (!row) throw new HttpError(404, "Rückgängig ist nicht mehr möglich.");
    if (row.expiresAt < new Date()) throw new HttpError(404, "Rückgängig ist nicht mehr möglich (abgelaufen).");
    const a = row.payload as UndoAction;
    switch (a.kind) {
      case "bot.restore": {
        const [b] = await this.core.db
          .update(bots)
          .set({ name: a.before.name, description: a.before.description, appearance: a.before.appearance as object, updatedAt: new Date() })
          .where(and(eq(bots.id, a.botId), eq(bots.userId, userId)))
          .returning();
        if (b) this.core.hub.publish(userId, { type: "bot.updated", bot: toBot(b) });
        break;
      }
      case "bot.archive":
        await this.core.bots.archive(userId, a.botId);
        break;
      case "memory.delete":
        await this.core.db.delete(memories).where(and(eq(memories.id, a.id), eq(memories.userId, userId)));
        break;
      case "memory.restore":
        await this.core.db
          .insert(memories)
          .values({ ...reviveDates(a.row), updatedAt: new Date() })
          .onConflictDoUpdate({ target: memories.id, set: { content: a.row.content, tags: a.row.tags, updatedAt: new Date() } });
        break;
      case "routine.delete":
        await this.core.routines.delete(userId, a.id).catch(() => {});
        break;
      case "routine.restore":
        await this.core.routines.restore(reviveDates(a.row));
        break;
      case "skill.delete":
        await this.core.skills.delete(userId, a.id).catch(() => {});
        break;
      case "skill.restore":
        await this.core.skills.restore(reviveDates(a.row));
        break;
    }
    await this.core.db.delete(undoTokens).where(eq(undoTokens.id, token));
    if (row.messageId) {
      const undone = (p: MessagePart): MessagePart =>
        p.type === "notice" && p.undoToken === token ? { type: "notice", kind: p.kind, text: `${p.text} (rückgängig gemacht)` } : p;
      // The notice may sit in an answer that is still streaming (held in memory by the run).
      if (!(await this.core.orchestrator.patchLiveMessage(row.messageId, undone))) {
        const msg = await this.core.chat.messageRow(row.messageId);
        if (msg) await this.core.chat.updateMessage(msg, { parts: (msg.parts as MessagePart[]).map(undone) }, userId);
      }
    }
  }

  async cleanup() {
    await this.core.db.delete(undoTokens).where(lte(undoTokens.expiresAt, new Date()));
  }
}

/** JSON round-trip turns dates into strings; restore the known timestamp columns. */
function reviveDates<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row };
  for (const k of ["createdAt", "updatedAt", "lastRunAt", "nextRunAt"]) {
    const v = out[k];
    if (typeof v === "string") out[k] = new Date(v);
  }
  return out as T;
}

