import type { MessagePart } from "@bibubots/shared";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { Core } from "../../core.js";
import { messages } from "../../db/schema.js";
import { textOf, type MessageRow } from "../serialize.js";
import { newBubble, REPLY_RE, stripMarkers, type Bubble, type Run } from "./types.js";

/** Create the chat message for a bubble on first content (status streaming). */
export async function ensureMessage(core: Core, run: Run, b: Bubble = run.bubble): Promise<MessageRow | null> {
  if (run.kind === "oneshot" || !run.conversationId) return null;
  if (b.message) return b.message;
  b.message = await core.chat.createMessage({
    conversationId: run.conversationId,
    userId: run.userId,
    taskId: run.taskId,
    author: { kind: "bot", id: run.botId },
    replyToId: b.replyToId,
    parts: [],
    status: "streaming",
    silentPreview: true,
  });
  return b.message;
}

/**
 * Quote when forced (group / several new messages) or the trigger is no longer the latest message
 * (working messages that are still streaming do not count).
 */
export async function shouldQuote(core: Core, conversationId: string, trigger: { id: string; force: boolean }): Promise<boolean> {
  if (trigger.force) return true;
  const [latest] = await core.db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), isNull(messages.taskId), ne(messages.authorKind, "system"), ne(messages.status, "streaming")))
    .orderBy(desc(messages.id))
    .limit(1);
  return Boolean(latest && latest.id !== trigger.id);
}

export function schedulePersist(core: Core, b: Bubble) {
  if (b.persistTimer || !b.message || b.sealed) return;
  b.persistTimer = setTimeout(() => {
    b.persistTimer = null;
    if (!b.message || b.sealed) return;
    void core.db
      .update(messages)
      .set({ parts: visibleParts(b) })
      .where(eq(messages.id, b.message.id))
      .catch(() => {});
  }, 1500);
  b.persistTimer.unref?.();
}

export function clearPersist(b: Bubble) {
  if (b.persistTimer) clearTimeout(b.persistTimer);
  b.persistTimer = null;
}

/** Parts with withheld marker prefixes blanked. */
export function visibleParts(b: Bubble): MessagePart[] {
  return b.parts.map((p, i) => (b.held.has(i) && p.type === "text" ? { ...p, text: "" } : p));
}

/** Final parts of a bubble: markers stripped, empty text/thinking parts dropped. */
export function finalParts(b: Bubble): MessagePart[] {
  return b.parts
    .map((p) => (p.type === "text" || p.type === "thinking" ? { ...p, text: stripMarkers(p.text) } : p))
    .filter((p) => (p.type !== "text" && p.type !== "thinking") || p.text.length > 0);
}

export function publishUpdated(core: Core, run: Run, b: Bubble = run.bubble) {
  if (!b.message) return;
  core.hub.publish(run.userId, {
    type: "message.updated",
    message: {
      id: b.message.id,
      conversationId: b.message.conversationId,
      taskId: b.message.taskId,
      author: { kind: "bot", id: run.botId },
      replyToId: b.replyToId,
      parts: b.sealed ? finalParts(b) : visibleParts(b),
      reactions: [],
      status: b.sealed ? "done" : "streaming",
      createdAt: b.message.createdAt.toISOString(),
    },
  });
}

/**
 * Close a bubble: persist final parts (status) or delete it when it has neither visible text nor steps.
 * Withheld marker prefixes are resolved first. Returns the stored row (null if deleted / never created).
 */
export async function closeBubble(core: Core, run: Run, b: Bubble, status: "done" | "error"): Promise<MessageRow | null> {
  clearPersist(b);
  for (const i of [...b.held]) await releaseHeld(core, run, b, i, false);
  b.sealed = true;
  const parts = finalParts(b);
  const visible = textOf(parts).trim();
  const hasSteps = parts.some((p) => p.type !== "text");
  if (!visible && !hasSteps) {
    if (b.message) await core.chat.deleteMessage(b.message, run.userId);
    b.message = null;
    return null;
  }
  b.visible = visible;
  let row: MessageRow;
  if (b.message) {
    if (b.message.replyToId !== b.replyToId) {
      await core.db.update(messages).set({ replyToId: b.replyToId }).where(eq(messages.id, b.message.id));
    }
    row = await core.chat.updateMessage(b.message, { parts, status }, run.userId);
  } else {
    row = await core.chat.createMessage({
      conversationId: run.conversationId!,
      userId: run.userId,
      taskId: run.taskId,
      author: { kind: "bot", id: run.botId },
      replyToId: b.replyToId,
      parts,
      status,
      silentPreview: true,
    });
  }
  b.message = row;
  // Hidden working messages (steps only) do not move the chat in the list.
  if (run.kind === "main" && run.conversationId && visible) await core.chat.touchConversation(run.conversationId, parts);
  return row;
}

/** Start a fresh current bubble. */
export function nextBubble(run: Run) {
  run.bubble = newBubble();
  run.bubbles.push(run.bubble);
}

/** Persist a change to an already closed bubble (e.g. a parallel tool ended after the message was sent). */
export async function refreshClosed(core: Core, run: Run, b: Bubble) {
  if (!b.message) return;
  b.message = await core.chat.updateMessage(b.message, { parts: finalParts(b) }, run.userId);
}

export function setActivity(core: Core, run: Run, activity: "thinking" | "working" | "idle") {
  if (run.kind !== "main" || !run.botId || !run.conversationId) return;
  core.hub.publish(run.userId, { type: "bot.activity", conversationId: run.conversationId, botId: run.botId, activity });
}

export function partText(b: Bubble, i: number): string {
  const p = b.parts[i];
  return p && (p.type === "text" || p.type === "thinking") ? p.text : "";
}

export function isFirstText(b: Bubble, index: number): boolean {
  return b.parts.findIndex((p) => p.type === "text") === index;
}

/**
 * Stop withholding a text part: apply a leading [[reply:#ref]] (sets the bubble's replyToId) and
 * return the text to publish now.
 */
export async function releaseHeld(core: Core, run: Run, b: Bubble, index: number, publishReply: boolean): Promise<string> {
  b.held.delete(index);
  const part = b.parts[index];
  if (part?.type !== "text") return "";
  const m = REPLY_RE.exec(part.text);
  if (m && run.kind === "main" && run.conversationId && isFirstText(b, index)) {
    part.text = part.text.slice(m[0].length);
    const target = await core.chat.resolveMessageRef(run.conversationId, m[1]!);
    if (target && target.id !== b.replyToId) {
      b.replyToId = target.id;
      if (b.message) {
        await core.db.update(messages).set({ replyToId: target.id }).where(eq(messages.id, b.message.id));
        b.message = { ...b.message, replyToId: target.id };
        if (publishReply) publishUpdated(core, run, b);
      }
    }
  }
  return part.text;
}
