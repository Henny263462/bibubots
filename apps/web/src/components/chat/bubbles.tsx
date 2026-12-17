"use client";

import type { Message, MessagePart } from "@bibubots/shared";
import type { ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";
import { ApprovalCardById } from "./approval-card";
import { Markdown } from "./markdown";
import { AttachmentView, Thinking } from "./message-parts";
import { NoticePart } from "./notice-part";
import { QuoteBlock } from "./quote";
import { SuggestionCard } from "./suggestion-card";
import { TaskCard } from "./task-card";
import { ToolStep } from "./tool-step";
import { UiCard } from "./ui/ui-card";
import { stepParts } from "./worklog";

type ToolPart = Extract<MessagePart, { type: "tool" }>;
type InlineStep = ToolPart | Extract<MessagePart, { type: "thinking" }>;

export type StackPos = { first: boolean; last: boolean };
export const SOLO: StackPos = { first: true, last: true };

/** Grouped corner radii (iMessage/WhatsApp): the corner on the avatar side is tighter. */
function bubbleRadius(side: "left" | "right", first: boolean) {
  return side === "left" ? cn("rounded-[20px] rounded-bl-[6px]", !first && "rounded-tl-[6px]") : cn("rounded-[20px] rounded-br-[6px]", !first && "rounded-tr-[6px]");
}

/**
 * Bubbles size to their content; the cap is relative to the row's content column (which never
 * shrink-wraps), so short text stays compact and long text wraps at a readable width.
 */
const BUBBLE = "bubble relative w-fit min-w-0 max-w-[86%] px-3.5 py-2 text-[15px] leading-[1.45] sm:max-w-[min(78%,560px)]";

/** What a bot message shows in the chat; the list uses it to lay out stacks. */
export function botLayout(m: Message, showSteps: boolean) {
  const hasText = m.parts.some((p) => p.type === "text" && p.text.length > 0);
  const other = m.parts.some(
    (p) =>
      p.type === "attachment" ||
      p.type === "ui" ||
      p.type === "task" ||
      p.type === "approval" ||
      p.type === "suggestion" ||
      (showSteps && (p.type === "notice" || p.type === "tool" || p.type === "thinking")),
  );
  return { bubble: hasText, visible: hasText || other || m.status === "error", steps: stepParts(m.parts).length };
}


// ----- Bot bubbles -----
// Bot messages arrive complete (send_message tool). A running turn is a "streaming" message with
// only tool/thinking parts: it shows nothing here (WorkStatus above the composer covers it).

type Seg =
  | { kind: "bubble"; texts: { text: string; index: number }[]; key: string }
  | { kind: "steps"; parts: InlineStep[]; key: string }
  | { kind: "card"; part: MessagePart; key: string };

function toSegments(parts: MessagePart[], showSteps: boolean): Seg[] {
  const out: Seg[] = [];
  parts.forEach((p, i) => {
    const last = out[out.length - 1];
    if (p.type === "text") {
      if (!p.text) return;
      if (last?.kind === "bubble") last.texts.push({ text: p.text, index: i });
      else out.push({ kind: "bubble", texts: [{ text: p.text, index: i }], key: `b${i}` });
    } else if (p.type === "tool" || p.type === "thinking") {
      if (!showSteps) return;
      if (last?.kind === "steps") last.parts.push(p);
      else out.push({ kind: "steps", parts: [p], key: `s${i}` });
    } else if (p.type === "notice" && !showSteps) {
      return;
    } else out.push({ kind: "card", part: p, key: `c${i}` });
  });
  return out;
}

export function BotBody({ message, showSteps, pos, onJump }: { message: Message; showSteps: boolean; pos: StackPos; onJump?: (id: string) => void }) {
  const streaming = message.status === "streaming";
  const segs = toSegments(message.parts, showSteps);
  const firstBubble = segs.find((s) => s.kind === "bubble");
  const lastPart = message.parts.length - 1;

  return (
    <>
      {message.replyToId && !firstBubble ? (
        <QuoteBlock replyToId={message.replyToId} onJump={onJump} tone="bot" className="w-[min(86%,340px)]" />
      ) : null}
      {segs.map((s) => {
        if (s.kind === "bubble") {
          return (
            <div key={s.key} data-bubble className={cn(BUBBLE, "bubble-bot has-[.code-block]:w-full", bubbleRadius("left", pos.first && s === firstBubble))}>
              {message.replyToId && s === firstBubble ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} tone="bot" className="mb-1.5" /> : null}
              <div className="flex flex-col gap-2">
                {s.texts.map((t) => (
                  <Markdown key={t.index} text={t.text} />
                ))}
              </div>
            </div>
          );
        }
        if (s.kind === "steps") {
          return (
            <div key={s.key} className="flex min-w-0 flex-col self-stretch pl-1">
              {s.parts.map((p, i) =>
                p.type === "tool" ? (
                  <ToolStep key={p.callId} part={p} />
                ) : (
                  <Thinking key={`th${i}`} text={p.text} streaming={streaming && p === message.parts[lastPart]} />
                ),
              )}
            </div>
          );
        }
        const p = s.part;
        switch (p.type) {
          case "attachment":
            return <AttachmentView key={s.key} part={p} />;
          case "ui":
            return <UiCard key={s.key} message={message} part={p} />;
          case "task":
            return (
              <div key={s.key} className="w-full max-w-[min(100%,480px)]">
                <TaskCard taskId={p.taskId} />
              </div>
            );
          case "approval":
            return (
              <div key={s.key} className="w-full max-w-[min(100%,480px)]">
                <ApprovalCardById approvalId={p.approvalId} />
              </div>
            );
          case "suggestion":
            return <SuggestionCard key={s.key} part={p} />;
          case "notice":
            return (
              <div key={s.key} className="pl-1">
                <NoticePart kind={p.kind} text={p.text} undoToken={p.undoToken} />
              </div>
            );
          default:
            return null;
        }
      })}
      {message.status === "error" ? <div className="pl-1 text-[12.5px] text-danger">Antwort abgebrochen.</div> : null}
    </>
  );
}

function highlightMentions(text: string, names: string[]): ReactNode {
  if (!names.length || !text.includes("@")) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  const re = new RegExp(`(@(?:${escaped.join("|")}))`, "gi");
  return text.split(re).map((chunk, i) => (i % 2 === 1 ? <span key={i} className="font-semibold">{chunk}</span> : chunk));
}

// ----- User bubble -----

export function UserBody({ message, pos, onJump }: { message: Message; pos: StackPos; onJump?: (id: string) => void }) {
  const botNames = useApp(useShallow((s) => Object.values(s.bots).map((b) => b.name)));
  const atts = message.parts.filter((p): p is Extract<MessagePart, { type: "attachment" }> => p.type === "attachment");
  const text = partsText(message.parts);
  return (
    <>
      {message.replyToId && !text ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} tone="bot" className="w-[min(86%,340px)]" /> : null}
      {atts.length ? (
        <div className="flex max-w-[86%] flex-wrap justify-end gap-1.5 sm:max-w-[min(78%,560px)]">
          {atts.map((a) => (
            <AttachmentView key={a.attachmentId} part={a} />
          ))}
        </div>
      ) : null}
      {text ? (
        <div data-bubble className={cn(BUBBLE, "bubble-user", bubbleRadius("right", pos.first))}>
          {message.replyToId ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} tone="user" className="mb-1.5" /> : null}
          <div className="selectable break-words whitespace-pre-wrap">{highlightMentions(text, botNames)}</div>
        </div>
      ) : null}
    </>
  );
}
