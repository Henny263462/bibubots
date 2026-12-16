"use client";

import type { Conversation } from "@bibubots/shared";
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Bot as BotIcon,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar, GroupAvatar } from "@/components/bots/bot-avatar";
import { CountBadge } from "@/components/ui/badge";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/menu";
import { api } from "@/lib/api";
import { isArchived, setChatArchived } from "@/lib/archive";
import { authClient } from "@/lib/auth-client";
import { cn, errorMessage, formatListTime, plainPreview } from "@/lib/utils";
import { showPanel, useApp } from "@/store/app";
import { toast } from "sonner";

export function signOut() {
  void authClient.signOut().finally(() => {
    useApp.getState().reset();
    window.location.replace("/login");
  });
}

function sortKey(c: Conversation) {
  return Date.parse(c.lastMessageAt ?? c.createdAt);
}

export function Sidebar({ activeId, className }: { activeId: string | null; className?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const user = useApp((s) => s.user);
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
      .sort((a, b) => sortKey(b) - sortKey(a));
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
        <div className="relative">
          <IconButton label="Freigaben" tooltipSide="bottom" asChild>
            <Link href="/approvals">
              <ShieldCheck />
            </Link>
          </IconButton>
          {pendingCount > 0 ? <CountBadge count={pendingCount} className="pointer-events-none absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px]" /> : null}
        </div>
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
        <Dropdown>
          <DropdownTrigger asChild>
            <IconButton label="Menü" tooltipSide="bottom">
              <Settings />
            </IconButton>
          </DropdownTrigger>
          <DropdownContent className="min-w-[220px]">
            {user ? (
              <DropdownLabel>
                <span className="block truncate normal-case tracking-normal text-fg">{user.name}</span>
                <span className="block truncate font-normal normal-case tracking-normal">{user.email}</span>
              </DropdownLabel>
            ) : null}
            <DropdownSeparator />
            <DropdownItem onSelect={() => router.push("/settings")}>
              <Settings /> Einstellungen
            </DropdownItem>
            {user?.role === "admin" ? (
              <DropdownItem onSelect={() => router.push("/admin")}>
                <Wrench /> Verwaltung
              </DropdownItem>
            ) : null}
            <DropdownSeparator />
            <DropdownItem onSelect={signOut}>
              <LogOut /> Abmelden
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
        <Link href="/settings#not-aus" className="mx-3 mb-2 flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/8 px-3 py-2 text-[12.5px] text-danger">
          <span className="size-2 rounded-full bg-danger" /> Not-Aus ist aktiv – alle Bots pausieren
        </Link>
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
              transition={{ type: "spring", stiffness: 500, damping: 45, opacity: { duration: 0.15 } }}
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
    </aside>
  );
}

function ConversationItem({ conversation: c, active, archived }: { conversation: Conversation; active: boolean; archived: boolean }) {
  const router = useRouter();
  const bot = useApp((s) => (c.botId ? s.bots[c.botId] : undefined));
  const memberBotIds = useMemo(() => c.members.filter((m) => m.kind === "bot").map((m) => m.id), [c.members]);
  const activityText = useApp((s) => {
    const act = s.activity[c.id];
    if (!act) return null;
    const entries = Object.entries(act);
    if (!entries.length) return null;
    const [botId, a] = entries[0]!;
    const name = c.kind === "group" ? `${s.bots[botId]?.name ?? "Bot"} ` : "";
    return a === "working" ? `${name}arbeitet …` : `${name}tippt …`;
  });
  const hasApproval = useApp((s) => Object.values(s.approvals).some((a) => a.status === "pending" && (a.conversationId === c.id || (c.kind === "direct" && a.botId === c.botId))));
  const upsertConversation = useApp((s) => s.upsertConversation);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const title = c.kind === "direct" ? (bot?.name ?? c.title) : c.title;
  const href = `/c/${c.id}`;

  const toggleMute = async () => {
    try {
      const updated = await api.call("PATCH /api/conversations/:id", { params: { id: c.id }, body: { settings: { muted: !c.settings.muted } } });
      upsertConversation(updated);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const doDelete = async () => {
    setDeleting(true);
    try {
      if (c.kind === "direct" && c.botId) await api.call("DELETE /api/bots/:id", { params: { id: c.botId } });
      else await api.call("DELETE /api/conversations/:id", { params: { id: c.id } });
      useApp.getState().removeConversation(c.id);
      if (c.botId && c.kind === "direct") useApp.getState().removeBot(c.botId);
      if (active) router.push("/");
      setConfirmDelete(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            href={href}
            prefetch={false}
            className={cn(
              "group flex h-[68px] items-center gap-3 rounded-2xl px-2.5 transition-colors duration-[120ms]",
              active ? "bg-surface-2" : "hover:bg-hover",
            )}
          >
            {c.kind === "direct" && c.botId ? <BotAvatar botId={c.botId} size={44} statusDot /> : <GroupAvatar botIds={memberBotIds} size={44} />}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{title}</span>
                <span className={cn("shrink-0 text-[11.5px] tabular-nums", c.unread > 0 && !c.settings.muted ? "font-medium text-fg" : "text-muted")}>
                  {formatListTime(c.lastMessageAt)}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-2">
                <span className={cn("min-w-0 flex-1 truncate text-[13px]", activityText ? "text-fg" : "text-muted")}>
                  {activityText ?? (c.lastMessagePreview ? plainPreview(c.lastMessagePreview) : null) ?? (c.kind === "direct" ? (bot?.role || bot?.description || "Neuer Chat") : `${memberBotIds.length} Bots`)}
                </span>
                {archived ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void setChatArchived(c, false);
                    }}
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-border px-2 text-[11.5px] font-medium text-fg transition-colors hover:bg-hover"
                  >
                    <ArchiveRestore className="size-3" /> Wiederherstellen
                  </button>
                ) : null}
                {hasApproval ? <ShieldCheck className="size-3.5 shrink-0 text-warning" /> : null}
                {c.settings.muted ? <BellOff className="size-3.5 shrink-0 text-muted" /> : null}
                <CountBadge count={c.unread} muted={c.settings.muted} />
              </div>
            </div>
          </Link>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => router.push(href)}>
            <MessageCircle /> Öffnen
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              router.push(href);
              setTimeout(() => showPanel({ tab: c.kind === "group" ? "group" : "profile", botId: null }), 50);
            }}
          >
            <Pencil /> Bearbeiten
          </ContextMenuItem>
          <ContextMenuItem onSelect={toggleMute}>
            {c.settings.muted ? <Bell /> : <BellOff />} {c.settings.muted ? "Stummschaltung aufheben" : "Stummschalten"}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void setChatArchived(c, !archived)}>
            {archived ? <ArchiveRestore /> : <Archive />} {archived ? "Wiederherstellen" : "Archivieren"}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem destructive onSelect={() => setConfirmDelete(true)}>
            <Trash2 /> {c.kind === "direct" ? "Bot löschen …" : "Gruppe löschen …"}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Confirm
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={c.kind === "direct" ? `${title} löschen?` : `Gruppe „${title}“ löschen?`}
        description={c.kind === "direct" ? "Der Bot, sein Chat, sein Gedächtnis und seine Routinen werden entfernt." : "Die Gruppe und ihr Verlauf werden entfernt. Die Bots bleiben erhalten."}
        confirmLabel="Löschen"
        danger
        loading={deleting}
        onConfirm={doDelete}
      />
    </>
  );
}
