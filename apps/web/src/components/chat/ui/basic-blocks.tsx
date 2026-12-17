"use client";

import type { UiLeaf } from "@bibubots/shared";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, ExternalLink } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { api } from "@/lib/api";
import { openExternal } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { Markdown } from "../markdown";
import { ActionPill, ENTER, TONE_DOT, TONE_TEXT, UiIcon } from "./kit";

type Of<T extends UiLeaf["type"]> = Extract<UiLeaf, { type: T }>;

/** Simple blocks of the card library: text, heading, badges, facts, numbers, lists, tables, links, images. */

export function TextBlock({ b }: { b: Of<"text"> }) {
  return (
    <div className={cn("selectable", TONE_TEXT[b.tone], b.size === "sm" && "text-[13px]", b.size === "lg" && "text-[17px] leading-snug font-medium")}>
      <Markdown text={b.text} />
    </div>
  );
}

export function HeadingBlock({ b }: { b: Of<"heading"> }) {
  return (
    <div className="flex items-start gap-2.5">
      {b.icon ? (
        <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2">
          <UiIcon name={b.icon} />
        </span>
      ) : null}
      <div className="min-w-0">
        <div className="text-[15.5px] leading-snug font-semibold">{b.text}</div>
        {b.subtitle ? <div className="mt-0.5 text-[13px] text-muted">{b.subtitle}</div> : null}
      </div>
    </div>
  );
}

export function BadgesBlock({ b }: { b: Of<"badges"> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {b.items.map((it, i) => (
        <span key={i} className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border px-2.5 text-[12px] font-medium">
          {it.tone !== "default" ? <span className={cn("size-1.5 rounded-full", TONE_DOT[it.tone])} /> : null}
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function KvBlock({ b }: { b: Of<"kv"> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
      {b.items.map((it, i) => (
        <div key={i} className="contents">
          <dt className="flex items-center gap-1.5 text-muted">
            <UiIcon name={it.icon} className="size-3.5" />
            {it.label}
          </dt>
          <dd className="selectable min-w-0 break-words">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TREND = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight } as const;

export function StatBlock({ b }: { b: Of<"stat"> }) {
  const T = b.trend ? TREND[b.trend] : null;
  return (
    <div className="min-w-0 rounded-2xl bg-surface px-3.5 py-3">
      <div className="truncate text-[12.5px] text-muted">{b.label}</div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-[24px] leading-tight font-semibold tracking-tight tabular-nums">{b.value}</span>
        {b.delta || T ? (
          <span className={cn("inline-flex items-center gap-0.5 text-[12.5px] font-medium tabular-nums", b.trend === "up" && "text-success", b.trend === "down" && "text-danger", (!b.trend || b.trend === "flat") && "text-muted")}>
            {T ? <T className="size-3.5" /> : null}
            {b.delta}
          </span>
        ) : null}
      </div>
      {b.hint ? <div className="mt-0.5 text-[12px] text-muted">{b.hint}</div> : null}
    </div>
  );
}

export function ProgressBlock({ b }: { b: Of<"progress"> }) {
  const reduce = useReducedMotion();
  const v = Math.max(0, Math.min(100, b.value));
  return (
    <div>
      {b.label || b.hint ? (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
          <span className="truncate">{b.label}</span>
          <span className="shrink-0 text-muted tabular-nums">{b.hint ?? `${Math.round(v)} %`}</span>
        </div>
      ) : null}
      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
        <motion.div
          className={cn("h-full rounded-full", b.tone === "default" || b.tone === "info" ? "bg-fg" : TONE_DOT[b.tone])}
          initial={reduce ? false : { width: 0 }}
          animate={{ width: `${v}%` }}
          transition={{ type: "spring", stiffness: 180, damping: 26 }}
        />
      </div>
    </div>
  );
}

export function ListBlock({ b }: { b: Of<"list"> }) {
  const reduce = useReducedMotion();
  const checklist = b.items.some((it) => it.done !== undefined);
  const keys = new Set<string>();
  // Stable keys so the bot's updates (tick, add, remove) animate per item instead of re-rendering the list.
  const keyOf = (it: Of<"list">["items"][number], i: number) => {
    const k = it.action?.id ?? it.title;
    if (keys.has(k)) return `${k}:${i}`;
    keys.add(k);
    return k;
  };
  return (
    <ul className="-mx-1 flex flex-col">
      <AnimatePresence initial={false}>
        {b.items.map((it, i) => (
          <motion.li
            key={keyOf(it, i)}
            layout={reduce ? false : "position"}
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={ENTER}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-3 rounded-xl px-1 py-1.5">
              {checklist ? (
                <span
                  className={cn(
                    "inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out",
                    it.done ? "border-fg bg-fg text-bg" : "border-border",
                  )}
                >
                  <AnimatePresence initial={false}>
                    {it.done ? (
                      <motion.span key="tick" initial={reduce ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: "spring", stiffness: 700, damping: 30 }}>
                        <Check className="size-3" strokeWidth={3} />
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </span>
              ) : it.icon ? (
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                  <UiIcon name={it.icon} />
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                <div className={cn("text-[14px] leading-snug transition-colors duration-150", it.done && "text-muted line-through decoration-muted/60")}>{it.title}</div>
                {it.subtitle ? <div className="mt-0.5 line-clamp-2 text-[12.5px] text-muted">{it.subtitle}</div> : null}
              </div>
              {it.meta ? <span className="shrink-0 text-[12.5px] text-muted tabular-nums">{it.meta}</span> : null}
              {it.action ? <ActionPill id={it.action.id} label={it.action.label} size="sm" /> : null}
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

export function TableBlock({ b }: { b: Of<"table"> }) {
  const align = (i: number) => {
    const a = b.align?.[i] ?? (b.rows.every((r) => typeof r[i] === "number") ? "right" : "left");
    return a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left";
  };
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="selectable w-full border-collapse text-[13px] tabular-nums">
        <thead>
          <tr>
            {b.columns.map((c, i) => (
              <th key={i} className={cn("border-b border-border px-2 pb-1.5 font-medium whitespace-nowrap text-muted", align(i))}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, ri) => (
            <tr key={ri} className="transition-colors duration-[120ms] hover:bg-hover">
              {b.columns.map((_, ci) => (
                <td key={ci} className={cn("border-b border-border/60 px-2 py-1.5 align-top", align(ci), ri === b.rows.length - 1 && "border-b-0")}>
                  {typeof r[ci] === "number" ? (r[ci] as number).toLocaleString("de-DE") : (r[ci] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LinkBlock({ b }: { b: Of<"link"> }) {
  let host = "";
  try {
    host = new URL(b.url).hostname.replace(/^www\./, "");
  } catch {
    host = b.url;
  }
  return (
    <a
      href={b.url}
      target="_blank"
      rel="noreferrer noopener"
      onClick={(e) => {
        e.preventDefault();
        openExternal(b.url);
      }}
      className="group/link flex items-center gap-3 rounded-2xl border border-border px-3 py-2.5 transition-colors duration-[120ms] hover:bg-hover"
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2">
        <ExternalLink className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{b.label}</span>
        <span className="block truncate text-[12px] text-muted">{b.description ?? host}</span>
      </span>
    </a>
  );
}

export function ImageBlock({ b }: { b: Of<"image"> }) {
  const src = b.src.startsWith("att_") ? api.attachmentUrl(b.src) : b.src.startsWith("https://") ? b.src : null;
  if (!src) return null;
  return (
    <figure>
      <img src={src} alt={b.alt ?? ""} loading="lazy" draggable={false} referrerPolicy="no-referrer" className="max-h-80 w-full rounded-2xl border border-border object-cover" />
      {b.caption ? <figcaption className="mt-1.5 text-[12.5px] text-muted">{b.caption}</figcaption> : null}
    </figure>
  );
}
