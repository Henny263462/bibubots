"use client";

import type { Bot } from "@bibubots/shared";
import { motion } from "motion/react";
import { AvatarSvg } from "@/components/bots/bot-avatar";
import { cn } from "@/lib/utils";


export const MENTION_RE = /(^|\s)@([\p{L}\p{N}_.-]*)$/u;

export function MentionList({
  bots,
  index,
  onPick,
  onHover,
}: {
  bots: Bot[];
  index: number;
  onPick: (b: Bot) => void;
  onHover: (i: number) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.14 }}
      className="absolute bottom-full left-2 z-20 mb-2 w-64 overflow-hidden rounded-2xl border border-border bg-bg p-1.5 shadow-pop"
      role="listbox"
    >
      <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">Erwähnen</div>
      {bots.map((b, i) => (
        <button
          key={b.id}
          role="option"
          aria-selected={i === index}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(b);
          }}
          onMouseEnter={() => onHover(i)}
          className={cn("flex h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left text-[13.5px]", i === index && "bg-hover")}
        >
          <AvatarSvg appearance={b.appearance} size={24} seed={b.id} animate={false} />
          <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
          {b.role ? <span className="truncate text-[12px] text-muted">{b.role}</span> : null}
        </button>
      ))}
    </motion.div>
  );
}

