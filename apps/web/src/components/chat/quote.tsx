"use client";

import { cn, plainPreview } from "@/lib/utils";
import { partsText, useApp } from "@/store/app";

/** Compact reply quote at the top of a bubble; tap jumps to the original. */
export function QuoteBlock({ replyToId, onJump, tone, className }: { replyToId: string; onJump?: (id: string) => void; tone: "bot" | "user"; className?: string }) {
  const target = useApp((s) => s.messages[replyToId]);
  const author = useApp((s) =>
    target ? (target.author.kind === "user" ? "Du" : target.author.kind === "bot" ? (s.bots[target.author.id ?? ""]?.name ?? "Bot") : "System") : null,
  );
  const text = target ? plainPreview(partsText(target.parts), 200) || (target.parts.some((p) => p.type === "attachment") ? "Anhang" : "…") : "Ältere Nachricht – antippen zum Anzeigen";
  const user = tone === "user";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onJump?.(replyToId);
      }}
      // contain:inline-size – the (one-line) preview never widens the bubble beyond its own text.
      className={cn(
        "flex w-full max-w-full min-w-[140px] items-stretch gap-2 rounded-[12px] py-[5px] pr-2.5 pl-2 text-left transition-colors duration-[120ms] [contain:inline-size]",
        user ? "bg-bg/[0.14] hover:bg-bg/[0.2]" : "bg-fg/[0.06] hover:bg-fg/[0.09]",
        className,
      )}
    >
      <span className={cn("w-[3px] shrink-0 rounded-full", user ? "bg-bg/55" : "bg-fg/35")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] leading-4 font-semibold">{author ?? "Nachricht"}</span>
        <span className={cn("block truncate text-[12.5px] leading-[18px]", user ? "text-bg/70" : "text-muted")}>{text}</span>
      </span>
    </button>
  );
}

