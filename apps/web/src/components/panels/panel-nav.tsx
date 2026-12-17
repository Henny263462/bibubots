"use client";

import * as T from "@radix-ui/react-tooltip";
import { Brain, CalendarClock, ListTodo, Monitor, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

export type BotTab = "profile" | "screen" | "tasks" | "memory" | "routines" | "skills";

export const BOT_TABS: { id: BotTab; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profil", icon: UserRound },
  { id: "screen", label: "Bildschirm", icon: Monitor },
  { id: "tasks", label: "Aufträge", icon: ListTodo },
  { id: "memory", label: "Gedächtnis", icon: Brain },
  { id: "routines", label: "Routinen", icon: CalendarClock },
  { id: "skills", label: "Skills", icon: Sparkles },
];

/**
 * Compact icon segmented control. Inactive tabs are icon-only (tooltip), the active one grows
 * and shows its label. The total width is fixed, so switching never shifts the layout.
 */
export function PanelNav({ value, onChange, idPrefix }: { value: BotTab; onChange: (t: BotTab) => void; idPrefix: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = BOT_TABS.findIndex((t) => t.id === value);
    const n = BOT_TABS.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    onChange(BOT_TABS[next]!.id);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" aria-label="Bereiche" onKeyDown={onKeyDown} className="flex w-full items-center gap-0.5 rounded-full bg-surface p-[3px]">
      {BOT_TABS.map((t, i) => {
        const active = t.id === value;
        const Icon = t.icon;
        const btn = (
          <button
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            id={`${idPrefix}-tab-${t.id}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            aria-label={t.label}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            style={{ flexGrow: active ? 1 : 0 }}
            className={cn(
              "relative inline-flex h-8 min-w-9 shrink-0 basis-9 items-center justify-center overflow-hidden rounded-full px-2.5",
              "text-[13px] font-medium whitespace-nowrap outline-none",
              "transition-[flex-grow,background-color,color,box-shadow] duration-[180ms] ease-[var(--ease-out)]",
              "focus-visible:ring-2 focus-visible:ring-fg/25",
              active ? "bg-bg text-fg shadow-[0_1px_2px_rgba(0,0,0,0.08),0_0_0_1px_var(--border)]" : "text-muted hover:bg-hover hover:text-fg",
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span
              aria-hidden={!active}
              className={cn("min-w-0 transition-opacity duration-[140ms]", active ? "ml-1.5 opacity-100 delay-[60ms]" : "w-0 opacity-0")}
            >
              {t.label}
            </span>
          </button>
        );
        // Stable tree per tab (no remount on activation, so the width transition runs).
        return (
          <T.Root key={t.id}>
            <T.Trigger asChild>{btn}</T.Trigger>
            <T.Portal>
              {active ? null : (
                <T.Content side="bottom" sideOffset={6} className="anim-pop z-[80] rounded-lg bg-fg px-2 py-1 text-xs font-medium text-bg shadow-pop select-none">
                  {t.label}
                </T.Content>
              )}
            </T.Portal>
          </T.Root>
        );
      })}
    </div>
  );
}
