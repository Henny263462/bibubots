import type { Message } from "@bibubots/shared";
import type { AppState } from "./types";

/** Ordering helpers for chat message lists and optimistic (still sending) messages. */

export function sortIds(ids: string[], messages: Record<string, Message>) {
  return [...ids].sort((a, b) => {
    const ma = messages[a];
    const mb = messages[b];
    const ta = ma ? Date.parse(ma.createdAt) : 0;
    const tb = mb ? Date.parse(mb.createdAt) : 0;
    return ta - tb || (a < b ? -1 : a > b ? 1 : 0);
  });
}

export function insertSorted(ids: string[], id: string, messages: Record<string, Message>) {
  if (ids.includes(id)) return ids;
  const m = messages[id];
  const t = m ? Date.parse(m.createdAt) : Date.now();
  let i = ids.length;
  while (i > 0) {
    const prev = messages[ids[i - 1]!];
    if (!prev || Date.parse(prev.createdAt) <= t) break;
    i--;
  }
  const next = ids.slice();
  next.splice(i, 0, id);
  return next;
}

/** The optimistic message (still sending) that `m` — a user message new to the client — confirms. */
export function pendingCopyOf(s: AppState, m: Message): string | null {
  if (m.author.kind !== "user" || m.taskId) return null;
  const ids = s.convMessages[m.conversationId]?.ids ?? [];
  const sig = signature(m);
  return ids.find((id) => s.outbox[id] === "sending" && s.messages[id] && signature(s.messages[id]!) === sig) ?? null;
}

function signature(m: Message) {
  return JSON.stringify(m.parts.map((p) => (p.type === "text" ? p.text.trim() : p.type === "attachment" ? p.attachmentId : p.type)).sort());
}

/** Replace an optimistic message by the server's copy: same list slot, same render key. */
export function swapOptimistic(s: AppState, localId: string, real: Message): Partial<AppState> {
  const messages = { ...s.messages, [real.id]: real };
  delete messages[localId];
  const outbox = { ...s.outbox };
  delete outbox[localId];
  const cur = s.convMessages[real.conversationId];
  const convMessages = cur
    ? { ...s.convMessages, [real.conversationId]: { ...cur, ids: sortIds(cur.ids.map((id) => (id === localId ? real.id : id)), messages) } }
    : s.convMessages;
  return { messages, outbox, convMessages, renderKeys: { ...s.renderKeys, [real.id]: s.renderKeys[localId] ?? localId } };
}
