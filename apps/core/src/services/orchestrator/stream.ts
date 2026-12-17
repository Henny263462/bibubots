import { SILENT, SPLIT, type MessagePart } from "@bibubots/shared";
import type { Core } from "../../core.js";
import { ensureMessage, isFirstText, partText, releaseHeld, schedulePersist } from "./bubbles.js";
import { NOTE_KEY, REPLY_PREFIX, stripMarkers, type Bubble, type Run } from "./types.js";

/**
 * Streaming of harness text into bubbles.
 * - task/oneshot runs: text deltas are the answer (split markers become paragraph breaks).
 * - main runs: free text is only the bot's note; it is kept as a thinking part (worklog). Chat
 *   messages come from `send_message` (see send.ts) or the fallback at the end of the turn.
 */
export async function onText(core: Core, run: Run, key: string, delta: string) {
  const full = (run.rawText.get(key) ?? "") + delta;
  run.rawText.set(key, full);
  if (run.kind === "main") {
    // Withhold a note while it may still be exactly [[silent]]; then append everything not yet shown.
    if (markerPending(full, false)) return;
    const shown = run.notes.get(key) ?? 0;
    run.notes.set(key, full.length);
    await appendVisible(core, run, `${NOTE_KEY}${key}`, full.slice(shown), false);
    return;
  }
  let buf = (run.splitCarry.get(key) ?? "") + delta;
  run.splitCarry.delete(key);
  for (;;) {
    const i = buf.indexOf(SPLIT);
    if (i < 0) break;
    await appendVisible(core, run, key, buf.slice(0, i), true);
    await appendVisible(core, run, key, "\n\n", true);
    buf = buf.slice(i + SPLIT.length);
  }
  for (let k = Math.min(buf.length, SPLIT.length - 1); k > 0; k--) {
    if (SPLIT.startsWith(buf.slice(-k))) {
      run.splitCarry.set(key, buf.slice(-k));
      buf = buf.slice(0, -k);
      break;
    }
  }
  if (buf) await appendVisible(core, run, key, buf, true);
}

/** Flush withheld partial split markers (they were plain text after all). */
export async function flushCarry(core: Core, run: Run, key?: string) {
  for (const [k, rest] of [...run.splitCarry]) {
    if (key !== undefined && k !== key) continue;
    run.splitCarry.delete(k);
    await appendVisible(core, run, k, rest, true);
  }
}

/** Append to the current bubble and publish what may be shown now. */
export async function appendVisible(core: Core, run: Run, key: string, text: string, isText: boolean) {
  if (!text) return;
  const b = run.bubble;
  if (run.kind === "oneshot") {
    appendText(b, key, text, isText);
    return;
  }
  const msg = await ensureMessage(core, run, b);
  if (!msg) return;
  const { index, publish } = appendText(b, key, text, isText);
  let out = publish;
  if (out === null && isText && b.held.has(index) && !markerPending(partText(b, index), run.kind === "main" && isFirstText(b, index))) {
    out = await releaseHeld(core, run, b, index, true);
  }
  if (out !== null && out.length > 0) {
    core.hub.publish(run.userId, {
      type: "message.delta",
      conversationId: msg.conversationId,
      messageId: msg.id,
      partIndex: index,
      partType: isText ? "text" : "thinking",
      text: out,
    });
  }
  schedulePersist(core, b);
}

/** True while the text could still turn out to be a marker: exactly [[silent]] or a leading [[reply:#ref]]. */
export function markerPending(text: string, allowReply: boolean): boolean {
  const t = text.trimStart();
  if (t.length === 0) return true;
  if (t.trimEnd().length <= SILENT.length && SILENT.startsWith(t.trimEnd())) return true;
  if (allowReply) {
    if (t.length < REPLY_PREFIX.length && REPLY_PREFIX.startsWith(t)) return true;
    if (t.startsWith(REPLY_PREFIX) && !t.includes("]]") && t.length < 64) return true;
  }
  return false;
}

/** Append streamed text to a bubble; returns what may be published now (withholds possible markers). */
export function appendText(b: Bubble, key: string, text: string, isText: boolean): { index: number; publish: string | null } {
  const map = isText ? b.textKeys : b.thinkingKeys;
  let index = map.get(key);
  if (index === undefined) {
    text = text.replace(/^\s+/, "");
    if (!text) return { index: -1, publish: null };
    b.parts.push(isText ? { type: "text", text: "" } : { type: "thinking", text: "" });
    index = b.parts.length - 1;
    map.set(key, index);
    if (isText) b.held.add(index);
  }
  const part = b.parts[index]!;
  if (part.type !== "text" && part.type !== "thinking") return { index, publish: null };
  part.text += text;
  if (!isText) return { index, publish: text };
  // Withheld parts are released by the caller once they cannot become a marker anymore.
  if (b.held.has(index)) return { index, publish: null };
  return { index, publish: text };
}

/** Text of all bubbles of a run (markers stripped). */
export function runText(run: Run): string {
  return run.bubbles
    .flatMap((b) => b.parts)
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => stripMarkers(p.text))
    .filter(Boolean)
    .join("\n");
}

/** text.done: append what the deltas missed, flush split carry, release a finished withheld part. */
export async function onTextDone(core: Core, run: Run, key: string, full: string | undefined, publish: (b: Bubble) => void) {
  const raw = run.rawText.get(key) ?? "";
  if (full && full.startsWith(raw) && full.length > raw.length) await onText(core, run, key, full.slice(raw.length));
  if (run.kind === "main") return;
  await flushCarry(core, run, key);
  const b = run.bubble;
  const idx = b.textKeys.get(key);
  if (idx !== undefined && b.held.has(idx) && !markerPending(partText(b, idx), false)) {
    await releaseHeld(core, run, b, idx, false);
    publish(b);
  }
}
