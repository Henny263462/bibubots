"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Sheet } from "@/components/ui/dialog";
import { useMediaQuery } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { PANEL_INLINE_QUERY, useApp, type PanelTab } from "@/store/app";
import { BotHeader, GroupHeader } from "./panel-header";
import { LIVE_TABS, PanelNav } from "./panel-nav";
import { ScreenTab } from "./screen-tab";
import { TasksTab } from "./tasks-tab";

const PANEL_W = 380;
const TAB_EASE = [0.22, 1, 0.36, 1] as const;

/** Segmented nav + crossfading live view (slides a few px in the direction of travel). */
function LiveTabs({ botId }: { botId: string }) {
  const id = useId();
  const tab = useApp((s) => s.panelTab);
  const setPanel = useApp((s) => s.setPanel);
  const exists = useApp((s) => !!s.bots[botId]);
  const index = LIVE_TABS.findIndex((t) => t.id === tab);
  // Direction of travel, derived during render (no effect, no ref).
  const [nav, setNav] = useState({ index, dir: 0 });
  if (nav.index !== index) setNav({ index, dir: index > nav.index ? 1 : -1 });
  const dir = nav.index !== index ? (index > nav.index ? 1 : -1) : nav.dir;

  if (!exists) return <div className="p-6 text-[13px] text-muted">Bot nicht gefunden.</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 pb-3">
        <PanelNav value={tab} idPrefix={id} onChange={(t: PanelTab) => setPanel({ panelTab: t })} />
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
            {tab === "screen" ? <ScreenTab botId={botId} /> : <TasksTab botId={botId} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Group chats: which member's screen and tasks the panel shows. */
function MemberPicker({ botIds, value, onChange }: { botIds: string[]; value: string; onChange: (id: string) => void }) {
  const bots = useApp((s) => s.bots);
  return (
    <div role="radiogroup" aria-label="Bot" className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-3">
      {botIds.map((id) => {
        const on = id === value;
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            onClick={() => onChange(id)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border pr-3 pl-1 text-[12.5px] font-medium transition-colors duration-[120ms]",
              on ? "border-transparent bg-surface-2 text-fg" : "border-border text-muted hover:bg-hover hover:text-fg",
            )}
          >
            <BotAvatar botId={id} size={22} animate={false} />
            {bots[id]?.name ?? "Bot"}
          </button>
        );
      })}
    </div>
  );
}

/** Live work of the chat's bot: its screen and its tasks. Settings live in the bot/group dialogs. */
function PanelBody({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const conv = useApp((s) => s.conversations[conversationId]);
  const panelBotId = useApp((s) => s.panelBotId);
  const setPanel = useApp((s) => s.setPanel);
  if (!conv) return null;

  const isGroup = conv.kind === "group";
  const memberIds = conv.members.filter((m) => m.kind === "bot").map((m) => m.id);
  const botId = isGroup ? (panelBotId && memberIds.includes(panelBotId) ? panelBotId : (memberIds[0] ?? null)) : (conv.botId ?? null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {isGroup ? (
        <>
          <GroupHeader conversationId={conv.id} title={conv.title} botIds={memberIds} onClose={onClose} />
          {botId && memberIds.length > 1 ? <MemberPicker botIds={memberIds} value={botId} onChange={(id) => setPanel({ panelBotId: id })} /> : null}
        </>
      ) : botId ? (
        <BotHeader botId={botId} onClose={onClose} />
      ) : null}
      {botId ? <LiveTabs key={botId} botId={botId} /> : null}
    </div>
  );
}

export function RightPanel({ conversationId }: { conversationId: string }) {
  const open = useApp((s) => s.panelOpen);
  const sheetOpen = useApp((s) => s.sheetOpen);
  const setPanel = useApp((s) => s.setPanel);
  const inline = useMediaQuery(PANEL_INLINE_QUERY, true);

  // Reset member selection when switching conversations.
  useEffect(() => {
    setPanel({ panelBotId: null, sheetOpen: false });
  }, [conversationId, setPanel]);

  if (!inline) {
    return (
      <Sheet open={sheetOpen} onOpenChange={(v) => setPanel({ sheetOpen: v })} title="Live" className="w-[min(420px,calc(100vw-16px))] [&>div:first-child]:hidden">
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
