import { SILENT, uiActions, uiResponseText, validateUiForm, type MessagePart, type UiPart, type UiResponse, type UiValue } from "@bibubots/shared";
import type { Core } from "../core.js";
import { HttpError, notFound, shortRef } from "../util.js";
import { userName } from "./orchestrator/context.js";
import type { MessageRow } from "./serialize.js";

type UiMessagePart = Extract<MessagePart, { type: "ui" }>;

/** Change the parts of a stored or still streaming message; returns the fresh row. */
export async function rewriteParts(core: Core, msg: MessageRow, userId: string, fn: (parts: MessagePart[]) => MessagePart[]): Promise<MessageRow> {
  if (await core.orchestrator.patchLiveParts(msg.id, fn)) return (await core.chat.messageRow(msg.id)) ?? msg;
  return core.chat.updateMessage(msg, { parts: fn(msg.parts as MessagePart[]) }, userId);
}

/**
 * The person tapped a button / submitted a form / picked an item of a bot's card. A normal card
 * locks with the answer; a live card stays open. The bot learns about it through a silent system
 * note (no chat message) and may answer or update the card with update_ui.
 */
export async function answerUiAction(core: Core, userId: string, messageId: string, action: string, input: Record<string, UiValue> = {}): Promise<MessageRow> {
  const msg = await core.chat.messageRow(messageId);
  if (!msg) throw notFound("Nachricht");
  const conv = await core.chat.conversationRow(userId, msg.conversationId);
  if (msg.authorKind !== "bot" || !msg.authorId) throw new HttpError(400, "Nur Karten von Bots sind interaktiv.");
  const parts = msg.parts as MessagePart[];
  const matches = (p: MessagePart): p is UiMessagePart => p.type === "ui" && uiActions(p.blocks).has(action);
  const part = parts.find(matches);
  if (!part) throw new HttpError(400, "Diese Aktion gibt es auf der Karte nicht.");
  if (part.response && !part.live) throw new HttpError(409, "Die Karte ist schon beantwortet.");
  const act = uiActions(part.blocks).get(action)!;
  let values: Record<string, UiValue> | undefined;
  if (act.form) {
    const v = validateUiForm(act.form, input);
    if (!v.ok) throw new HttpError(400, v.error);
    values = v.values;
  }
  const response: UiResponse = { action, label: act.label, ...(values ? { values } : {}), at: new Date().toISOString() };
  const mark = (p: UiPart): UiPart => (p.live ? { ...p, last: response } : { ...p, response });
  const updated = await rewriteParts(core, msg, userId, (ps) => ps.map((p) => (matches(p) && (p.live || !p.response) ? mark(p) : p)));

  if (await core.settings.killed(userId)) {
    core.hub.publish(userId, { type: "toast", level: "warning", text: "Not-Aus ist aktiv: Die Bots antworten nicht." });
    return updated;
  }
  const name = await userName(core, userId);
  const ref = shortRef(msg.id);
  const what = uiResponseText(act.label, act.form, values);
  const hint = part.live
    ? `Die Karte ist live: halte sie mit \`update_ui\` (message „${ref}“) aktuell, z. B. Eintrag abhaken, hinzufügen oder entfernen. Schreib nur zusätzlich eine Nachricht, wenn es wirklich nötig ist; sonst antworte nach dem Update exakt mit ${SILENT}.`
    : `Mach damit weiter, als hätte ${name} dir das geschrieben. Passe die Karte bei Bedarf mit \`update_ui\` an (z. B. Ergebnis zeigen).`;
  const text = [`${name} hat auf deiner Karte ${ref} geantwortet (im Chat nicht als Nachricht sichtbar):`, what, hint].join("\n");
  await core.orchestrator.systemInput(userId, msg.authorId, text, conv.id);
  return updated;
}
