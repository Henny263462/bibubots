import type { Conversation, MemberRef, Message, MessagePart, Reaction } from "@bibubots/shared";
import { and, asc, count, desc, eq, gt, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Core } from "../core.js";
import { bots, conversationMembers, conversations, messages, reactions } from "../db/schema.js";
import { newId } from "../ids.js";
import { HttpError, iso, notFound } from "../util.js";
import { previewOf, toMessage, type BotRow, type ConversationRow, type MessageRow } from "./serialize.js";

export interface NewMessage {
  conversationId: string;
  userId: string;
  taskId?: string | null;
  author: { kind: "user" | "bot" | "system"; id: string | null };
  replyToId?: string | null;
  parts: MessagePart[];
  status?: "streaming" | "done" | "error";
  /** Skip conversation preview update (task messages, streaming placeholders). */
  silentPreview?: boolean;
}

/** Conversations, members, messages and reactions – always scoped to one user. */
export class ChatService {
  constructor(private core: Core) {}

  private get db() {
    return this.core.db;
  }

  async conversationRow(userId: string, id: string): Promise<ConversationRow> {
    const [row] = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId), isNull(conversations.deletedAt)));
    if (!row) throw notFound("Chat");
    return row;
  }

  /**
   * Resolve a message reference within one conversation: a full id (msg_…) or a short ref
   * ("#a1b2" / "a1b2", the last chars of the id; newest match wins).
   */
  async resolveMessageRef(conversationId: string, ref: string): Promise<MessageRow | null> {
    const r = ref.trim().replace(/^#/, "");
    if (!r) return null;
    if (r.startsWith("msg_")) {
      const row = await this.messageRow(r);
      return row && row.conversationId === conversationId ? row : null;
    }
    if (!/^[A-Za-z0-9]{3,26}$/.test(r)) return null;
    const [row] = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), ilike(messages.id, `%${r}`)))
      .orderBy(desc(messages.id))
      .limit(1);
    return row ?? null;
  }

  async conversationById(id: string): Promise<ConversationRow | undefined> {
    const [row] = await this.db.select().from(conversations).where(eq(conversations.id, id));
    return row;
  }

  async members(conversationId: string): Promise<MemberRef[]> {
    const rows = await this.db
      .select({ kind: conversationMembers.memberKind, id: conversationMembers.memberId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversationId))
      .orderBy(asc(conversationMembers.joinedAt));
    return rows.map((r) => ({ kind: r.kind as MemberRef["kind"], id: r.id }));
  }

  /** Active bots that are members of a conversation. */
  async botMembers(conversationId: string): Promise<BotRow[]> {
    const rows = await this.db
      .select({ bot: bots })
      .from(conversationMembers)
      .innerJoin(bots, eq(bots.id, conversationMembers.memberId))
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.memberKind, "bot"), isNull(bots.archivedAt)));
    return rows.map((r) => r.bot);
  }

  async isBotMember(conversationId: string, botId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: conversationMembers.memberId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.memberKind, "bot"), eq(conversationMembers.memberId, botId)));
    return Boolean(row);
  }

  async serializeConversation(row: ConversationRow): Promise<Conversation> {
    const members = await this.members(row.id);
    const [me] = await this.db
      .select({ last: conversationMembers.lastReadMessageId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, row.id), eq(conversationMembers.memberKind, "user"), eq(conversationMembers.memberId, row.userId)));
    const conds = [eq(messages.conversationId, row.id), isNull(messages.taskId), ne(messages.authorKind, "user")];
    if (me?.last) conds.push(gt(messages.id, me.last));
    const [unread] = await this.db.select({ n: count() }).from(messages).where(and(...conds));
    const settings = (row.settings ?? {}) as Partial<Conversation["settings"]>;
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind as Conversation["kind"],
      title: row.title,
      botId: row.botId,
      members,
      settings: { wakeMode: settings.wakeMode ?? "mention", muted: settings.muted ?? false },
      lastMessageAt: iso(row.lastMessageAt),
      lastMessagePreview: row.lastMessagePreview,
      unread: Number(unread?.n ?? 0),
      archived: row.archivedAt !== null,
      pinnedAt: iso(row.pinnedAt),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listConversations(userId: string): Promise<Conversation[]> {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.userId, userId), isNull(conversations.deletedAt)))
      .orderBy(desc(sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt})`));
    return Promise.all(rows.map((r) => this.serializeConversation(r)));
  }

  async broadcastConversation(conversationId: string) {
    const row = await this.conversationById(conversationId);
    if (!row || row.deletedAt) return;
    this.core.hub.publish(row.userId, { type: "conversation.updated", conversation: await this.serializeConversation(row) });
  }

  async createDirect(bot: BotRow): Promise<ConversationRow> {
    const id = newId("cnv");
    const [row] = await this.db
      .insert(conversations)
      .values({ id, userId: bot.userId, kind: "direct", title: bot.name, botId: bot.id, settings: { wakeMode: "all", muted: false } })
      .returning();
    await this.db.insert(conversationMembers).values([
      { conversationId: id, memberKind: "user", memberId: bot.userId },
      { conversationId: id, memberKind: "bot", memberId: bot.id },
    ]);
    return row!;
  }

  /** The bot's direct chat = its main session for system events. */
  async directConversation(botId: string): Promise<ConversationRow | undefined> {
    const [row] = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.botId, botId), eq(conversations.kind, "direct"), isNull(conversations.deletedAt)));
    return row;
  }

  async createGroup(userId: string, title: string, botIds: string[], wakeMode: "mention" | "all"): Promise<ConversationRow> {
    const owned = await this.db
      .select({ id: bots.id })
      .from(bots)
      .where(and(eq(bots.userId, userId), inArray(bots.id, botIds), isNull(bots.archivedAt)));
    if (owned.length !== new Set(botIds).size) throw new HttpError(400, "Mindestens ein Bot gehört nicht zu dir.");
    const id = newId("cnv");
    const [row] = await this.db
      .insert(conversations)
      .values({ id, userId, kind: "group", title, botId: null, settings: { wakeMode, muted: false } })
      .returning();
    await this.db.insert(conversationMembers).values([
      { conversationId: id, memberKind: "user", memberId: userId },
      ...[...new Set(botIds)].map((b) => ({ conversationId: id, memberKind: "bot", memberId: b })),
    ]);
    return row!;
  }

  async setBotMembers(conv: ConversationRow, botIds: string[]) {
    const owned = await this.db
      .select({ id: bots.id })
      .from(bots)
      .where(and(eq(bots.userId, conv.userId), inArray(bots.id, botIds.length ? botIds : ["-"]), isNull(bots.archivedAt)));
    if (owned.length !== new Set(botIds).size) throw new HttpError(400, "Mindestens ein Bot gehört nicht zu dir.");
    await this.db.delete(conversationMembers).where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.memberKind, "bot")));
    if (botIds.length) {
      await this.db
        .insert(conversationMembers)
        .values([...new Set(botIds)].map((b) => ({ conversationId: conv.id, memberKind: "bot", memberId: b })))
        .onConflictDoNothing();
    }
  }

  // ---------- messages ----------

  async messageRow(id: string): Promise<MessageRow | undefined> {
    const [row] = await this.db.select().from(messages).where(eq(messages.id, id));
    return row;
  }

  async reactionsFor(ids: string[]): Promise<Map<string, Reaction[]>> {
    const map = new Map<string, Reaction[]>();
    if (ids.length === 0) return map;
    const rows = await this.db.select().from(reactions).where(inArray(reactions.messageId, ids)).orderBy(asc(reactions.createdAt));
    for (const r of rows) {
      const list = map.get(r.messageId) ?? [];
      list.push({ emoji: r.emoji, actor: { kind: r.actorKind as "user" | "bot", id: r.actorId } });
      map.set(r.messageId, list);
    }
    return map;
  }

  async serializeMessages(rows: MessageRow[]): Promise<Message[]> {
    const rx = await this.reactionsFor(rows.map((r) => r.id));
    return rows.map((r) => toMessage(r, rx.get(r.id) ?? []));
  }

  async serializeMessage(row: MessageRow): Promise<Message> {
    const [m] = await this.serializeMessages([row]);
    return m!;
  }

  async createMessage(input: NewMessage): Promise<MessageRow> {
    const id = newId("msg");
    const [row] = await this.db
      .insert(messages)
      .values({
        id,
        conversationId: input.conversationId,
        taskId: input.taskId ?? null,
        authorKind: input.author.kind,
        authorId: input.author.id,
        replyToId: input.replyToId ?? null,
        parts: input.parts,
        status: input.status ?? "done",
      })
      .returning();
    const msg = row!;
    this.core.hub.publish(input.userId, { type: "message.created", message: toMessage(msg) });
    if (!input.taskId && !input.silentPreview) await this.touchConversation(input.conversationId, input.parts);
    return msg;
  }

  /** Update the conversation preview + timestamp and broadcast it. */
  async touchConversation(conversationId: string, parts: MessagePart[]) {
    const preview = previewOf(parts);
    await this.db
      .update(conversations)
      .set({ lastMessageAt: new Date(), ...(preview ? { lastMessagePreview: preview } : {}) })
      .where(eq(conversations.id, conversationId));
    await this.broadcastConversation(conversationId);
  }

  async updateMessage(row: MessageRow, patch: { parts?: MessagePart[]; status?: "streaming" | "done" | "error" }, userId: string): Promise<MessageRow> {
    const set = { ...(patch.parts ? { parts: patch.parts } : {}), ...(patch.status ? { status: patch.status } : {}) };
    // An empty patch just re-publishes the message (cards render live entity state).
    const [updated] = Object.keys(set).length
      ? await this.db.update(messages).set(set).where(eq(messages.id, row.id)).returning()
      : await this.db.select().from(messages).where(eq(messages.id, row.id));
    if (!updated) return row;
    this.core.hub.publish(userId, { type: "message.updated", message: await this.serializeMessage(updated) });
    return updated;
  }

  async deleteMessage(row: MessageRow, userId: string) {
    await this.db.delete(messages).where(eq(messages.id, row.id));
    this.core.hub.publish(userId, { type: "message.deleted", conversationId: row.conversationId, messageId: row.id });
  }

  /** Toggle a reaction; returns the new reaction list. */
  async toggleReaction(row: MessageRow, actor: { kind: "user" | "bot"; id: string }, emoji: string, userId: string): Promise<Reaction[]> {
    const where = and(eq(reactions.messageId, row.id), eq(reactions.actorKind, actor.kind), eq(reactions.actorId, actor.id), eq(reactions.emoji, emoji));
    const [existing] = await this.db.select().from(reactions).where(where);
    if (existing) await this.db.delete(reactions).where(where);
    else await this.db.insert(reactions).values({ messageId: row.id, actorKind: actor.kind, actorId: actor.id, emoji }).onConflictDoNothing();
    const list = (await this.reactionsFor([row.id])).get(row.id) ?? [];
    this.core.hub.publish(userId, { type: "reactions.changed", conversationId: row.conversationId, messageId: row.id, reactions: list });
    return list;
  }

  async markRead(userId: string, conversationId: string, messageId: string) {
    await this.conversationRow(userId, conversationId);
    await this.db
      .update(conversationMembers)
      .set({ lastReadMessageId: messageId })
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.memberKind, "user"),
          eq(conversationMembers.memberId, userId),
          sql`(${conversationMembers.lastReadMessageId} is null or ${conversationMembers.lastReadMessageId} < ${messageId})`,
        ),
      );
    await this.broadcastConversation(conversationId);
  }

  /** Recent messages of a conversation (main chat, no task messages), oldest first. */
  async recentMessages(conversationId: string, limit: number, afterId?: string | null): Promise<MessageRow[]> {
    const conds = [eq(messages.conversationId, conversationId), isNull(messages.taskId)];
    if (afterId) conds.push(gt(messages.id, afterId));
    const rows = await this.db
      .select()
      .from(messages)
      .where(and(...conds))
      .orderBy(desc(messages.id))
      .limit(limit);
    return rows.reverse();
  }
}
