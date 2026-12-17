"use client";

import { Archive, ArrowLeft, Bot as BotIcon, MessageCircle, Plus, Puzzle, Search, ShieldCheck, Users, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { CountBadge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/menu";
import { isArchived } from "@/lib/archive";
import { compareConversations } from "@/lib/pin";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";
import { AccountMenu } from "./account-menu";
import { ConversationItem } from "./conversation-item";
import { UsageRing } from "./usage-ring";

export { signOut } from "./account-menu";

export function Sidebar({ activeId, className }: { activeId: string | null; className?: string }) {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const killSwitch = useApp((s) => s.settings?.killSwitch ?? false);
  const pendingCount = useApp((s) => Object.values(s.approvals).filter((a) => a.status === "pending").length);
  const { conversations, bots } = useApp(useShallow((s) => ({ conversations: s.conversations, bots: s.bots })));
  const setCreateBotOpen = useApp((s) => s.setCreateBotOpen);
  const setCreateGroupOpen = useApp((s) => s.setCreateGroupOpen);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(conversations)
      .filter((c) => {
        const bot = c.botId ? bots[c.botId] : null;
        if (c.kind === "direct" && !bot) return false;
        if (!q) return true;
        const hay = [c.title, bot?.name, bot?.role, c.lastMessagePreview].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(q);
      })
      .sort(compareConversations);
  }, [conversations, bots, query]);

  const visible = list.filter((c) => isArchived(c, bots) === showArchived);
  const archivedCount = useMemo(
    () => Object.values(conversations).filter((c) => (c.kind !== "direct" || (c.botId && bots[c.botId])) && isArchived(c, bots)).length,
    [conversations, bots],
  );
  // Leave the archive view once it is empty (e.g. after restoring the last chat).
  useEffect(() => {
    if (showArchived && archivedCount === 0) setShowArchived(false);
  }, [showArchived, archivedCount]);

  return (
    <aside className={cn("flex h-full min-h-0 flex-col bg-bg", className)}>
      <div className="flex h-14 shrink-0 items-center gap-1 pr-2 pl-4">
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5">
          <img src="/icon.svg" alt="" className="size-7 rounded-[8px]" draggable={false} />
          <span className="truncate text-[15px] font-semibold tracking-tight">BibuBots</span>
        </Link>
        {pendingCount > 0 ? (
          <div className="relative">
            <IconButton label="Freigaben" tooltipSide="bottom" asChild>
              <Link href="/approvals">
                <ShieldCheck />
              </Link>
            </IconButton>
            <CountBadge count={pendingCount} className="pointer-events-none absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px]" />
          </div>
        ) : null}
        <UsageRing />
        <IconButton label="Erweiterungen" tooltipSide="bottom" onClick={() => useApp.getState().openExtensions()}>
          <Puzzle />
        </IconButton>
        <Dropdown>
          <DropdownTrigger asChild>
            <IconButton label="Neu" tooltipSide="bottom">
              <Plus />
            </IconButton>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownItem onSelect={() => setCreateBotOpen(true)}>
              <BotIcon /> Neuer Bot
            </DropdownItem>
            <DropdownItem onSelect={() => setCreateGroupOpen(true)}>
              <Users /> Neue Gruppe
            </DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>

      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Suchen"
            className="h-9 w-full rounded-full bg-surface pr-8 pl-9 text-[13.5px] placeholder:text-muted transition-colors focus:bg-surface-2"
          />
          {query ? (
            <button aria-label="Suche leeren" onClick={() => setQuery("")} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted hover:text-fg">
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {killSwitch ? (
        <button onClick={() => useApp.getState().openSettings("kill")} className="mx-3 mb-2 flex text-left items-center gap-2 rounded-2xl border border-danger/30 bg-danger/8 px-3 py-2 text-[12.5px] text-danger">
          <span className="size-2 rounded-full bg-danger" /> Not-Aus ist aktiv – alle Bots pausieren
        </button>
      ) : null}

      <div className="scroll-area min-h-0 flex-1 px-2 pb-2">
        {showArchived ? (
          <div className="mb-1 flex h-9 items-center gap-1 pr-1 pl-1">
            <IconButton label="Zurück zu allen Chats" size="sm" onClick={() => setShowArchived(false)}>
              <ArrowLeft />
            </IconButton>
            <span className="flex-1 text-[13px] font-medium">Archiviert</span>
            <span className="text-[12px] text-muted tabular-nums">{archivedCount}</span>
          </div>
        ) : null}
        <AnimatePresence initial={false}>
          {visible.map((c) => (
            <motion.div
              key={c.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", stiffness: 700, damping: 50, opacity: { duration: 0.12 } }}
            >
              <ConversationItem conversation={c} active={c.id === activeId} archived={showArchived} />
            </motion.div>
          ))}
        </AnimatePresence>
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-[13px] text-muted">
            <MessageCircle className="size-5" />
            {query ? "Nichts gefunden." : showArchived ? "Keine archivierten Chats." : "Noch keine Chats. Leg deinen ersten Bot an."}
            {!query && !showArchived ? (
              <button onClick={() => setCreateBotOpen(true)} className="mt-1 inline-flex h-9 items-center gap-2 rounded-full bg-accent px-4 text-[13px] font-medium text-accent-fg hover:opacity-90">
                <Plus className="size-4" /> Neuer Bot
              </button>
            ) : null}
          </div>
        ) : null}
        {!showArchived && archivedCount > 0 ? (
          <button onClick={() => setShowArchived(true)} className="mt-1 flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg">
            <Archive className="size-4" /> <span className="flex-1 text-left">Archiviert</span>
            <span className="text-[12px] tabular-nums">{archivedCount}</span>
          </button>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border p-2">
        <AccountMenu />
      </div>
    </aside>
  );
}
