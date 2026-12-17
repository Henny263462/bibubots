"use client";

import type { Bot } from "@bibubots/shared";
import { Settings2, X } from "lucide-react";
import type { ReactNode } from "react";
import { BotAvatar, GroupAvatar } from "@/components/bots/bot-avatar";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { IconButton } from "@/components/ui/icon-button";
import { EFFORT_LABEL } from "@/lib/labels";
import { useModels } from "@/lib/queries";
import { useApp } from "@/store/app";

/** "Claude Code · Sonnet · Hoch" texts for a bot. */
export function useModelSummary(bot: Pick<Bot, "harness" | "model" | "effort">) {
  const harnessLabel = useApp((s) => s.instance?.harnesses.find((h) => h.id === bot.harness)?.label) ?? bot.harness;
  const models = useModels(bot.harness);
  const modelLabel = models.data?.find((m) => m.id === bot.model)?.label ?? bot.model;
  const effort = bot.effort ? EFFORT_LABEL[bot.effort] : null;
  return { harnessLabel, modelLabel, effort, full: [harnessLabel, modelLabel, effort].filter(Boolean).join(" · ") };
}

/** Small pill: provider logo + model name. */
export function ModelChip({ bot }: { bot: Pick<Bot, "harness" | "model" | "effort"> }) {
  const s = useModelSummary(bot);
  return (
    <span title={s.full} className="inline-flex h-[22px] max-w-full items-center gap-1.5 rounded-full bg-surface-2 pr-2 pl-1.5 text-[12px] font-medium text-fg/80">
      <HarnessLogo harnessId={bot.harness} size={13} />
      <span className="truncate">{s.modelLabel || s.harnessLabel}</span>
      {s.effort ? <span className="shrink-0 text-muted">· {s.effort}</span> : null}
    </span>
  );
}

function HeaderShell({ children, onSettings, settingsLabel, onClose }: { children: ReactNode; onSettings?: () => void; settingsLabel: string; onClose?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-3">
      {children}
      <div className="-mr-1 flex shrink-0 items-center gap-0.5 self-start">
        {onSettings ? (
          <IconButton label={settingsLabel} size="sm" onClick={onSettings}>
            <Settings2 />
          </IconButton>
        ) : null}
        {onClose ? (
          <IconButton label="Schließen" size="sm" onClick={onClose}>
            <X />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}

const IDENTITY = "-m-1 flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-left transition-colors duration-[120ms] hover:bg-hover";

/** Bot identity on top of the live panel; it and the gear open the bot settings dialog. */
export function BotHeader({ botId, onClose }: { botId: string; onClose?: () => void }) {
  const bot = useApp((s) => s.bots[botId]);
  const openBotSettings = useApp((s) => s.openBotSettings);
  return (
    <HeaderShell onClose={onClose} onSettings={() => openBotSettings(botId)} settingsLabel="Bot-Einstellungen">
      <button onClick={() => openBotSettings(botId)} className={IDENTITY}>
        <BotAvatar botId={botId} size={48} statusDot />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-5 font-semibold">{bot?.name ?? "Bot"}</span>
          {bot?.role ? <span className="block truncate text-[13px] leading-[18px] text-muted">{bot.role}</span> : null}
          {bot ? (
            <span className="mt-1.5 flex min-w-0">
              <ModelChip bot={bot} />
            </span>
          ) : null}
        </span>
      </button>
    </HeaderShell>
  );
}

/** Group identity on top of the live panel; it and the gear open the group settings dialog. */
export function GroupHeader({ conversationId, title, botIds, onClose }: { conversationId: string; title: string; botIds: string[]; onClose?: () => void }) {
  const openGroupSettings = useApp((s) => s.openGroupSettings);
  return (
    <HeaderShell onClose={onClose} onSettings={() => openGroupSettings(conversationId)} settingsLabel="Gruppe verwalten">
      <button onClick={() => openGroupSettings(conversationId)} className={IDENTITY}>
        <GroupAvatar botIds={botIds} size={48} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-5 font-semibold">{title}</span>
          <span className="block truncate text-[13px] leading-[18px] text-muted">
            Gruppe · {botIds.length} {botIds.length === 1 ? "Bot" : "Bots"}
          </span>
        </span>
      </button>
    </HeaderShell>
  );
}
