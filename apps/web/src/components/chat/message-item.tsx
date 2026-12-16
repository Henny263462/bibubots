"use client";

import type { Message, MessagePart, Reaction } from "@bibubots/shared";
import * as D from "@radix-ui/react-dialog";
import { Brain, ChevronRight, Copy, CornerUpLeft, Download, FileText, ListTree, MoreHorizontal, RotateCw, SmilePlus, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/menu";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { QUICK_REACTIONS } from "@/lib/labels";
import { cn, copyText, errorMessage, formatBytes, formatTime, plainPreview } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";
import { ApprovalCardById } from "./approval-card";
import { Markdown } from "./markdown";
import { NoticePart } from "./notice-part";
import { TaskCard } from "./task-card";
import { ToolStep } from "./tool-step";
import { retrySend } from "./send";
import { currentStepLabel, StatusLabel, stepParts, StepsLink } from "./worklog";

// ---------- Attachments ----------

function Lightbox({ src, name, open, onOpenChange }: { src: string; name: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[90] bg-black/80" />
        <D.Content className="anim-overlay fixed inset-0 z-[91] flex items-center justify-center p-6" onClick={() => onOpenChange(false)}>
          <D.Title className="sr-only">{name}</D.Title>
          <D.Description className="sr-only">Bildvorschau</D.Description>
          <img src={src} alt={name} draggable={false} className="max-h-full max-w-full rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
          <D.Close className="absolute top-[calc(var(--titlebar-h)+16px)] right-4 inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <X className="size-4" />
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function AttachmentView({ part }: { part: Extract<MessagePart, { type: "attachment" }> }) {
  const [open, setOpen] = useState(false);
  const url = api.attachmentUrl(part.attachmentId);
  if (part.mime.startsWith("image/")) {
    return (
      <>
        <button onClick={() => setOpen(true)} className="block overflow-hidden rounded-2xl border border-border bg-surface">
          <img src={url} alt={part.name} draggable={false} loading="lazy" className="max-h-72 max-w-[min(100%,360px)] object-cover" />
        </button>
        <Lightbox src={url} name={part.name} open={open} onOpenChange={setOpen} />
      </>
    );
  }
  return (
    <a
      href={url}
      download={part.name}
      draggable={false}
      className="flex w-full max-w-xs items-center gap-3 rounded-2xl border border-border bg-bg px-3 py-2.5 transition-colors duration-[120ms] hover:bg-hover"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2">
        <FileText className="size-4 text-muted" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{part.name}</span>
        <span className="block text-[12px] text-muted">{formatBytes(part.size)}</span>
      </span>
      <Download className="size-4 shrink-0 text-muted" />
    </a>
  );
}

// ---------- Thinking ----------

function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} className="-ml-2 inline-flex h-8 items-center gap-2 rounded-xl px-2 text-[13px] text-muted hover:bg-hover hover:text-fg">
        <Brain className="size-3.5" />
        {streaming ? "Denkt nach …" : "Gedanken"}
        <ChevronRight className={cn("size-3.5 transition-transform duration-[160ms]", open && "rotate-90")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="selectable mt-1 mb-2 ml-1 border-l border-border pl-4 text-[13px] whitespace-pre-wrap text-muted">{text}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// ---------- Body ----------

const NO_NAMES: string[] = [];

type ToolPart = Extract<MessagePart, { type: "tool" }>;
type InlineStep = ToolPart | Extract<MessagePart, { type: "thinking" }>;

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

function highlightMentions(text: string, names: string[]): ReactNode {
  if (!names.length || !text.includes("@")) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  const re = new RegExp(`(@(?:${escaped.join("|")}))`, "gi");
  return text.split(re).map((chunk, i) => (i % 2 === 1 ? <span key={i} className="font-semibold">{chunk}</span> : chunk));
}

/** Position of a message inside a stack of consecutive messages from the same author. */
export type StackPos = { first: boolean; last: boolean };
const SOLO: StackPos = { first: true, last: true };

/** Grouped corner radii (iMessage/WhatsApp): the corner on the avatar side is tighter. */
function bubbleRadius(side: "left" | "right", first: boolean) {
  return side === "left" ? cn("rounded-[18px] rounded-bl-[6px]", !first && "rounded-tl-[6px]") : cn("rounded-[18px] rounded-br-[6px]", !first && "rounded-tr-[6px]");
}

/** What a bot message shows in the chat; the list uses it to lay out stacks. */
export function botLayout(m: Message, showSteps: boolean) {
  const streaming = m.status === "streaming";
  const hasText = m.parts.some((p) => p.type === "text" && p.text.length > 0);
  const other = m.parts.some(
    (p) => p.type === "attachment" || p.type === "task" || p.type === "approval" || (showSteps && (p.type === "notice" || p.type === "tool" || p.type === "thinking")),
  );
  return { bubble: hasText || streaming, visible: hasText || streaming || other || m.status === "error", steps: stepParts(m.parts).length };
}

// ----- Quote -----

function QuoteBlock({ replyToId, onJump, className }: { replyToId: string; onJump?: (id: string) => void; className?: string }) {
  const target = useApp((s) => s.messages[replyToId]);
  const author = useApp((s) =>
    target ? (target.author.kind === "user" ? "Du" : target.author.kind === "bot" ? (s.bots[target.author.id ?? ""]?.name ?? "Bot") : "System") : null,
  );
  const text = target ? plainPreview(partsText(target.parts), 200) || (target.parts.some((p) => p.type === "attachment") ? "Anhang" : "…") : "Ältere Nachricht – antippen zum Anzeigen";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onJump?.(replyToId);
      }}
      className={cn(
        "flex w-full min-w-0 flex-col rounded-[10px] border-l-[3px] border-fg/30 bg-fg/[0.05] py-1 pr-2.5 pl-2 text-left text-[12.5px] leading-snug transition-colors duration-[120ms] hover:bg-fg/[0.08]",
        className,
      )}
    >
      <span className="truncate font-semibold">{author ?? "Nachricht"}</span>
      <span className="line-clamp-2 break-words whitespace-normal text-muted">{text}</span>
    </button>
  );
}

// ----- Bot bubbles -----

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1" aria-label="Schreibt …">
      <span className="typing-dot size-1.5 rounded-full bg-muted" />
      <span className="typing-dot size-1.5 rounded-full bg-muted" />
      <span className="typing-dot size-1.5 rounded-full bg-muted" />
    </span>
  );
}

type Seg =
  | { kind: "bubble"; texts: { text: string; index: number }[]; key: string }
  | { kind: "typing"; key: string }
  | { kind: "steps"; parts: InlineStep[]; key: string }
  | { kind: "card"; part: MessagePart; key: string };

function toSegments(parts: MessagePart[], showSteps: boolean, streaming: boolean): Seg[] {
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
  if (streaming && !out.some((s) => s.kind === "bubble")) out.push({ kind: "typing", key: "typing" });
  return out;
}

function BotBody({
  message,
  showSteps,
  pos,
  onJump,
  footerTime,
  stepsLink,
  worklogIds,
}: {
  message: Message;
  showSteps: boolean;
  pos: StackPos;
  onJump?: (id: string) => void;
  footerTime: string | null;
  stepsLink: ReactNode;
  worklogIds: string[];
}) {
  const openWorklog = useApp((s) => s.openWorklog);
  const streaming = message.status === "streaming";
  const segs = toSegments(message.parts, showSteps, streaming);
  const bubbles = segs.filter((s) => s.kind === "bubble" || s.kind === "typing");
  const firstBubble = bubbles[0];
  const lastBubble = bubbles[bubbles.length - 1];
  const lastPart = message.parts.length - 1;
  const label = !showSteps && streaming ? currentStepLabel(message.parts) : null;
  const hasSteps = stepParts(message.parts).length > 0;

  return (
    <>
      {message.replyToId && !firstBubble ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} className="max-w-[min(85%,420px)]" /> : null}
      {segs.map((s) => {
        const first = pos.first && s === firstBubble;
        const isLast = s === lastBubble;
        if (s.kind === "bubble") {
          const caretIndex = streaming ? s.texts.findIndex((t) => t.index === lastPart) : -1;
          const showMeta = isLast && !!footerTime && !streaming;
          return (
            <div
              key={s.key}
              data-bubble
              className={cn(
                "bubble bubble-bot relative max-w-[85%] min-w-0 px-3.5 py-2 sm:max-w-[75%] has-[.code-block]:w-full",
                bubbleRadius("left", first),
              )}
            >
              {message.replyToId && s === firstBubble ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} className="mb-1.5" /> : null}
              <div className="flex flex-col gap-2">
                {s.texts.map((t, i) => (
                  <div key={t.index} className={cn(i === caretIndex && "streaming-caret", showMeta && i === s.texts.length - 1 && "meta-spacer")}>
                    <Markdown text={t.text} />
                  </div>
                ))}
              </div>
              {showMeta ? <span className="pointer-events-none absolute right-3 bottom-[7px] text-[11px] leading-none text-muted tabular-nums">{formatTime(footerTime)}</span> : null}
              {isLast && stepsLink ? <span className="absolute bottom-1 left-full ml-2">{stepsLink}</span> : null}
            </div>
          );
        }
        if (s.kind === "typing") {
          const content = label ? <StatusLabel label={label} className="max-w-[min(260px,60vw)]" /> : <TypingDots />;
          const cls = cn("bubble bubble-bot flex min-h-9 items-center px-3.5 py-1.5", bubbleRadius("left", first));
          return hasSteps && !showSteps ? (
            <button key={s.key} type="button" data-bubble onClick={() => openWorklog(worklogIds)} className={cls} aria-label={`${label ?? "Arbeitet"} – Arbeitsverlauf anzeigen`}>
              {content}
            </button>
          ) : (
            <div key={s.key} data-bubble className={cls}>
              {content}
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
      {label && lastBubble?.kind === "bubble" && message.parts[lastPart]?.type !== "text" ? <StatusLabel label={label} className="max-w-full pl-1" /> : null}
      {message.status === "error" ? <div className="pl-1 text-[12.5px] text-danger">Antwort abgebrochen.</div> : null}
    </>
  );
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

// ----- User bubble -----

function UserBody({ message, pos, onJump }: { message: Message; pos: StackPos; onJump?: (id: string) => void }) {
  const botNames = useApp(useShallow((s) => Object.values(s.bots).map((b) => b.name)));
  const atts = message.parts.filter((p): p is Extract<MessagePart, { type: "attachment" }> => p.type === "attachment");
  const text = partsText(message.parts);
  return (
    <div className="flex flex-col items-end gap-1.5">
      {message.replyToId && !text ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} className="max-w-[min(100%,420px)]" /> : null}
      {atts.length ? (
        <div className="flex flex-wrap justify-end gap-1.5">
          {atts.map((a) => (
            <AttachmentView key={a.attachmentId} part={a} />
          ))}
        </div>
      ) : null}
      {text ? (
        <div data-bubble className={cn("max-w-full bg-surface-2 px-3.5 py-2", bubbleRadius("right", pos.first))}>
          {message.replyToId ? <QuoteBlock replyToId={message.replyToId} onJump={onJump} className="mb-1.5" /> : null}
          <div className="selectable leading-relaxed break-words whitespace-pre-wrap">{highlightMentions(text, botNames)}</div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Renders the parts of a message. "plain" keeps steps inline without bubbles (system lines, task
 * transcript); chat rows use the bubble layout in `MessageRow`.
 */
export function MessageBody({ message, variant, onJump }: { message: Message; variant: "plain" | "user"; onJump?: (id: string) => void }) {
  return variant === "user" ? <UserBody message={message} pos={SOLO} onJump={onJump} /> : <PlainBody message={message} />;
}

// ---------- Reactions ----------

function groupReactions(reactions: Reaction[], meId: string | undefined) {
  const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of reactions) {
    const cur = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    cur.count++;
    if (r.actor.kind === "user" && r.actor.id === meId) cur.mine = true;
    map.set(r.emoji, cur);
  }
  return [...map.values()];
}

export async function toggleReaction(message: Message, emoji: string) {
  const st = useApp.getState();
  const me = st.user;
  if (!me || message.id.startsWith("local_")) return;
  const mine = message.reactions.some((r) => r.emoji === emoji && r.actor.kind === "user" && r.actor.id === me.id);
  const optimistic = mine
    ? message.reactions.filter((r) => !(r.emoji === emoji && r.actor.kind === "user" && r.actor.id === me.id))
    : [...message.reactions, { emoji, actor: { kind: "user" as const, id: me.id } }];
  st.upsertMessage({ ...message, reactions: optimistic });
  try {
    const reactions = await api.call("POST /api/messages/:id/reactions", { params: { id: message.id }, body: { emoji } });
    const cur = useApp.getState().messages[message.id];
    if (cur) useApp.getState().upsertMessage({ ...cur, reactions });
  } catch (err) {
    const cur = useApp.getState().messages[message.id];
    if (cur) useApp.getState().upsertMessage({ ...cur, reactions: message.reactions });
    toast.error(errorMessage(err));
  }
}

function Reactions({ message, align }: { message: Message; align: "start" | "end" }) {
  const meId = useApp((s) => s.user?.id);
  const bots = useApp((s) => s.bots);
  const groups = groupReactions(message.reactions, meId);
  if (!groups.length) return null;
  return (
    <div className={cn("mt-1 flex flex-wrap gap-1", align === "end" && "justify-end")}>
      {groups.map((g) => {
        const who = message.reactions
          .filter((r) => r.emoji === g.emoji)
          .map((r) => (r.actor.kind === "user" ? (r.actor.id === meId ? "Du" : "Person") : (bots[r.actor.id]?.name ?? "Bot")))
          .join(", ");
        return (
          <Tooltip key={g.emoji} content={who}>
            <button
              onClick={() => toggleReaction(message, g.emoji)}
              className={cn(
                "reaction-pop inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[12px] tabular-nums transition-colors duration-[120ms]",
                g.mine ? "border-fg/25 bg-surface-2" : "border-border bg-bg hover:bg-hover",
              )}
            >
              <span className="text-[13px] leading-none">{g.emoji}</span>
              {g.count > 1 ? <span className="text-muted">{g.count}</span> : null}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

// ---------- Row ----------

function copyMessage(m: Message) {
  const sel = window.getSelection()?.toString();
  void copyText(sel && sel.length > 0 ? sel : partsText(m.parts)).then((ok) => ok && toast.success("Kopiert"));
}

async function deleteMessage(m: Message) {
  if (m.id.startsWith("local_")) {
    useApp.getState().removeMessage(m.id);
    return;
  }
  try {
    await api.call("DELETE /api/messages/:id", { params: { id: m.id } });
    useApp.getState().removeMessage(m.id);
  } catch (err) {
    toast.error(errorMessage(err));
  }
}

function HoverBar({ message, side, onWorklog }: { message: Message; side: "left" | "right"; onWorklog?: () => void }) {
  const setReplyTo = useApp((s) => s.setReplyTo);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={cn(
        "pointer-events-none absolute -top-4 z-10 flex items-center gap-0.5 rounded-full border border-border bg-bg p-0.5 opacity-0 shadow-pop transition-opacity duration-[120ms]",
        "group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 [@media(hover:none)]:hidden",
        menuOpen && "pointer-events-auto opacity-100",
        side === "right" ? "right-0" : "left-10",
      )}
    >
      {QUICK_REACTIONS.slice(0, 5).map((e) => (
        <button
          key={e}
          onClick={() => toggleReaction(message, e)}
          className="inline-flex size-7 items-center justify-center rounded-full text-[15px] transition-transform duration-[120ms] hover:scale-110 hover:bg-hover"
        >
          {e}
        </button>
      ))}
      <span className="mx-0.5 h-4 w-px bg-border" />
      <Tooltip content="Antworten">
        <button onClick={() => setReplyTo(message.conversationId, message.id)} className="inline-flex size-7 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg">
          <CornerUpLeft className="size-3.5" />
        </button>
      </Tooltip>
      <Dropdown open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownTrigger asChild>
          <button className="inline-flex size-7 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg" aria-label="Mehr">
            <MoreHorizontal className="size-3.5" />
          </button>
        </DropdownTrigger>
        <DropdownContent align={side === "right" ? "end" : "start"}>
          <DropdownItem onSelect={() => copyMessage(message)}>
            <Copy /> Kopieren
          </DropdownItem>
          <DropdownItem onSelect={() => setReplyTo(message.conversationId, message.id)}>
            <CornerUpLeft /> Antworten
          </DropdownItem>
          {onWorklog ? (
            <DropdownItem onSelect={onWorklog}>
              <ListTree /> Arbeitsverlauf anzeigen
            </DropdownItem>
          ) : null}
          <DropdownSeparator />
          <DropdownItem destructive onSelect={() => deleteMessage(message)}>
            <Trash2 /> Löschen
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
    </div>
  );
}

export const MessageRow = memo(function MessageRow({
  message,
  mine,
  showTime,
  onJump,
  animateIn,
  pos = SOLO,
  showAvatar = false,
  groupKey,
  groupSteps = 0,
}: {
  message: Message;
  mine: boolean;
  showTime: boolean;
  onJump?: (id: string) => void;
  animateIn: boolean;
  pos?: StackPos;
  /** Bot rows: avatar next to the last bubble of a stack. */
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

  // A finished bot message with nothing visible: hidden, except as the stack's last row, where it
  // becomes a tiny "· N Schritte" line (with the time).
  if (layout && !layout.visible && !pos.last) return null;

  const tinyLine = layout && !layout.bubble && pos.last && !layout.visible;
  const stepsLink =
    layout && pos.last && layout.bubble && worklogCount > 0 && message.status !== "streaming" ? (
      <StepsLink ids={worklogIds} count={worklogCount} hoverOnly />
    ) : null;

  const content = mine ? (
    <motion.div
      id={`msg-${message.id}`}
      initial={animateIn ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="group/msg relative flex flex-col items-end pl-12"
    >
      <div className={cn("max-w-[85%] sm:max-w-[75%]", outbox === "sending" && "opacity-70")}>
        <UserBody message={message} pos={pos} onJump={onJump} />
      </div>
      <Reactions message={message} align="end" />
      {outbox === "failed" ? (
        <button onClick={() => retrySend(message.id)} className="mt-1 inline-flex items-center gap-1 text-[12px] text-danger hover:underline">
          <RotateCw className="size-3" /> Nicht gesendet · Erneut versuchen
        </button>
      ) : showTime ? (
        <span className="mt-0.5 text-right text-[11px] text-muted opacity-0 transition-opacity duration-[120ms] group-hover/msg:opacity-100">
          {outbox === "sending" ? "Wird gesendet …" : formatTime(message.createdAt)}
        </span>
      ) : null}
      {!outbox ? <HoverBar message={message} side="right" /> : null}
    </motion.div>
  ) : (
    <motion.div
      id={`msg-${message.id}`}
      initial={animateIn ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="group/msg relative pr-4"
    >
      <div className="flex items-end gap-2">
        <div className="w-8 shrink-0">{showAvatar && botId ? <BotAvatar botId={botId} size={32} /> : null}</div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          {tinyLine ? (
            <div className="flex h-5 items-center gap-1.5 pl-1 text-[11.5px] text-muted">
              <span className="tabular-nums">{formatTime(message.createdAt)}</span>
              {worklogCount > 0 ? <StepsLink ids={worklogIds} count={worklogCount} hoverOnly={false} /> : null}
            </div>
          ) : (
            <BotBody
              message={message}
              showSteps={showSteps}
              pos={pos}
              onJump={onJump}
              footerTime={pos.last ? message.createdAt : null}
              stepsLink={stepsLink}
              worklogIds={worklogIds}
            />
          )}
        </div>
      </div>
      <div className="pl-10">
        <Reactions message={message} align="start" />
      </div>
      {!outbox && !tinyLine ? <HoverBar message={message} side="left" onWorklog={openSteps} /> : null}
    </motion.div>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{content}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => copyMessage(message)}>
          <Copy /> Kopieren
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => setReplyTo(message.conversationId, message.id)}>
          <CornerUpLeft /> Antworten
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <SmilePlus /> Reagieren
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-0">
            <div className="flex gap-0.5">
              {QUICK_REACTIONS.map((e) => (
                <ContextMenuItem key={e} onSelect={() => toggleReaction(message, e)} className="w-9 justify-center px-0 text-[16px]">
                  {e}
                </ContextMenuItem>
              ))}
            </div>
          </ContextMenuSubContent>
        </ContextMenuSub>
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
