"use client";

import type { Conversation } from "@bibubots/shared";
import { toast } from "sonner";
import { useApp } from "@/store/app";
import { api } from "./api";
import { errorMessage } from "./utils";

/** Pinned chats first (newest pin on top), then by last activity. */
export function compareConversations(a: Conversation, b: Conversation): number {
  const pa = a.pinnedAt ? Date.parse(a.pinnedAt) : 0;
  const pb = b.pinnedAt ? Date.parse(b.pinnedAt) : 0;
  if (pa || pb) return pb - pa;
  return Date.parse(b.lastMessageAt ?? b.createdAt) - Date.parse(a.lastMessageAt ?? a.createdAt);
}

/** Pin or unpin a chat (optimistic, rolled back on error). */
export async function setChatPinned(c: Conversation, pinned: boolean): Promise<void> {
  const st = useApp.getState();
  const prev = st.conversations[c.id];
  st.upsertConversation({ ...c, pinnedAt: pinned ? new Date().toISOString() : null });
  try {
    const updated = await api.call("PATCH /api/conversations/:id", { params: { id: c.id }, body: { pinned } });
    useApp.getState().upsertConversation(updated);
  } catch (err) {
    if (prev) useApp.getState().upsertConversation(prev);
    toast.error(errorMessage(err));
  }
}
