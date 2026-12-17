"use client";

import type { MessagePart } from "@bibubots/shared";
import { Blocks, ChevronRight, PlugZap, Sparkles } from "lucide-react";
import { openExtensions } from "@/components/extensions/ext-store";

type SuggestionPart = Extract<MessagePart, { type: "suggestion" }>;

const KIND = {
  mcp: { icon: PlugZap, label: "Verbindung" },
  skill: { icon: Sparkles, label: "Skill" },
  plugin: { icon: Blocks, label: "Plugin" },
} as const;

/** A bot suggests an extension: compact card, "Ansehen" opens Erweiterungen → Vorschläge. */
export function SuggestionCard({ part }: { part: SuggestionPart }) {
  const k = KIND[part.kind];
  return (
    <div className="w-full max-w-[min(100%,420px)] rounded-2xl border border-border bg-bg p-3.5">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[28%] bg-surface-2 text-fg">
          <k.icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">Vorschlag: {part.name}</div>
          <div className="text-[11.5px] text-muted">{k.label}</div>
          <p className="selectable mt-0.5 text-[13px] leading-snug text-muted">{part.reason}</p>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <button
          onClick={() => openExtensions("suggestions")}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-accent pr-2.5 pl-3.5 text-[13px] font-medium text-accent-fg transition-opacity duration-[120ms] ease-out hover:opacity-90 active:opacity-80"
        >
          Ansehen <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
