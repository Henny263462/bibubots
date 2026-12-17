"use client";

import * as D from "@radix-ui/react-dialog";
import { Search, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

export type SectionDef<T extends string> = {
  id: T;
  label: string;
  icon: LucideIcon;
  /** Sections of one group are listed together under its label (see `groupLabels`). */
  group?: string;
  /** Extra words the search matches. */
  keywords?: string;
  /**
   * "page" (default): centred column (max 760 px) that scrolls as a whole.
   * "fill": the section gets the whole content area and handles its own scrolling.
   */
  layout?: "page" | "fill";
};

function matches(t: SectionDef<string>, q: string) {
  return `${t.label} ${t.keywords ?? ""}`.toLowerCase().includes(q);
}

/**
 * Large dialog with a section list (search, groups, sliding highlight) on the left and the open
 * section on the right. On phones it is full-screen: title bar on top, sections as a chip row.
 * Used by the app settings, bot settings and group settings.
 */
export function SectionDialog<T extends string>({
  open,
  onClose,
  title,
  mobileTitle,
  headerLeading,
  sections,
  groupLabels,
  current,
  onSelect,
  layoutId,
  searchLabel,
  navTop,
  navFooter,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Shown before " / Section" in the header. */
  title: ReactNode;
  mobileTitle?: ReactNode;
  /** Optional control before the title (e.g. a back button). */
  headerLeading?: ReactNode;
  sections: SectionDef<T>[];
  groupLabels?: Record<string, string | null>;
  current: T;
  onSelect: (id: T) => void;
  /** Unique per dialog, for the sliding highlight. */
  layoutId: string;
  searchLabel: string;
  /** Desktop only: above the search field (e.g. who the settings belong to). */
  navTop?: ReactNode;
  /** Desktop only: below the section list. */
  navFooter?: ReactNode;
  /** Body of the open section. */
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const active = sections.find((t) => t.id === current) ?? sections[0];
  const q = query.trim().toLowerCase();
  const visible = q ? sections.filter((t) => matches(t, q)) : sections;

  // Phones show the sections as a scrolling row: keep the open one in view.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => listRef.current?.querySelector(`[data-tab="${current}"]`)?.scrollIntoView({ block: "nearest", inline: "center" }), 0);
    return () => clearTimeout(t);
  }, [open, current]);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && visible[0]) onSelect(visible[0].id);
    if (e.key === "Escape" && query) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
    }
  };

  const close = (
    <D.Close asChild>
      <IconButton label="Schließen" tooltip={false}>
        <X />
      </IconButton>
    </D.Close>
  );

  return (
    <D.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          onClose();
          setQuery("");
        }
      }}
    >
      <D.Portal>
        <D.Overlay className="anim-overlay fixed inset-0 z-[60] bg-[var(--overlay)]" />
        <D.Content
          aria-describedby={undefined}
          onContextMenu={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement).isContentEditable;
            if (e.key === "/" && !typing) {
              e.preventDefault();
              searchRef.current?.focus();
            }
          }}
          className={cn(
            "anim-dialog fixed inset-0 z-[61] flex flex-col overflow-hidden bg-bg md:flex-row",
            "md:inset-auto md:top-1/2 md:left-1/2 md:h-[min(86vh,820px)] md:w-[calc(100vw-48px)] md:max-w-[1120px] md:-translate-x-1/2 md:-translate-y-1/2",
            "md:rounded-3xl md:border md:border-border md:shadow-pop",
          )}
        >
          {/* Phones: title bar on top, sections as a scrolling row below it. */}
          <div className="flex h-14 shrink-0 items-center gap-1 pr-2 pl-3 md:hidden">
            {headerLeading}
            <span className={cn("min-w-0 flex-1 truncate text-[16px] font-semibold", !headerLeading && "pl-2")}>{mobileTitle ?? title}</span>
            {close}
          </div>

          {/* Section list */}
          <nav className="flex shrink-0 flex-col border-b border-border md:w-[260px] md:border-r md:border-b-0">
            {navTop ? <div className="hidden md:block">{navTop}</div> : null}
            <div className="hidden p-3 md:block">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder="Suchen"
                  aria-label={searchLabel}
                  className="h-9 w-full rounded-xl bg-surface pr-9 pl-9 text-[13.5px] placeholder:text-muted"
                />
                <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-border px-1.5 text-[11px] text-muted">/</kbd>
              </div>
            </div>
            <div ref={listRef} className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-2 md:min-h-0 md:flex-1 md:flex-col md:overflow-x-visible md:overflow-y-auto md:pt-1">
              {visible.map((t, i) => {
                const label = t.group ? groupLabels?.[t.group] : null;
                const groupStart = label && !q && visible[i - 1]?.group !== t.group;
                const isActive = t.id === active?.id;
                return (
                  <div key={t.id} className="contents">
                    {groupStart ? <div className="hidden px-2.5 pt-4 pb-1 text-[11.5px] font-medium text-muted md:block">{label}</div> : null}
                    <button
                      data-tab={t.id}
                      onClick={() => onSelect(t.id)}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative flex h-9 shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] whitespace-nowrap transition-colors duration-[120ms]",
                        isActive ? "font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg",
                      )}
                    >
                      {isActive ? (
                        <motion.span layoutId={layoutId} transition={{ type: "spring", stiffness: 700, damping: 48 }} className="absolute inset-0 rounded-xl bg-surface-2" />
                      ) : null}
                      <t.icon className="relative size-4 shrink-0" />
                      <span className="relative">{t.label}</span>
                    </button>
                  </div>
                );
              })}
              {!visible.length ? <p className="px-2.5 py-2 text-[12.5px] text-muted">Nichts gefunden.</p> : null}
            </div>
            {navFooter ? <div className="hidden border-t border-border md:block">{navFooter}</div> : null}
          </nav>

          {/* Open section */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="hidden h-14 shrink-0 items-center gap-2 border-b border-border pr-3 pl-8 md:flex">
              {headerLeading ? <div className="-ml-4 flex">{headerLeading}</div> : null}
              <D.Title className="min-w-0 flex-1 truncate text-[15px]">
                <span className="text-muted">{title}</span>
                <span className="mx-2 text-muted">/</span>
                <span className="font-medium">{active?.label}</span>
              </D.Title>
              {close}
            </header>
            <div className="relative min-h-0 flex-1">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={active?.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
                  className={cn("absolute inset-0", active?.layout === "fill" ? "flex flex-col" : "scroll-area")}
                >
                  {active?.layout === "fill" ? children : <div className="mx-auto max-w-[760px] px-5 pt-6 pb-10 md:px-8 md:pt-8">{children}</div>}
                </motion.div>
              </AnimatePresence>
            </div>
          </section>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
