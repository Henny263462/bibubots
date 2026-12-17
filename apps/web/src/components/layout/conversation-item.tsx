"use client";

import type { Conversation } from "@bibubots/shared";
import { Archive, ArchiveRestore, Bell, BellOff, MessageCircle, Pencil, Pin, PinOff, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BotAvatar, GroupAvatar } from "@/components/bots/bot-avatar";
import { CountBadge } from "@/components/ui/badge";
import { Confirm } from "@/components/ui/dialog";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { setChatArchived } from "@/lib/archive";
import { setChatPinned } from "@/lib/pin";
import { cn, errorMessage, formatListTime, plainPreview } from "@/lib/utils";
import { useApp } from "@/store/app";

/** One chat in the sidebar list, with its context menu (pin, mute, archive, delete). */
export function ConversationItem({ conversation: c, active, archived }: { conversation: Conversation; active: boolean; archived: boolean }) {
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
    return a === "working" ? `${name}arbeitet …` : `${name}denkt nach …`;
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
                {c.pinnedAt && !archived ? <Pin aria-label="Angeheftet" className="size-3 shrink-0 rotate-45 self-center text-muted" /> : null}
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
              const s = useApp.getState();
              if (c.kind === "group") s.openGroupSettings(c.id);
              else if (c.botId) s.openBotSettings(c.botId);
            }}
          >
            <Pencil /> Bearbeiten
          </ContextMenuItem>
          {!archived ? (
            <ContextMenuItem onSelect={() => void setChatPinned(c, !c.pinnedAt)}>
              {c.pinnedAt ? <PinOff /> : <Pin />} {c.pinnedAt ? "Loslösen" : "Anheften"}
            </ContextMenuItem>
          ) : null}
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
