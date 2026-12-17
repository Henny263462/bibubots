"use client";

import type { Conversation } from "@bibubots/shared";
import { ArrowLeft, Bell, BellOff, MoreHorizontal, PanelRight, Paperclip, Pencil, Pin, PinOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar, GroupAvatar, useBotAvatarState } from "@/components/bots/bot-avatar";
import { IconButton } from "@/components/ui/icon-button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { BOT_STATUS_LABEL } from "@/lib/labels";
import { setChatPinned } from "@/lib/pin";
import { cn, errorMessage } from "@/lib/utils";
import { useMediaQuery } from "@/lib/use-now";
import { PANEL_INLINE_QUERY, showPanel, useApp } from "@/store/app";
import { Composer, useAttachments } from "./composer";
import { MessageList } from "./message-list";

function DirectSubtitle({ botId }: { botId: string }) {
  const bot = useApp((s) => s.bots[botId]);
  const state = useBotAvatarState(botId);
  if (!bot) return null;
  const label = state === "done" ? "Fertig" : BOT_STATUS_LABEL[state];
  return (
    <span className="truncate">
      <span className={cn(state !== "idle" && state !== "done" && "text-fg")}>{label}</span>
      {bot.role ? ` · ${bot.role}` : ""}
    </span>
  );
}

function ChatHeader({ conversation }: { conversation: Conversation }) {
  const bot = useApp((s) => (conversation.botId ? s.bots[conversation.botId] : undefined));
  const memberIds = conversation.members.filter((m) => m.kind === "bot").map((m) => m.id);
  const memberNames = useApp(useShallow((s) => memberIds.map((id) => s.bots[id]?.name).filter(Boolean)));
  const inline = useMediaQuery(PANEL_INLINE_QUERY);
  const panelOpen = useApp((s) => (inline ? s.panelOpen : s.sheetOpen));
  const upsertConversation = useApp((s) => s.upsertConversation);

  const toggleMute = async () => {
    try {
      const c = await api.call("PATCH /api/conversations/:id", { params: { id: conversation.id }, body: { settings: { muted: !conversation.settings.muted } } });
      upsertConversation(c);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const openSettings = () =>
    conversation.kind === "group" ? useApp.getState().openGroupSettings(conversation.id) : conversation.botId && useApp.getState().openBotSettings(conversation.botId);

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-4">
      <IconButton label="Zurück" className="md:hidden" asChild>
        <Link href="/">
          <ArrowLeft />
        </Link>
      </IconButton>
      <button
        onClick={openSettings}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 pr-2 pl-1 text-left transition-colors duration-[120ms] hover:bg-hover md:flex-none"
      >
        {bot ? <BotAvatar botId={bot.id} size={34} /> : <GroupAvatar botIds={memberIds} size={34} />}
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] leading-tight font-semibold">{bot?.name ?? conversation.title}</span>
          <span className="block truncate text-[12px] leading-tight text-muted">
            {bot ? <DirectSubtitle botId={bot.id} /> : memberNames.join(", ")}
          </span>
        </span>
      </button>
      <div className="hidden flex-1 md:block" />
      {conversation.settings.muted ? <BellOff className="size-4 text-muted" /> : null}
      <Dropdown>
        <DropdownTrigger asChild>
          <IconButton label="Mehr" tooltipSide="bottom">
            <MoreHorizontal />
          </IconButton>
        </DropdownTrigger>
        <DropdownContent>
          <DropdownItem onSelect={openSettings}>
            <Pencil /> {conversation.kind === "group" ? "Gruppe bearbeiten" : "Bot bearbeiten"}
          </DropdownItem>
          {!conversation.archived ? (
            <DropdownItem onSelect={() => void setChatPinned(conversation, !conversation.pinnedAt)}>
              {conversation.pinnedAt ? <PinOff /> : <Pin />} {conversation.pinnedAt ? "Loslösen" : "Anheften"}
            </DropdownItem>
          ) : null}
          <DropdownItem onSelect={toggleMute}>
            {conversation.settings.muted ? <Bell /> : <BellOff />} {conversation.settings.muted ? "Stummschaltung aufheben" : "Stummschalten"}
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
      <IconButton label={panelOpen ? "Live-Ansicht schließen" : "Live-Ansicht öffnen (Bildschirm, Aufträge)"} tooltipSide="bottom" onClick={() => showPanel({ toggle: true })} className={cn(panelOpen && "lg:text-fg")}>
        <PanelRight />
      </IconButton>
    </header>
  );
}

export function ChatView({ conversationId }: { conversationId: string }) {
  const conversation = useApp((s) => s.conversations[conversationId]);
  const attachments = useAttachments();
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  if (!conversation) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-muted">
        <div className="text-[15px] font-medium text-fg">Chat nicht gefunden</div>
        <Link href="/" className="text-[13px] underline underline-offset-2">
          Zur Übersicht
        </Link>
      </div>
    );
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <div
      data-dropzone
      className="relative flex h-full min-w-0 flex-1 flex-col"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) attachments.add(files);
      }}
    >
      <ChatHeader conversation={conversation} />
      <MessageList conversation={conversation} />
      <Composer conversation={conversation} attachments={attachments} />
      <AnimatePresence>
        {dragging ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-3xl border-2 border-dashed border-fg/25 bg-bg/85 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-2 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2">
                <Paperclip className="size-5" />
              </span>
              <span className="text-[15px] font-medium">Dateien hier ablegen</span>
              <span className="text-[12.5px] text-muted">Bilder und Dateien bis 50 MB</span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
