"use client";

import { Brain, CalendarClock, ChevronLeft, ListTodo, Monitor, Sparkles, UserRound, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect } from "react";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Sheet } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/lib/use-now";
import { PANEL_INLINE_QUERY, useApp, type PanelTab } from "@/store/app";
import { GroupTab } from "./group-tab";
import { MemoryTab } from "./memory-tab";
import { ProfileTab } from "./profile-tab";
import { RoutinesTab } from "./routines-tab";
import { ScreenTab } from "./screen-tab";
import { SkillsTab } from "./skills-tab";
import { TasksTab } from "./tasks-tab";

const PANEL_W = 380;

function BotTabs({ botId }: { botId: string }) {
  const tab = useApp((s) => s.panelTab);
  const setPanel = useApp((s) => s.setPanel);
  const bot = useApp((s) => s.bots[botId]);
  if (!bot) return <div className="p-6 text-[13px] text-muted">Bot nicht gefunden.</div>;
  const value = tab === "group" ? "profile" : tab;
  return (
    <Tabs value={value} onValueChange={(v) => setPanel({ panelTab: v as PanelTab })} className="flex min-h-0 flex-1 flex-col">
      <TabsList className="shrink-0 px-3 pt-2 pb-2">
        <TabsTrigger value="profile">
          <UserRound /> Profil
        </TabsTrigger>
        <TabsTrigger value="screen">
          <Monitor /> Bildschirm
        </TabsTrigger>
        <TabsTrigger value="tasks">
          <ListTodo /> Aufträge
        </TabsTrigger>
        <TabsTrigger value="memory">
          <Brain /> Gedächtnis
        </TabsTrigger>
        <TabsTrigger value="routines">
          <CalendarClock /> Routinen
        </TabsTrigger>
        <TabsTrigger value="skills">
          <Sparkles /> Skills
        </TabsTrigger>
      </TabsList>
      <div className="min-h-0 flex-1">
        <TabsContent value="profile" className="h-full">
          <ProfileTab bot={bot} />
        </TabsContent>
        <TabsContent value="screen" className="h-full">
          <ScreenTab botId={bot.id} />
        </TabsContent>
        <TabsContent value="tasks" className="h-full">
          <TasksTab botId={bot.id} />
        </TabsContent>
        <TabsContent value="memory" className="h-full">
          <MemoryTab botId={bot.id} />
        </TabsContent>
        <TabsContent value="routines" className="h-full">
          <RoutinesTab botId={bot.id} />
        </TabsContent>
        <TabsContent value="skills" className="h-full">
          <SkillsTab botId={bot.id} />
        </TabsContent>
      </div>
    </Tabs>
  );
}

function PanelBody({ conversationId, onClose, showClose }: { conversationId: string; onClose: () => void; showClose: boolean }) {
  const conv = useApp((s) => s.conversations[conversationId]);
  const panelBotId = useApp((s) => s.panelBotId);
  const panelTab = useApp((s) => s.panelTab);
  const setPanel = useApp((s) => s.setPanel);

  const isGroup = conv?.kind === "group";
  const botId = isGroup ? panelBotId : (conv?.botId ?? null);
  const botName = useApp((s) => (botId ? s.bots[botId]?.name : undefined));
  if (!conv) return null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border pr-2 pl-3">
        {isGroup && botId ? (
          <IconButton label="Zurück zur Gruppe" size="sm" onClick={() => setPanel({ panelBotId: null, panelTab: "group" })}>
            <ChevronLeft />
          </IconButton>
        ) : null}
        {botId ? <BotAvatar botId={botId} size={26} /> : null}
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{botId ? botName : "Gruppe"}</span>
        {showClose ? (
          <IconButton label="Schließen" size="sm" onClick={onClose}>
            <X />
          </IconButton>
        ) : null}
      </div>
      {botId ? (
        <BotTabs key={botId} botId={botId} />
      ) : isGroup ? (
        <GroupTab conversation={conv} onOpenBot={(id) => setPanel({ panelBotId: id, panelTab: panelTab === "group" ? "profile" : panelTab })} />
      ) : null}
    </div>
  );
}

export function RightPanel({ conversationId }: { conversationId: string }) {
  const open = useApp((s) => s.panelOpen);
  const sheetOpen = useApp((s) => s.sheetOpen);
  const setPanel = useApp((s) => s.setPanel);
  const kind = useApp((s) => s.conversations[conversationId]?.kind);
  const inline = useMediaQuery(PANEL_INLINE_QUERY, true);

  // Reset member selection when switching conversations.
  useEffect(() => {
    setPanel({ panelBotId: null, sheetOpen: false, ...(kind === "group" ? { panelTab: "group" as const } : useApp.getState().panelTab === "group" ? { panelTab: "profile" as const } : {}) });
  }, [conversationId, kind, setPanel]);

  if (!inline) {
    return (
      <Sheet open={sheetOpen} onOpenChange={(v) => setPanel({ sheetOpen: v })} title="Details" className="w-[min(420px,calc(100vw-16px))] [&>div:first-child]:hidden">
        <PanelBody conversationId={conversationId} onClose={() => setPanel({ sheetOpen: false })} showClose />
      </Sheet>
    );
  }

  return (
    <motion.aside
      initial={false}
      animate={{ width: open ? PANEL_W : 0, opacity: open ? 1 : 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 44, opacity: { duration: 0.14 } }}
      className="h-full shrink-0 overflow-hidden border-l border-border bg-bg"
      style={{ borderLeftWidth: open ? 1 : 0 }}
    >
      <div className="h-full" style={{ width: PANEL_W }}>
        <PanelBody conversationId={conversationId} onClose={() => setPanel({ panelOpen: false })} showClose />
      </div>
    </motion.aside>
  );
}
