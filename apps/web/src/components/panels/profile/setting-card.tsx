"use client";

import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Collapsible settings card: header shows icon, title and a short summary of the current value;
 * the body (the editor) expands in place.
 */
export function SettingCard({
  icon,
  title,
  summary,
  open,
  onOpenChange,
  changed,
  children,
}: {
  icon: ReactNode;
  title: string;
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changed?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={cn("rounded-2xl border bg-bg transition-colors duration-[160ms] ease-out", open ? "border-fg/15" : "border-border")}>
      <button
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={() => onOpenChange(!open)}
        className="flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors duration-[120ms] hover:bg-hover"
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted [&_svg]:size-4">{icon}</span>
        <span className="min-w-0 flex-1 pt-px">
          <span className="flex items-center gap-1.5 text-[13.5px] leading-5 font-medium">
            {title}
            {changed ? <span aria-label="Geändert" className="size-1.5 rounded-full bg-fg" /> : null}
          </span>
          {summary ? <span className="block text-[12.5px] leading-[18px] text-muted">{summary}</span> : null}
        </span>
        <ChevronDown className={cn("mt-1.5 size-4 shrink-0 text-muted transition-transform duration-[160ms] ease-out", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            id={`${id}-body`}
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE, opacity: { duration: 0.12 } }}
            className="overflow-hidden"
          >
            <div className="px-3 pt-1 pb-3">{children}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
