"use client";

import type { Bot } from "@bibubots/shared";
import { ChevronLeft, X } from "lucide-react";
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

function HeaderShell({ back, children, onClose }: { back?: ReactNode; children: ReactNode; onClose?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-3">
      {back}
      {children}
      {onClose ? (
        <IconButton label="Schließen" size="sm" onClick={onClose} className="-mr-1 self-start">
          <X />
        </IconButton>
      ) : null}
    </div>
  );
}

export function BotHeader({ botId, onBack, onClose }: { botId: string; onBack?: () => void; onClose?: () => void }) {
  const bot = useApp((s) => s.bots[botId]);
  return (
    <HeaderShell
      onClose={onClose}
      back={
        onBack ? (
          <IconButton label="Zurück zur Gruppe" size="sm" onClick={onBack} className="-ml-1.5">
            <ChevronLeft />
          </IconButton>
        ) : null
      }
    >
      <BotAvatar botId={botId} size={48} statusDot />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] leading-5 font-semibold">{bot?.name ?? "Bot"}</div>
        {bot?.role ? <div className="truncate text-[13px] leading-[18px] text-muted">{bot.role}</div> : null}
        {bot ? (
          <div className="mt-1.5 flex min-w-0">
            <ModelChip bot={bot} />
          </div>
        ) : null}
      </div>
    </HeaderShell>
  );
}

export function GroupHeader({ title, botIds, onClose }: { title: string; botIds: string[]; onClose?: () => void }) {
  return (
    <HeaderShell onClose={onClose}>
      <GroupAvatar botIds={botIds} size={48} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] leading-5 font-semibold">{title}</div>
        <div className="truncate text-[13px] leading-[18px] text-muted">
          Gruppe · {botIds.length} {botIds.length === 1 ? "Bot" : "Bots"}
        </div>
      </div>
    </HeaderShell>
  );
}
