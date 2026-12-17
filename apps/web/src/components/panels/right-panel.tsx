"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { Sheet } from "@/components/ui/dialog";
import { useMediaQuery } from "@/lib/use-now";
import { PANEL_INLINE_QUERY, useApp } from "@/store/app";
import { GroupTab } from "./group-tab";
import { MemoryTab } from "./memory-tab";
import { BOT_TABS, PanelNav, type BotTab } from "./panel-nav";
import { BotHeader, GroupHeader } from "./panel-header";
import { ProfileTab } from "./profile/profile-tab";
import { RoutinesTab } from "./routines-tab";
import { ScreenTab } from "./screen-tab";
import { SkillsTab } from "./skills-tab";
import { TasksTab } from "./tasks-tab";

const PANEL_W = 380;
const TAB_EASE = [0.22, 1, 0.36, 1] as const;

function TabContent({ tab, botId }: { tab: BotTab; botId: string }) {
  const bot = useApp((s) => s.bots[botId]);
  if (!bot) return null;
  switch (tab) {
    case "profile":
      return <ProfileTab bot={bot} />;
    case "screen":
      return <ScreenTab botId={bot.id} />;
    case "tasks":
      return <TasksTab botId={bot.id} />;
    case "memory":
      return <MemoryTab botId={bot.id} />;
    case "routines":
      return <RoutinesTab botId={bot.id} />;
    case "skills":
      return <SkillsTab botId={bot.id} />;
  }
}

/** Icon nav + crossfading tab content (slides a few px in the direction of travel). */
function BotTabs({ botId }: { botId: string }) {
  const id = useId();
  const panelTab = useApp((s) => s.panelTab);
  const setPanel = useApp((s) => s.setPanel);
  const exists = useApp((s) => !!s.bots[botId]);
  const tab: BotTab = panelTab === "group" ? "profile" : panelTab;
  const index = BOT_TABS.findIndex((t) => t.id === tab);
  // Direction of travel, derived during render (no effect, no ref).
  const [nav, setNav] = useState({ index, dir: 0 });
  if (nav.index !== index) setNav({ index, dir: index > nav.index ? 1 : -1 });
  const dir = nav.index !== index ? (index > nav.index ? 1 : -1) : nav.dir;

  if (!exists) return <div className="p-6 text-[13px] text-muted">Bot nicht gefunden.</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 pb-3">
        <PanelNav value={tab} idPrefix={id} onChange={(t) => setPanel({ panelTab: t })} />
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={dir}>
          <motion.div
            key={tab}
            id={`${id}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${tab}`}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 12 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -12 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.16, ease: TAB_EASE }}
            className="absolute inset-0"
          >
            <TabContent tab={tab} botId={botId} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function PanelBody({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const conv = useApp((s) => s.conversations[conversationId]);
  const panelBotId = useApp((s) => s.panelBotId);
  const panelTab = useApp((s) => s.panelTab);
  const setPanel = useApp((s) => s.setPanel);
  if (!conv) return null;

  const isGroup = conv.kind === "group";
  const botId = isGroup ? panelBotId : (conv.botId ?? null);
  const memberIds = conv.members.filter((m) => m.kind === "bot").map((m) => m.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {botId ? (
        <>
          <BotHeader botId={botId} onClose={onClose} onBack={isGroup ? () => setPanel({ panelBotId: null, panelTab: "group" }) : undefined} />
          <BotTabs key={botId} botId={botId} />
        </>
      ) : isGroup ? (
        <>
          <GroupHeader title={conv.title} botIds={memberIds} onClose={onClose} />
          <div className="min-h-0 flex-1 border-t border-border">
            <GroupTab conversation={conv} onOpenBot={(id) => setPanel({ panelBotId: id, panelTab: panelTab === "group" ? "profile" : panelTab })} />
          </div>
        </>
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
        <PanelBody conversationId={conversationId} onClose={() => setPanel({ sheetOpen: false })} />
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
        <PanelBody conversationId={conversationId} onClose={() => setPanel({ panelOpen: false })} />
      </div>
    </motion.aside>
  );
}
