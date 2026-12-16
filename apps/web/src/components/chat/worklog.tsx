"use client";

import type { Message, MessagePart } from "@bibubots/shared";
import { Ban, Brain, Check, ChevronRight, Copy, Info, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Sheet } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { formatDuration, stepDuration } from "@/lib/step-timing";
import { cn, copyText, formatTime } from "@/lib/utils";
import { useApp } from "@/store/app";
import { UndoButton } from "./notice-part";
import { formatInput, toolIcon } from "./tool-step";

type ToolPart = Extract<MessagePart, { type: "tool" }>;
type ThinkingPart = Extract<MessagePart, { type: "thinking" }>;
type NoticeStep = Extract<MessagePart, { type: "notice" }>;
export type StepPart = ToolPart | ThinkingPart | NoticeStep;

/** Parts that belong in the worklog: tool calls, thinking and tool notices (e.g. "Neuer Bot angelegt"). */
export function stepParts(parts: MessagePart[]): StepPart[] {
  return parts.filter((p): p is StepPart => p.type === "tool" || p.type === "thinking" || p.type === "notice");
}

export function stepsLabel(n: number) {
  return n === 1 ? "1 Schritt" : `${n} Schritte`;
}

/** What the bot is doing right now: running tool title, else thinking, else null. */
export function currentStepLabel(parts: MessagePart[]): string | null {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]!;
    if (p.type === "tool" && p.status === "running") return p.title;
  }
  const last = parts[parts.length - 1];
  if (last?.type === "thinking") return "Denkt nach …";
  if (last?.type === "tool") return "Arbeitet …";
  return null;
}

// ---------- Inline: calm status label ----------

/** Shimmering one-line status; crossfades (~150 ms) when the step changes. Fixed height, no jumps. */
export function StatusLabel({ label, className }: { label: string; className?: string }) {
  return (
    <span aria-live="polite" className={cn("relative block h-5 min-w-0 overflow-hidden text-[12.5px] leading-5", className)}>
      <span className="invisible block truncate">{label}</span>
      <AnimatePresence initial={false}>
        <motion.span
          key={label}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="shimmer-text absolute inset-0 truncate"
        >
          {label}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** "· N Schritte" button that opens the worklog of the given messages. */
export function StepsLink({ ids, count, hoverOnly, className }: { ids: string[]; count: number; hoverOnly: boolean; className?: string }) {
  const openWorklog = useApp((s) => s.openWorklog);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openWorklog(ids);
      }}
      className={cn(
        "rounded-md text-[11.5px] whitespace-nowrap text-muted transition-opacity duration-[120ms] hover:text-fg hover:underline",
        hoverOnly && "opacity-0 group-hover/stack:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:hidden",
        className,
      )}
    >
      · {stepsLabel(count)}
    </button>
  );
}

// ---------- Drawer ----------

const STATUS_LABEL: Record<ToolPart["status"], string> = {
  running: "Läuft",
  done: "Fertig",
  error: "Fehler",
  denied: "Abgelehnt",
};

function useTick(active: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tooltip content={done ? "Kopiert" : "Kopieren"}>
      <button
        type="button"
        aria-label="Kopieren"
        onClick={() =>
          void copyText(text).then((ok) => {
            if (!ok) return toast.error("Kopieren nicht möglich");
            setDone(true);
            setTimeout(() => setDone(false), 1200);
          })
        }
        className="absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-lg bg-surface text-muted opacity-0 transition-opacity duration-[120ms] group-hover/code:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </Tooltip>
  );
}

function CodeBlock({ label, text }: { label: string; text: string }) {
  const [full, setFull] = useState(false);
  const long = text.length > 4000;
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium tracking-wide text-muted uppercase">{label}</div>
      <div className="group/code relative">
        <pre className="selectable max-h-80 overflow-auto rounded-xl bg-surface p-3 pr-10 font-mono text-[12px] leading-relaxed break-words whitespace-pre-wrap">
          {long && !full ? `${text.slice(0, 4000)}…` : text}
        </pre>
        <CopyButton text={text} />
      </div>
      {long ? (
        <button type="button" onClick={() => setFull((v) => !v)} className="mt-1 text-[12px] text-muted hover:text-fg">
          {full ? "Weniger anzeigen" : "Alles anzeigen"}
        </button>
      ) : null}
    </div>
  );
}

function Expander({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Core timestamps when present, else what this tab measured live. */
function toolDuration(part: ToolPart): number | null {
  const start = part.startedAt ? Date.parse(part.startedAt) : NaN;
  if (!Number.isNaN(start)) {
    const end = part.endedAt ? Date.parse(part.endedAt) : part.status === "running" ? Date.now() : NaN;
    if (!Number.isNaN(end)) return Math.max(0, end - start);
  }
  return stepDuration(part.callId);
}

function NoticeRow({ part }: { part: NoticeStep }) {
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-2">
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2">
        <Info className="size-3.5 text-muted" />
      </span>
      <span className="selectable min-w-0 flex-1 text-[13.5px]">{part.text}</span>
      {part.undoToken ? <UndoButton token={part.undoToken} /> : null}
    </li>
  );
}

function ToolRow({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const running = part.status === "running";
  useTick(running);
  const Icon = toolIcon(part.tool);
  const input = formatInput(part.input);
  const output = part.output ?? "";
  const hasDetails = !!input || !!output;
  const ms = toolDuration(part);

  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={() => hasDetails && setOpen((v) => !v)}
        aria-expanded={hasDetails ? open : undefined}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-[120ms]",
          hasDetails && "hover:bg-hover",
        )}
      >
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2">
          {running ? <Spinner className="size-3.5" /> : <Icon className="size-3.5 text-muted" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[13.5px]", running ? "text-fg" : "text-fg/90")}>{part.title}</span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
            {part.status === "error" ? <TriangleAlert className="size-3 text-danger" /> : null}
            {part.status === "denied" ? <Ban className="size-3 text-danger" /> : null}
            <span className={cn((part.status === "error" || part.status === "denied") && "text-danger")}>{STATUS_LABEL[part.status]}</span>
            {ms !== null ? <span className="tabular-nums">· {formatDuration(ms)}</span> : null}
          </span>
        </span>
        {hasDetails ? <ChevronRight className={cn("size-4 shrink-0 text-muted transition-transform duration-[160ms]", open && "rotate-90")} /> : null}
      </button>
      <Expander open={open}>
        <div className="mt-1 mb-3 ml-[22px] space-y-3 border-l border-border pl-[22px]">
          <div className="font-mono text-[11px] text-muted">{part.tool}</div>
          {input ? <CodeBlock label="Eingabe" text={input} /> : null}
          {output ? <CodeBlock label="Ausgabe" text={output} /> : running ? <div className="text-[12px] text-muted">Noch keine Ausgabe.</div> : null}
        </div>
      </Expander>
    </li>
  );
}

function ThinkingRow({ part, live }: { part: ThinkingPart; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-[120ms] hover:bg-hover"
      >
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2">
          <Brain className="size-3.5 text-muted" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-[13.5px]", live && "shimmer-text")}>{live ? "Denkt nach …" : "Gedanken"}</span>
          {!open && part.text ? <span className="block truncate text-[11.5px] text-muted">{part.text.slice(0, 160)}</span> : null}
        </span>
        <ChevronRight className={cn("size-4 shrink-0 text-muted transition-transform duration-[160ms]", open && "rotate-90")} />
      </button>
      <Expander open={open}>
        <div className="selectable mt-1 mb-3 ml-[22px] border-l border-border pl-[22px] text-[13px] leading-relaxed whitespace-pre-wrap text-muted">
          {part.text || "…"}
        </div>
      </Expander>
    </li>
  );
}

type Entry = { key: string; part: StepPart; live: boolean };

function entriesOf(messages: Message[]): Entry[] {
  const out: Entry[] = [];
  for (const m of messages) {
    const lastIsThinking = m.status === "streaming" && m.parts[m.parts.length - 1]?.type === "thinking";
    m.parts.forEach((p, i) => {
      if (p.type === "tool") out.push({ key: p.callId, part: p, live: false });
      else if (p.type === "thinking" || p.type === "notice") out.push({ key: `${m.id}:${i}`, part: p, live: p.type === "thinking" && lastIsThinking && i === m.parts.length - 1 });
    });
  }
  return out;
}

function Steps({ messages }: { messages: Message[] }) {
  const entries = entriesOf(messages);
  const streaming = messages.some((m) => m.status === "streaming");
  const endRef = useRef<HTMLDivElement>(null);
  const prevCount = useRef(entries.length);

  // Follow new steps while running, unless the user scrolled up.
  useEffect(() => {
    if (entries.length <= prevCount.current) return;
    prevCount.current = entries.length;
    const el = endRef.current;
    const scroller = el?.closest(".scroll-area");
    if (!el || !scroller) return;
    const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (dist < 160) el.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [entries.length]);

  if (!entries.length) return <div className="py-10 text-center text-[13px] text-muted">{streaming ? "Noch keine Schritte." : "Keine Schritte."}</div>;
  return (
    <>
      <ol className="flex flex-col">
        {entries.map(({ key, part, live }) =>
          part.type === "tool" ? (
            <ToolRow key={key} part={part} />
          ) : part.type === "notice" ? (
            <NoticeRow key={key} part={part} />
          ) : (
            <ThinkingRow key={key} part={part} live={live} />
          ),
        )}
      </ol>
      <div ref={endRef} />
    </>
  );
}

const NO_IDS: string[] = [];

export function WorklogDrawer() {
  const ids = useApp((s) => s.worklogMessageIds) ?? NO_IDS;
  const openWorklog = useApp((s) => s.openWorklog);
  const messages = useApp(useShallow((s) => ids.map((id) => s.messages[id]).filter((m): m is Message => !!m)));
  const first = messages[0];
  const botId = first?.author.kind === "bot" ? first.author.id : null;
  const botName = useApp((s) => (botId ? s.bots[botId]?.name : undefined));
  const count = messages.reduce((n, m) => n + stepParts(m.parts).length, 0);
  const streaming = messages.some((m) => m.status === "streaming");

  return (
    <Sheet open={ids.length > 0} onOpenChange={(v) => !v && openWorklog(null)} title="Arbeitsverlauf">
      {!first ? (
        <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-muted">Die Nachricht ist nicht mehr verfügbar.</div>
      ) : (
        <div className="scroll-area h-full px-3 py-4">
          <div className="mb-3 flex items-center gap-3 px-2">
            {botId ? <BotAvatar botId={botId} size={28} /> : null}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-medium">{botName ?? "Bot"}</div>
              <div className="text-[12px] text-muted">
                {formatTime(first.createdAt)} · {stepsLabel(count)}
                {streaming ? " · läuft" : ""}
              </div>
            </div>
          </div>
          <Steps messages={messages} />
        </div>
      )}
    </Sheet>
  );
}
