"use client";

import * as D from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { useApp, type SettingsTab } from "@/store/app";
import { GROUP_LABEL, TABS, type TabDef } from "./tabs";

function matches(t: TabDef, q: string) {
  return `${t.label} ${t.keywords}`.toLowerCase().includes(q);
}

/** Settings as a large dialog: section list with search on the left, the open section on the right. */
export function SettingsDialog() {
  const tab = useApp((s) => s.settingsTab);
  const openSettings = useApp((s) => s.openSettings);
  const user = useApp((s) => s.user);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const open = tab !== null;
  const current = TABS.find((t) => t.id === tab) ?? TABS[0]!;
  const q = query.trim().toLowerCase();
  const visible = q ? TABS.filter((t) => matches(t, q)) : TABS;
  const select = (id: SettingsTab) => openSettings(id);
  const listRef = useRef<HTMLDivElement>(null);

  // Phones show the sections as a scrolling row: keep the open one in view.
  useEffect(() => {
    if (!tab) return;
    const t = setTimeout(() => listRef.current?.querySelector(`[data-tab="${tab}"]`)?.scrollIntoView({ block: "nearest", inline: "center" }), 0);
    return () => clearTimeout(t);
  }, [tab]);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && visible[0]) select(visible[0].id);
    if (e.key === "Escape" && query) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
    }
  };

  return (
    <D.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          openSettings(null);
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
            const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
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
          <div className="flex h-14 shrink-0 items-center gap-2 pr-2 pl-5 md:hidden">
            <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">Einstellungen</span>
            <D.Close asChild>
              <IconButton label="Schließen" tooltip={false}>
                <X />
              </IconButton>
            </D.Close>
          </div>

          {/* Section list */}
          <nav className="flex shrink-0 flex-col border-b border-border md:w-[260px] md:border-r md:border-b-0">
            <div className="hidden p-3 md:block">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder="Suchen"
                  aria-label="Einstellungen durchsuchen"
                  className="h-9 w-full rounded-xl bg-surface pr-9 pl-9 text-[13.5px] placeholder:text-muted"
                />
                <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-border px-1.5 text-[11px] text-muted">/</kbd>
              </div>
            </div>
            <div ref={listRef} className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-2 md:min-h-0 md:flex-1 md:flex-col md:overflow-x-visible md:overflow-y-auto md:pt-1">
              {visible.map((t, i) => {
                const label = GROUP_LABEL[t.group];
                const groupStart = label && !q && visible[i - 1]?.group !== t.group;
                const active = t.id === current.id;
                return (
                  <div key={t.id} className="contents">
                    {groupStart ? <div className="hidden px-2.5 pt-4 pb-1 text-[11.5px] font-medium text-muted md:block">{label}</div> : null}
                    <button
                      data-tab={t.id}
                      onClick={() => select(t.id)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-9 shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] whitespace-nowrap transition-colors duration-[120ms]",
                        active ? "font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg",
                      )}
                    >
                      {active ? (
                        <motion.span
                          layoutId="settings-tab"
                          transition={{ type: "spring", stiffness: 700, damping: 48 }}
                          className="absolute inset-0 rounded-xl bg-surface-2"
                        />
                      ) : null}
                      <t.icon className="relative size-4 shrink-0" />
                      <span className="relative">{t.label}</span>
                    </button>
                  </div>
                );
              })}
              {!visible.length ? <p className="px-2.5 py-2 text-[12.5px] text-muted">Nichts gefunden.</p> : null}
            </div>
            {user ? (
              <div className="hidden items-center gap-2.5 border-t border-border px-4 py-3 md:flex">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fg text-[12px] font-semibold text-bg">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] leading-tight font-medium">{user.name}</span>
                  <span className="block truncate text-[11.5px] leading-tight text-muted">{user.email}</span>
                </span>
              </div>
            ) : null}
          </nav>

          {/* Open section */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="hidden h-14 shrink-0 items-center gap-2 border-b border-border pr-3 pl-8 md:flex">
              <D.Title className="min-w-0 flex-1 truncate text-[15px]">
                <span className="text-muted">Einstellungen</span>
                <span className="mx-2 text-muted">/</span>
                <span className="font-medium">{current.label}</span>
              </D.Title>
              <D.Close asChild>
                <IconButton label="Schließen" tooltip={false}>
                  <X />
                </IconButton>
              </D.Close>
            </header>
            <div className="scroll-area min-h-0 flex-1">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
                  className="mx-auto max-w-[760px] px-5 pt-6 pb-10 md:px-8 md:pt-8"
                >
                  <current.Body />
                </motion.div>
              </AnimatePresence>
            </div>
          </section>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
