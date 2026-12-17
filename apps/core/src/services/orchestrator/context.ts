import fs from "node:fs/promises";
import { botDir } from "@bibubots/shared";
import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { Core } from "../../core.js";
import { attachments, bots, harnessSessions, memories, messages, users } from "../../db/schema.js";
import { newId } from "../../ids.js";
import type { NamedMessage } from "../prompt.js";
import type { MessageRow } from "../serialize.js";
import type { MainSession, Run } from "./types.js";

/** Data lookups for turns: new messages, names, harness sessions, memories, attachments. */

/** Messages after the session cursor that this bot has not seen (others' messages, oldest first). */
export async function newMessagesFor(core: Core, s: MainSession, cursor: string | null, includeOwn: boolean): Promise<MessageRow[]> {
  const conds = [eq(messages.conversationId, s.conversationId), isNull(messages.taskId), ne(messages.status, "streaming")];
  if (cursor) conds.push(gt(messages.id, cursor));
  if (!includeOwn) conds.push(or(ne(messages.authorKind, "bot"), ne(messages.authorId, s.botId))!);
  const rows = await core.db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.id))
    .limit(cursor ? 50 : 20);
  return rows.reverse();
}

export async function nameMessages(core: Core, userId: string, rows: MessageRow[]): Promise<NamedMessage[]> {
  const botIds = [...new Set(rows.filter((r) => r.authorKind === "bot" && r.authorId).map((r) => r.authorId!))];
  const botNames = new Map<string, string>();
  if (botIds.length) {
    const bs = await core.db.select({ id: bots.id, name: bots.name }).from(bots).where(inArray(bots.id, botIds));
    for (const b of bs) botNames.set(b.id, b.name);
  }
  const [u] = await core.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
  return rows.map((row) => ({
    row,
    authorName:
      row.authorKind === "user"
        ? (u?.name ?? "Person")
        : row.authorKind === "bot"
          ? `${botNames.get(row.authorId ?? "") ?? "Bot"} (Bot)`
          : "System",
  }));
}

export async function harnessSessionRow(core: Core, botId: string, sessionKey: string, harness: string) {
  const [row] = await core.db
    .select()
    .from(harnessSessions)
    .where(and(eq(harnessSessions.botId, botId), eq(harnessSessions.sessionKey, sessionKey), eq(harnessSessions.harness, harness)));
  return row;
}

export async function saveHarnessSession(core: Core, run: Run, patch: { nativeSessionId?: string; lastSyncedMessageId?: string | null }) {
  if (!run.botId) return;
  const existing = await harnessSessionRow(core, run.botId, run.sessionKey, run.harness.id);
  if (existing) {
    await core.db
      .update(harnessSessions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(harnessSessions.id, existing.id));
  } else {
    await core.db
      .insert(harnessSessions)
      .values({
        id: newId("hss"),
        userId: run.userId,
        botId: run.botId,
        conversationId: run.conversationId,
        taskId: run.taskId,
        sessionKey: run.sessionKey,
        harness: run.harness.id,
        nativeSessionId: patch.nativeSessionId ?? null,
        lastSyncedMessageId: patch.lastSyncedMessageId ?? null,
      })
      .onConflictDoNothing();
  }
}

export async function memoryExcerpt(core: Core, userId: string, botId: string, limit = 15) {
  return core.db
    .select()
    .from(memories)
    .where(and(eq(memories.userId, userId), or(isNull(memories.botId), eq(memories.botId, botId))))
    .orderBy(desc(memories.updatedAt))
    .limit(limit);
}

export async function userName(core: Core, userId: string) {
  const [u] = await core.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
  return u?.name ?? "deiner Person";
}

/** Copy a chat attachment into the bot's inbox in its box. Returns the box path or null. */
export async function copyAttachment(core: Core, boxId: string, botId: string, attachmentId: string, userId: string): Promise<string | null> {
  const [att] = await core.db.select().from(attachments).where(and(eq(attachments.id, attachmentId), eq(attachments.userId, userId)));
  if (!att) return null;
  const data = await fs.readFile(att.path);
  const safe = att.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80) || "datei";
  const target = `${botDir(botId)}/inbox/${att.id}-${safe}`;
  await core.boxes.call(boxId, "files.write", { path: target, base64: data.toString("base64") }, 120_000);
  return target;
}
