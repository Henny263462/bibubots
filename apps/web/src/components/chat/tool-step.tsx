"use client";

import type { MessagePart } from "@bibubots/shared";
import {
  AppWindow,
  Ban,
  Bot,
  Brain,
  CalendarClock,
  ChevronRight,
  FilePen,
  FileText,
  Globe,
  ListTodo,
  Mail,
  MessageSquare,
  MousePointer2,
  Search,
  SmilePlus,
  Sparkles,
  Terminal,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ComponentType } from "react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type ToolPart = Extract<MessagePart, { type: "tool" }>;

const ICONS: [RegExp, ComponentType<{ className?: string }>][] = [
  [/bash|shell|exec|terminal|command/i, Terminal],
  [/mail/i, Mail],
  [/memory/i, Brain],
  [/task/i, ListTodo],
  [/routine|cron|schedule/i, CalendarClock],
  [/skill/i, Sparkles],
  [/screen|computer|mouse|click|keyboard|screenshot|xdotool/i, MousePointer2],
  [/browser|page|cdp|playwright|navigate|tab/i, AppWindow],
  [/web|fetch|firecrawl|http|url|scrape/i, Globe],
  [/grep|glob|search|find|ls/i, Search],
  [/write|edit|patch|apply|create_file|multiedit/i, FilePen],
  [/read|view|cat|file/i, FileText],
  [/react/i, SmilePlus],
  [/chat|send|message/i, MessageSquare],
  [/bot/i, Bot],
];

export function toolIcon(tool: string) {
  const name = tool.replace(/^mcp__\w+?__/, "");
  return ICONS.find(([re]) => re.test(name))?.[1] ?? Wrench;
}

export function formatInput(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input === "string") return input;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}

export function ToolStep({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const Icon = toolIcon(part.tool);
  const input = formatInput(part.input);
  const output = part.output ?? "";
  const long = output.length > 2400;
  const hasDetails = !!input || !!output;

  return (
    <div className="min-w-0">
      <button
        onClick={() => hasDetails && setOpen((v) => !v)}
        className={cn(
          "group/tool -ml-2 inline-flex h-8 max-w-full items-center gap-2 rounded-xl px-2 text-[13px] text-muted transition-colors duration-[120ms]",
          hasDetails && "hover:bg-hover hover:text-fg",
        )}
      >
        <span className="inline-flex size-4 shrink-0 items-center justify-center">
          {part.status === "running" ? <Spinner className="size-3.5" /> : <Icon className="size-3.5" />}
        </span>
        <span className={cn("truncate", part.status === "running" && "text-fg")}>{part.title}</span>
        {part.status === "error" ? <TriangleAlert className="size-3.5 shrink-0 text-danger" /> : null}
        {part.status === "denied" ? <Ban className="size-3.5 shrink-0 text-danger" /> : null}
        {hasDetails ? (
          <ChevronRight className={cn("size-3.5 shrink-0 opacity-0 transition-[transform,opacity] duration-[160ms] group-hover/tool:opacity-100", open && "rotate-90 opacity-100")} />
        ) : null}
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="selectable mt-1 mb-2 ml-1 space-y-2 border-l border-border pl-4">
              <div className="font-mono text-[11px] text-muted">{part.tool}</div>
              {input ? (
                <pre className="max-h-60 overflow-auto rounded-xl bg-surface p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap">{input}</pre>
              ) : null}
              {output ? (
                <div>
                  <pre className="max-h-80 overflow-auto rounded-xl bg-surface p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap">
                    {long && !full ? `${output.slice(0, 2400)}…` : output}
                  </pre>
                  {long ? (
                    <button onClick={() => setFull((v) => !v)} className="mt-1 text-[12px] text-muted hover:text-fg">
                      {full ? "Weniger anzeigen" : "Alles anzeigen"}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
