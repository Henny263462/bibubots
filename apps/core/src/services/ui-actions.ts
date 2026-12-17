import { uiActions, uiResponseText, validateUiForm, type MessagePart, type UiResponse, type UiValue } from "@bibubots/shared";
import type { Core } from "../core.js";
import { HttpError, notFound } from "../util.js";
import type { MessageRow } from "./serialize.js";

/**
 * The person tapped a button / submitted a form / picked an item of a bot's card: lock the card
 * with the answer and post the choice as the person's reply (quoting the card), which wakes the bot.
 */
export async function answerUiAction(core: Core, userId: string, messageId: string, action: string, input: Record<string, UiValue> = {}): Promise<MessageRow> {
  const msg = await core.chat.messageRow(messageId);
  if (!msg) throw notFound("Nachricht");
  const conv = await core.chat.conversationRow(userId, msg.conversationId);
  if (msg.authorKind !== "bot" || !msg.authorId) throw new HttpError(400, "Nur Karten von Bots sind interaktiv.");
  const parts = msg.parts as MessagePart[];
  const matches = (p: MessagePart): p is Extract<MessagePart, { type: "ui" }> => p.type === "ui" && uiActions(p.blocks).has(action);
  const part = parts.find(matches);
  if (!part) throw new HttpError(400, "Diese Aktion gibt es auf der Karte nicht.");
  if (part.response) throw new HttpError(409, "Die Karte ist schon beantwortet.");
  const act = uiActions(part.blocks).get(action)!;
  let values: Record<string, UiValue> | undefined;
  if (act.form) {
    const v = validateUiForm(act.form, input);
    if (!v.ok) throw new HttpError(400, v.error);
    values = v.values;
  }
  const response: UiResponse = { action, label: act.label, ...(values ? { values } : {}), at: new Date().toISOString() };
  const answer = (p: MessagePart): MessagePart => (matches(p) && !p.response ? { ...p, response } : p);

  // A running turn may still hold the message in memory; otherwise update the stored row.
  let updated = msg;
  if (!(await core.orchestrator.patchLiveMessage(msg.id, answer))) {
    updated = await core.chat.updateMessage(msg, { parts: parts.map(answer) }, userId);
  } else {
    updated = (await core.chat.messageRow(msg.id)) ?? msg;
  }

  const reply = await core.chat.createMessage({
    conversationId: conv.id,
    userId,
    author: { kind: "user", id: userId },
    replyToId: msg.id,
    parts: [{ type: "text", text: uiResponseText(act.label, act.form, values) }],
  });
  await core.chat.markRead(userId, conv.id, reply.id);
  if (await core.settings.killed(userId)) {
    core.hub.publish(userId, { type: "toast", level: "warning", text: "Not-Aus ist aktiv: Die Bots antworten nicht." });
  } else {
    await core.orchestrator.onNewMessage(conv, reply, [msg.authorId]);
  }
  return updated;
}
