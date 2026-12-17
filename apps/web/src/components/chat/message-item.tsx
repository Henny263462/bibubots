"use client";

import type { Message, MessagePart } from "@bibubots/shared";
import { Copy, CornerUpLeft, ListTree, RotateCw, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo } from "react";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Emoji } from "@/components/ui/emoji";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/menu";
import { QUICK_REACTIONS } from "@/lib/labels";
import { cn, formatTime } from "@/lib/utils";
import { useApp } from "@/store/app";
import { ApprovalCardById } from "./approval-card";
import { botLayout, BotBody, SOLO, UserBody, type StackPos } from "./bubbles";
import { copyMessage, deleteMessage, HoverBar } from "./hover-bar";
import { Markdown } from "./markdown";
import { AttachmentView, Thinking } from "./message-parts";
import { NoticePart } from "./notice-part";
import { ReactionPill, toggleReaction } from "./reactions";
import { retrySend } from "./send";
import { TaskCard } from "./task-card";
import { ToolStep } from "./tool-step";
import { StepsLink } from "./worklog";
import { SuggestionCard } from "./suggestion-card";

export { botLayout, type StackPos } from "./bubbles";
export { toggleReaction } from "./reactions";

type ToolPart = Extract<MessagePart, { type: "tool" }>;

type Block =
  | { kind: "part"; part: MessagePart; index: number }
  | { kind: "tools"; parts: ToolPart[]; index: number };

function toBlocks(parts: MessagePart[]): Block[] {
  const out: Block[] = [];
  parts.forEach((p, i) => {
    const last = out[out.length - 1];
    if (p.type === "tool") {
      if (last?.kind === "tools") last.parts.push(p);
      else out.push({ kind: "tools", parts: [p], index: i });
    } else out.push({ kind: "part", part: p, index: i });
  });
  return out;
}

// ----- Plain (system lines, task transcript): steps inline, no bubbles -----

function PlainBody({ message }: { message: Message }) {
  const streaming = message.status === "streaming";
  const blocks = toBlocks(message.parts);
  const lastTextIndex = message.parts.map((p) => p.type).lastIndexOf("text");
  const caretOnLast = streaming && lastTextIndex === message.parts.length - 1;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {blocks.map((b) => {
        if (b.kind === "tools") {
          return (
            <div key={`t${b.index}`} className="flex flex-col">
              {b.parts.map((p) => (
                <ToolStep key={p.callId} part={p} />
              ))}
            </div>
          );
        }
        const p = b.part;
        switch (p.type) {
          case "text":
            if (!p.text && !(caretOnLast && b.index === lastTextIndex)) return null;
            return (
              <div key={b.index} className={cn(caretOnLast && b.index === lastTextIndex && "streaming-caret")}>
                {p.text ? <Markdown text={p.text} /> : <span className="caret-host" />}
              </div>
            );
          case "thinking":
            return <Thinking key={b.index} text={p.text} streaming={streaming && b.index === message.parts.length - 1} />;
          case "attachment":
            return <AttachmentView key={b.index} part={p} />;
          case "task":
            return <TaskCard key={b.index} taskId={p.taskId} />;
          case "approval":
            return <ApprovalCardById key={b.index} approvalId={p.approvalId} />;
          case "suggestion":
            return <SuggestionCard key={b.index} part={p} />;
          case "notice":
            return <NoticePart key={b.index} kind={p.kind} text={p.text} undoToken={p.undoToken} />;
          default:
            return null;
        }
      })}
      {streaming && message.parts.length === 0 ? (
        <div className="streaming-caret">
          <span className="caret-host" />
        </div>
      ) : null}
      {message.status === "error" ? <div className="text-[12.5px] text-danger">Antwort abgebrochen.</div> : null}
    </div>
  );
}

/**
 * Renders the parts of a message. "plain" keeps steps inline without bubbles (system lines, task
 * transcript); chat rows use the bubble layout in `MessageRow`.
 */
export function MessageBody({ message, variant, onJump }: { message: Message; variant: "plain" | "user"; onJump?: (id: string) => void }) {
  return variant === "user" ? (
    <div className="flex w-full min-w-0 flex-col items-end gap-1.5">
      <UserBody message={message} pos={SOLO} onJump={onJump} />
    </div>
  ) : (
    <PlainBody message={message} />
  );
}

// ---------- Row ----------

const ENTER = { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] } as const;

export const MessageRow = memo(function MessageRow({
  message,
  mine,
  onJump,
  animateIn,
  pos = SOLO,
  showAvatar = false,
  groupKey,
  groupSteps = 0,
}: {
  message: Message;
  mine: boolean;
  onJump?: (id: string) => void;
  animateIn: boolean;
  pos?: StackPos;
  /** Bot rows: avatar next to the last visible bubble of a stack. */
  showAvatar?: boolean;
  /** Bot rows: ids of the whole stack ("a,b,c"), for one combined worklog. */
  groupKey?: string;
  /** Bot rows: number of steps across the stack. */
  groupSteps?: number;
}) {
  const setReplyTo = useApp((s) => s.setReplyTo);
  const openWorklog = useApp((s) => s.openWorklog);
  const outbox = useApp((s) => s.outbox[message.id]);
  const showSteps = useApp((s) => s.settings?.showToolSteps ?? false);

  const botId = message.author.kind === "bot" ? message.author.id : null;
  const worklogIds = groupKey ? groupKey.split(",") : [message.id];
  const layout = mine ? null : botLayout(message, showSteps);
  const worklogCount = groupKey ? groupSteps : (layout?.steps ?? 0);
  const openSteps = worklogCount > 0 ? () => openWorklog(worklogIds) : undefined;

  // A finished bot message with nothing visible (only hidden steps): the stack footer links its steps.
  if (layout && !layout.visible) return null;

  const hasReactions = message.reactions.length > 0;

  const content = mine ? (
    <motion.div
      id={`msg-${message.id}`}
      initial={animateIn ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={ENTER}
      className="group/msg relative flex flex-col items-end"
    >
      <div className={cn("relative flex w-full min-w-0 flex-col items-end gap-1.5", hasReactions && "mb-[18px]", outbox === "sending" && "opacity-70")}>
        <UserBody message={message} pos={pos} onJump={onJump} />
        <AnimatePresence initial={false}>{hasReactions ? <ReactionPill key="reactions" message={message} side="right" /> : null}</AnimatePresence>
      </div>
      {outbox === "failed" ? (
        <button onClick={() => retrySend(message.id)} className="mt-1 inline-flex items-center gap-1 text-[12px] text-danger hover:underline">
          <RotateCw className="size-3" /> Nicht gesendet · Erneut versuchen
        </button>
      ) : null}
      {!outbox ? <HoverBar message={message} side="right" /> : null}
    </motion.div>
  ) : (
    <motion.div
      id={`msg-${message.id}`}
      initial={animateIn ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={ENTER}
      className={cn("group/msg relative flex items-end gap-2", hasReactions && "mb-[18px]")}
    >
      <div className="relative z-[1] w-7 shrink-0">{showAvatar && botId ? <BotAvatar botId={botId} size={28} /> : null}</div>
      <div className="relative flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <BotBody message={message} showSteps={showSteps} pos={pos} onJump={onJump} />
        <AnimatePresence initial={false}>{hasReactions ? <ReactionPill key="reactions" message={message} side="left" /> : null}</AnimatePresence>
      </div>
      {!outbox ? <HoverBar message={message} side="left" onWorklog={openSteps} /> : null}
    </motion.div>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{content}</ContextMenuTrigger>
      <ContextMenuContent>
        <div className="flex items-center gap-0.5 px-0.5 pb-1">
          {QUICK_REACTIONS.map((e) => (
            <ContextMenuItem key={e} onSelect={() => toggleReaction(message, e)} aria-label={`Mit ${e} reagieren`} className="size-9 justify-center rounded-full px-0">
              <Emoji emoji={e} size={22} />
            </ContextMenuItem>
          ))}
        </div>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => copyMessage(message)}>
          <Copy /> Kopieren
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => setReplyTo(message.conversationId, message.id)}>
          <CornerUpLeft /> Antworten
        </ContextMenuItem>
        {openSteps ? (
          <ContextMenuItem onSelect={openSteps}>
            <ListTree /> Arbeitsverlauf anzeigen
          </ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem destructive onSelect={() => deleteMessage(message)}>
          <Trash2 /> Löschen
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

/**
 * One line below the last bubble of a stack: the time (bots: "· N Schritte" too). Aligned to the
 * bubble edge; when no row of a bot stack is visible it also carries the avatar.
 */
export function StackFooter({
  side,
  last,
  ids,
  steps = 0,
  running = false,
  avatarBotId,
}: {
  side: "left" | "right";
  last: Message;
  ids?: string[];
  steps?: number;
  /** A turn of this stack is still running: the step count is still moving, so hide it. */
  running?: boolean;
  avatarBotId?: string | null;
}) {
  const outbox = useApp((s) => s.outbox[last.id]);
  if (side === "right") {
    if (outbox === "failed") return null;
    return (
      <div className="mt-0.5 pr-1 text-right text-[11px] leading-4 text-muted tabular-nums">{outbox === "sending" ? "Wird gesendet …" : formatTime(last.createdAt)}</div>
    );
  }
  return (
    <div className="mt-0.5 flex items-end gap-2">
      <div className="w-7 shrink-0">{avatarBotId ? <BotAvatar botId={avatarBotId} size={28} /> : null}</div>
      <div className="flex h-4 min-w-0 items-center gap-1 pl-1 text-[11px] leading-4 text-muted tabular-nums">
        <span>{formatTime(last.createdAt)}</span>
        {steps > 0 && !running && ids ? <StepsLink ids={ids} count={steps} hoverOnly={false} className="text-[11px]" /> : null}
      </div>
    </div>
  );
}
