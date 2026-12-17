import { SPLIT, uiText, type MessagePart } from "@bibubots/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Core } from "../../core.js";
import { messages, undoTokens } from "../../db/schema.js";
import { deferred, logger } from "../../util.js";
import type { ConversationRow } from "../serialize.js";
import { clearPersist, ensureMessage, finalParts, nextBubble, publishUpdated, refreshClosed, schedulePersist, shouldQuote } from "./bubbles.js";
import { NOTE_KEY, REPLY_RE, stripMarkers, stripSilent, type Bubble, type Run, type RunHost } from "./types.js";

const log = logger("orchestrator");

/**
 * Main runs: turn the current working bubble (the steps that led here) into a finished chat message
 * with `text`, then continue in a fresh working bubble.
 * `replyToId` undefined = automatic quote (first message of the turn, see shouldQuote).
 */
export async function postMessage(
  core: Core,
  run: Run,
  text: string,
  opts: { replyToId?: string | null; push: boolean; extra?: MessagePart[] },
): Promise<Bubble> {
  const conversationId = run.conversationId!;
  const b = run.bubble;
  clearPersist(b);
  let replyToId = opts.replyToId;
  if (replyToId === undefined) {
    replyToId = run.sent.length === 0 && run.replyTrigger && (await shouldQuote(core, conversationId, run.replyTrigger)) ? run.replyTrigger.id : null;
  }
  b.replyToId = replyToId;
  if (text) b.parts.push({ type: "text", text });
  if (opts.extra?.length) b.parts.push(...opts.extra);
  b.sealed = true;
  const parts = finalParts(b);
  const old = b.message;
  if (old && !(await hasNewerMessage(core, conversationId, old.id))) {
    if (old.replyToId !== replyToId) await core.db.update(messages).set({ replyToId }).where(eq(messages.id, old.id));
    b.message = await core.chat.updateMessage(old, { parts, status: "done" }, run.userId);
  } else {
    // Created now, so it sits below everything that arrived while the bot was working.
    b.message = await core.chat.createMessage({
      conversationId,
      userId: run.userId,
      author: { kind: "bot", id: run.botId },
      replyToId,
      parts,
      status: "done",
      silentPreview: true,
    });
    if (old) await dropWorkingMessage(core, run, old.id, b.message.id);
  }
  const preview = text || extraPreview(opts.extra ?? []);
  b.visible = preview;
  await core.chat.touchConversation(conversationId, parts);
  run.sent.push(b);
  nextBubble(run);
  if (opts.push) void pushFor(core, run.userId, run.botId, conversationId, preview);
  return b;
}

/** Push/preview text for a message without text: its card or its files. */
export function extraPreview(parts: MessagePart[]): string {
  const ui = parts.find((p) => p.type === "ui");
  if (ui && ui.type === "ui") return uiText(ui.blocks).split("\n")[0] || "Karte";
  const files = parts.filter((p) => p.type === "attachment");
  if (files.length === 1 && files[0]!.type === "attachment") return `📎 ${files[0]!.name}`;
  if (files.length > 1) return `📎 ${files.length} Dateien`;
  return "";
}

async function hasNewerMessage(core: Core, conversationId: string, id: string): Promise<boolean> {
  const [row] = await core.db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), isNull(messages.taskId), gt(messages.id, id)))
    .limit(1);
  return Boolean(row);
}

/** Delete a superseded working message; undo buttons of its notices move to the new message. */
async function dropWorkingMessage(core: Core, run: Run, oldId: string, newId: string) {
  await core.db.update(undoTokens).set({ messageId: newId }).where(eq(undoTokens.messageId, oldId));
  const row = await core.chat.messageRow(oldId);
  if (row) await core.chat.deleteMessage(row, run.userId);
}

async function pushFor(core: Core, userId: string, botId: string | null, conversationId: string, text: string) {
  try {
    if (core.hub.isFocused(userId, conversationId)) return;
    const conv = await core.chat.conversationById(conversationId);
    if (!conv || (conv.settings as { muted?: boolean } | null)?.muted) return;
    const bot = botId ? await core.bots.byId(botId) : undefined;
    await core.push.botMessage(userId, bot?.name ?? "Bot", text, conversationId);
  } catch (e) {
    log.debug(`push failed: ${String(e)}`);
  }
}

/** Steps still in the working bubble after the last sent message are attached to that message. */
export async function attachTrailing(core: Core, run: Run, w: Bubble, last: Bubble) {
  clearPersist(w);
  w.sealed = true;
  const steps = finalParts(w);
  if (w.message) await dropWorkingMessage(core, run, w.message.id, last.message!.id);
  w.message = null;
  if (!steps.length) return;
  last.parts.push(...steps);
  await refreshClosed(core, run, last);
}

/** Fallback answer of a main turn without send_message: the final assistant text, if any. */
export function fallbackAnswer(run: Run): { key: string | null; chunks: { text: string; replyRef: string | null }[] } | null {
  const entries = [...run.rawText.entries()];
  const final = run.finalText?.trim() || entries[entries.length - 1]?.[1]?.trim() || "";
  if (!stripMarkers(final)) return null;
  const key = entries.find(([, t]) => t.trim() === final)?.[0] ?? entries[entries.length - 1]?.[0] ?? null;
  const chunks = final
    .split(SPLIT)
    .map((chunk) => {
      const m = REPLY_RE.exec(chunk);
      return { text: stripSilent(m ? chunk.slice(m[0].length) : chunk), replyRef: m ? m[1]! : null };
    })
    .filter((c) => c.text.length > 0);
  return chunks.length ? { key, chunks } : null;
}

/** Post the fallback answer: the note that holds the same text leaves the worklog. */
export async function postFallback(core: Core, run: Run) {
  const answer = fallbackAnswer(run);
  if (!answer) return;
  if (answer.key !== null) {
    const idx = run.bubble.thinkingKeys.get(`${NOTE_KEY}${answer.key}`);
    const part = idx !== undefined ? run.bubble.parts[idx] : undefined;
    if (part?.type === "thinking") part.text = "";
  }
  for (const [i, c] of answer.chunks.entries()) {
    const target = c.replyRef ? await core.chat.resolveMessageRef(run.conversationId!, c.replyRef) : null;
    await postMessage(core, run, c.text, { ...(target ? { replyToId: target.id } : {}), push: i === answer.chunks.length - 1 });
  }
}

/**
 * `send_message` from the MCP gateway: post into the running main turn of this bot/session (ordered
 * with its events). Without a running turn the message is posted on its own.
 */
export async function sendMessage(
  host: RunHost,
  opts: { userId: string; botId: string; sessionKey: string; conversationId: string; text: string; replyTo?: string; extra?: MessagePart[] },
): Promise<{ messageId: string; note: string }> {
  const { core } = host;
  const text = stripMarkers(opts.text);
  const extra = opts.extra ?? [];
  if (!text && !extra.length) throw new Error("Leere Nachricht: schick Text oder gar nichts.");
  let note = "";
  let replyToId: string | null | undefined;
  if (opts.replyTo) {
    const target = await core.chat.resolveMessageRef(opts.conversationId, opts.replyTo);
    if (target) replyToId = target.id;
    else note = ` Zitat ${opts.replyTo} nicht gefunden, ohne Zitat gesendet.`;
  }
  const run = [...host.runs.values()].find(
    (r) => r.kind === "main" && r.botId === opts.botId && r.sessionKey === opts.sessionKey && r.conversationId === opts.conversationId && !r.ended,
  );
  if (run) {
    const d = deferred<string | null>();
    host.enqueue(run, async () => {
      if (run.ended) return d.resolve(null);
      const b = await postMessage(core, run, text, { ...(replyToId !== undefined ? { replyToId } : {}), push: true, extra });
      d.resolve(b.message!.id);
    });
    void run.done.promise.then(() => d.resolve(null));
    const id = await d.promise;
    if (id) return { messageId: id, note };
  }
  const conv = await core.chat.conversationById(opts.conversationId);
  if (!conv) throw new Error("Chat nicht gefunden.");
  const msg = await core.chat.createMessage({
    conversationId: conv.id,
    userId: opts.userId,
    author: { kind: "bot", id: opts.botId },
    replyToId: replyToId ?? null,
    parts: [...(text ? [{ type: "text" as const, text }] : []), ...extra],
  });
  void pushFor(core, opts.userId, opts.botId, conv.id, text || extraPreview(extra));
  void host.onNewMessage(conv as ConversationRow, msg).catch((e) => log.warn("wake after bot message failed", e));
  return { messageId: msg.id, note };
}

/** Append a notice to the running main-session answer of this bot/session. Returns the message id or null. */
export async function attachNotice(host: RunHost, botId: string, sessionKey: string, part: MessagePart): Promise<string | null> {
  const run = [...host.runs.values()].find((r) => r.kind === "main" && r.botId === botId && r.sessionKey === sessionKey && !r.ended);
  if (!run) return null;
  const d = deferred<string | null>();
  host.enqueue(run, async () => {
    if (run.ended) return d.resolve(null);
    const b = run.bubble;
    const msg = await ensureMessage(host.core, run, b);
    if (!msg) return d.resolve(null);
    b.parts.push(part);
    publishUpdated(host.core, run, b);
    schedulePersist(host.core, b);
    d.resolve(msg.id);
  });
  void run.done.promise.then(() => d.resolve(null));
  return d.promise;
}

/** Change parts of a message that a running turn still holds in memory. False if no run holds it. */
export async function patchLiveMessage(host: RunHost, messageId: string, fn: (p: MessagePart) => MessagePart): Promise<boolean> {
  return patchLiveParts(host, messageId, (parts) => parts.map(fn));
}

/** Like patchLiveMessage, but may add or drop parts (card edits replacing the text above the card). */
export async function patchLiveParts(host: RunHost, messageId: string, fn: (parts: MessagePart[]) => MessagePart[]): Promise<boolean> {
  for (const run of host.runs.values()) {
    for (const b of run.bubbles) {
      if (b.message?.id !== messageId) continue;
      b.parts = fn(b.parts);
      if (b.sealed) await refreshClosed(host.core, run, b);
      else {
        publishUpdated(host.core, run, b);
        schedulePersist(host.core, b);
      }
      return true;
    }
  }
  return false;
}
