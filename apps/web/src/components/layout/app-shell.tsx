"use client";

import { RotateCw, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { AvatarSvg } from "@/components/bots/bot-avatar";
import { CreateBotDialog, CreateGroupDialog } from "@/components/bots/create-dialogs";
import { BotSettingsDialog } from "@/components/conversation-settings/bot-settings-dialog";
import { GroupSettingsDialog } from "@/components/conversation-settings/group-settings-dialog";
import { ExtensionsDialog } from "@/components/extensions/extensions-dialog";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { TaskDrawer } from "@/components/chat/task-drawer";
import { WorklogDrawer } from "@/components/chat/worklog";
import { RightPanel } from "@/components/panels/right-panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";
import { getSocket, useRealtime } from "@/store/realtime";
import { Sidebar } from "./sidebar";

export function Splash({ label }: { label?: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 top-[var(--titlebar-h)] flex flex-col items-center justify-center gap-4">
      <span className="dark:invert">
        <AvatarSvg appearance={{ color: "#17131F" }} state="thinking" size={64} seed="splash" />
      </span>
      {label ? <span className="text-[13px] text-muted">{label}</span> : null}
    </div>
  );
}

function ConnectionPill() {
  const socket = useApp((s) => s.socket);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (socket === "open") {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), 2500);
    return () => clearTimeout(t);
  }, [socket]);
  return (
    <AnimatePresence>
      {show ? (
        <motion.button
          initial={{ opacity: 0, y: -6, x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%" }}
          exit={{ opacity: 0, y: -6, x: "-50%" }}
          onClick={() => getSocket()?.reconnect()}
          className="fixed top-[calc(var(--titlebar-h)+10px)] left-1/2 z-[55] inline-flex h-8 items-center gap-2 rounded-full border border-border bg-bg px-3.5 text-[12.5px] shadow-pop"
        >
          <WifiOff className="size-3.5 text-muted" /> Verbindung wird wiederhergestellt …
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}

function activeConversationFromPath(pathname: string) {
  const m = /^\/c\/([^/]+)/.exec(pathname);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

export function AppShell({ children }: { children: ReactNode }) {
  useRealtime();
  const status = useApp((s) => s.status);
  const pathname = usePathname();
  const convId = activeConversationFromPath(pathname);
  const isHome = pathname === "/";
  const setActive = useApp((s) => s.setActiveConversation);

  useEffect(() => {
    setActive(convId);
    getSocket()?.send({ type: "conversation.focus", conversationId: convId });
  }, [convId, setActive]);

  if (status === "loading") return <Splash />;
  if (status === "error") {
    return (
      <div className="fixed inset-x-0 bottom-0 top-[var(--titlebar-h)] flex flex-col items-center justify-center gap-3 text-center">
        <AvatarSvg appearance={{ color: "#8F8F8F" }} state="error" size={56} />
        <div className="text-[15px] font-medium">Server nicht erreichbar</div>
        <p className="max-w-xs text-[13px] text-muted">BibuBots antwortet gerade nicht. Prüfe die Verbindung und versuche es erneut.</p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          <RotateCw className="size-4" /> Erneut versuchen
        </Button>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-0 bottom-0 top-[var(--titlebar-h)] flex overflow-hidden bg-bg">
      <Sidebar activeId={convId} className={cn("w-full shrink-0 border-border md:w-[320px] md:border-r lg:w-[340px]", !isHome && "hidden md:flex")} />
      <main className={cn("flex min-w-0 flex-1", isHome && "hidden md:flex")}>{children}</main>
      {convId ? <RightPanel conversationId={convId} /> : null}
      <CreateBotDialog />
      <CreateGroupDialog />
      <SettingsDialog />
      <ExtensionsDialog />
      <BotSettingsDialog />
      <GroupSettingsDialog />
      <TaskDrawer />
      <WorklogDrawer />
      <ConnectionPill />
    </div>
  );
}
