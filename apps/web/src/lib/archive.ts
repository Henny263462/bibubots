"use client";

import type { Bot, Conversation } from "@bibubots/shared";
import { toast } from "sonner";
import { useApp } from "@/store/app";
import { api } from "./api";
import { errorMessage } from "./utils";

/** A chat counts as archived when the chat itself is, or (direct chats) its bot is. */
export function isArchived(c: Conversation, bots: Record<string, Bot>): boolean {
  if (c.archived) return true;
  return c.kind === "direct" && !!c.botId && !!bots[c.botId]?.archivedAt;
}

/**
 * Archive or restore a chat (optimistic). Restoring a direct chat also restores
 * its bot if the bot itself was archived.
 */
export async function setChatArchived(c: Conversation, archived: boolean): Promise<void> {
  const st = useApp.getState();
  const prev = st.conversations[c.id];
  st.upsertConversation({ ...c, archived });
  try {
    const updated = await api.call("PATCH /api/conversations/:id", { params: { id: c.id }, body: { archived } });
    useApp.getState().upsertConversation(updated);
    const bot = c.kind === "direct" && c.botId ? useApp.getState().bots[c.botId] : undefined;
    if (!archived && bot?.archivedAt) {
      const restored = await api.call("PATCH /api/bots/:id", { params: { id: bot.id }, body: { archived: false } });
      useApp.getState().upsertBot(restored);
    }
    if (archived) {
      toast("Chat archiviert", {
        action: { label: "Rückgängig", onClick: () => void setChatArchived(updated, false) },
      });
    }
  } catch (err) {
    if (prev) useApp.getState().upsertConversation(prev);
    toast.error(errorMessage(err));
  }
}
