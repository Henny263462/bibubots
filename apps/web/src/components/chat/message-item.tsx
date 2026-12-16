"use client";

import type { Message, MessagePart, Reaction } from "@bibubots/shared";
import * as D from "@radix-ui/react-dialog";
import { Brain, ChevronRight, Copy, CornerUpLeft, Download, FileText, MoreHorizontal, RotateCw, SmilePlus, Trash2, X } from "lucide-react";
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
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { QUICK_REACTIONS } from "@/lib/labels";
import { cn, copyText, errorMessage, formatBytes, formatTime } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";
import { ApprovalCardById } from "./approval-card";
import { Markdown } from "./markdown";
import { NoticePart } from "./notice-part";
import { TaskCard } from "./task-card";
import { ToolStep } from "./tool-step";
import { retrySend } from "./send";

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

type Block =
  | { kind: "part"; part: MessagePart; index: number }
  | { kind: "tools"; parts: Extract<MessagePart, { type: "tool" }>[]; index: number };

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

/** Renders the parts of a message (bot style or user style). */
export function MessageBody({ message, variant }: { message: Message; variant: "bot" | "user" }) {
  const botNames = useApp(useShallow((s) => (variant === "user" ? Object.values(s.bots).map((b) => b.name) : NO_NAMES)));
  const streaming = message.status === "streaming";
  const blocks = toBlocks(message.parts);
  const lastTextIndex = message.parts.map((p) => p.type).lastIndexOf("text");
  const caretOnLast = streaming && lastTextIndex === message.parts.length - 1;

  if (variant === "user") {
    const atts = message.parts.filter((p): p is Extract<MessagePart, { type: "attachment" }> => p.type === "attachment");
    const text = partsText(message.parts);
    return (
      <div className="flex flex-col items-end gap-1.5">
        {atts.length ? (
          <div className="flex flex-wrap justify-end gap-1.5">
            {atts.map((a) => (
              <AttachmentView key={a.attachmentId} part={a} />
            ))}
          </div>
        ) : null}
        {text ? (
          <div className="selectable max-w-full rounded-[20px] bg-surface-2 px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap">
            {highlightMentions(text, botNames)}
          </div>
        ) : null}
      </div>
    );
  }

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

function HoverBar({ message, side }: { message: Message; side: "left" | "right" }) {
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
          <DropdownSeparator />
          <DropdownItem destructive onSelect={() => deleteMessage(message)}>
            <Trash2 /> Löschen
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
    </div>
  );
}

function ReplyQuote({ replyToId, onJump }: { replyToId: string; onJump?: (id: string) => void }) {
  const target = useApp((s) => s.messages[replyToId]);
  const author = useApp((s) =>
    target ? (target.author.kind === "user" ? "Du" : target.author.kind === "bot" ? (s.bots[target.author.id ?? ""]?.name ?? "Bot") : "System") : null,
  );
  return (
    <button
      onClick={() => onJump?.(replyToId)}
      className="mb-1 flex max-w-full items-center gap-2 rounded-xl border-l-2 border-fg/25 bg-surface px-2.5 py-1.5 text-left text-[12.5px] hover:bg-surface-2"
    >
      <span className="shrink-0 font-medium">{author ?? "Nachricht"}</span>
      <span className="truncate text-muted">{target ? partsText(target.parts).slice(0, 120) || "Anhang" : "nicht geladen"}</span>
    </button>
  );
}

export const MessageRow = memo(function MessageRow({
  message,
  mine,
  showTime,
  onJump,
  animateIn,
}: {
  message: Message;
  mine: boolean;
  showTime: boolean;
  onJump?: (id: string) => void;
  animateIn: boolean;
}) {
  const setReplyTo = useApp((s) => s.setReplyTo);
  const outbox = useApp((s) => s.outbox[message.id]);

  const content = (
    <motion.div
      id={`msg-${message.id}`}
      initial={animateIn ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={cn("group/msg relative rounded-2xl", mine ? "flex flex-col items-end pl-12" : "pr-4")}
    >
      {message.replyToId ? <ReplyQuote replyToId={message.replyToId} onJump={onJump} /> : null}
      <div className={cn(mine ? "max-w-[min(85%,560px)]" : "min-w-0", outbox === "sending" && "opacity-70")}>
        <MessageBody message={message} variant={mine ? "user" : "bot"} />
      </div>
      <Reactions message={message} align={mine ? "end" : "start"} />
      {outbox === "failed" ? (
        <button onClick={() => retrySend(message.id)} className="mt-1 inline-flex items-center gap-1 text-[12px] text-danger hover:underline">
          <RotateCw className="size-3" /> Nicht gesendet · Erneut versuchen
        </button>
      ) : showTime ? (
        <span className={cn("mt-0.5 text-[11px] text-muted opacity-0 transition-opacity duration-[120ms] group-hover/msg:opacity-100", mine && "text-right")}>
          {outbox === "sending" ? "Wird gesendet …" : formatTime(message.createdAt)}
        </span>
      ) : null}
      {!outbox ? <HoverBar message={message} side={mine ? "right" : "left"} /> : null}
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
        <ContextMenuSeparator />
        <ContextMenuItem destructive onSelect={() => deleteMessage(message)}>
          <Trash2 /> Löschen
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});
