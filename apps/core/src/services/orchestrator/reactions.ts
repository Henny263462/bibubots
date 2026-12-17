import { SILENT, type MessagePart } from "@bibubots/shared";
import type { Core } from "../../core.js";
import { errorMessage, logger, shortRef, truncate } from "../../util.js";
import { textOf, type MessageRow } from "../serialize.js";
import { userName } from "./context.js";

const log = logger("orchestrator");

interface Pending {
  userId: string;
  botId: string;
  conversationId: string;
  items: { messageId: string; emoji: string }[];
  timer: NodeJS.Timeout;
}

/**
 * Reactions of the person to bot messages become a [System] input for the bot, debounced so quick
 * changes and several reactions arrive as one event. Bots never get notices for bot reactions (no loops).
 */
export class ReactionNotices {
  private queue = new Map<string, Pending>();

  constructor(
    private core: Core,
    private systemInput: (userId: string, botId: string, text: string, conversationId?: string) => Promise<void>,
  ) {}

  onUserReaction(userId: string, msg: MessageRow, emoji: string) {
    if (msg.authorKind !== "bot" || !msg.authorId || msg.taskId) return;
    const key = `${msg.authorId}:${msg.conversationId}`;
    let q = this.queue.get(key);
    if (q) clearTimeout(q.timer);
    else {
      q = { userId, botId: msg.authorId, conversationId: msg.conversationId, items: [], timer: undefined as unknown as NodeJS.Timeout };
      this.queue.set(key, q);
    }
    q.items = q.items.filter((i) => !(i.messageId === msg.id && i.emoji === emoji));
    q.items.push({ messageId: msg.id, emoji });
    const entry = q;
    entry.timer = setTimeout(() => {
      this.queue.delete(key);
      void this.flush(entry).catch((e) => log.warn(`reaction notice failed: ${errorMessage(e)}`));
    }, 2_500);
  }

  private async flush(q: Pending) {
    const ids = [...new Set(q.items.map((i) => i.messageId))];
    const current = await this.core.chat.reactionsFor(ids);
    const lines: string[] = [];
    for (const it of q.items) {
      // Only reactions that still exist (the person may have taken it back).
      const still = (current.get(it.messageId) ?? []).some((r) => r.emoji === it.emoji && r.actor.kind === "user" && r.actor.id === q.userId);
      if (!still) continue;
      const row = await this.core.chat.messageRow(it.messageId);
      const preview = row ? truncate(textOf(row.parts as MessagePart[]).replace(/\s+/g, " "), 120) : "";
      lines.push(`${it.emoji} auf deine Nachricht ${shortRef(it.messageId)}${preview ? ` („${preview}“)` : ""}`);
    }
    if (!lines.length) return;
    const name = await userName(this.core, q.userId);
    const text = [
      `${name} hat reagiert:`,
      ...lines.map((l) => `- ${l}`),
      `Geh darauf ein wie ein Mensch im Chat: eine kurze Nachricht mit \`send_message\` oder eine Reaktion mit \`chat_react\` – je nachdem, was passt. Wenn wirklich nichts passt, schick nichts und antworte exakt mit ${SILENT}.`,
    ].join("\n");
    await this.systemInput(q.userId, q.botId, text, q.conversationId);
  }

  shutdown() {
    for (const q of this.queue.values()) clearTimeout(q.timer);
    this.queue.clear();
  }
}
