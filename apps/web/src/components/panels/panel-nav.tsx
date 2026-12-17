"use client";

import { ListTodo, Monitor, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import type { PanelTab } from "@/store/app";

export const LIVE_TABS: { id: PanelTab; label: string; icon: LucideIcon }[] = [
  { id: "screen", label: "Bildschirm", icon: Monitor },
  { id: "tasks", label: "Aufträge", icon: ListTodo },
];

/** Two-way segmented control for the live views; the active pill slides (spring). */
export function PanelNav({ value, onChange, idPrefix }: { value: PanelTab; onChange: (t: PanelTab) => void; idPrefix: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = LIVE_TABS.findIndex((t) => t.id === value);
    const n = LIVE_TABS.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    onChange(LIVE_TABS[next]!.id);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" aria-label="Live-Ansicht" onKeyDown={onKeyDown} className="flex w-full items-center gap-0.5 rounded-full bg-surface p-[3px]">
      {LIVE_TABS.map((t, i) => {
        const active = t.id === value;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            id={`${idPrefix}-tab-${t.id}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cn(
              "relative inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium whitespace-nowrap outline-none",
              "transition-colors duration-[150ms] ease-[var(--ease-out)] focus-visible:ring-2 focus-visible:ring-fg/25",
              active ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {active ? (
              <motion.span
                layoutId={`${idPrefix}-live-pill`}
                transition={{ type: "spring", stiffness: 700, damping: 48 }}
                className="absolute inset-0 rounded-full bg-bg shadow-[0_1px_2px_rgba(0,0,0,0.08),0_0_0_1px_var(--border)]"
              />
            ) : null}
            <Icon className="relative size-4 shrink-0" />
            <span className="relative">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
