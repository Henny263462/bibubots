"use client";

import type { Bot, BotStatus } from "@bibubots/shared";
import type { ReactNode } from "react";
import { StatusDot, useBotAvatarState } from "@/components/bots/bot-avatar";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { BOT_STATUS_LABEL } from "@/lib/labels";
import { useModelSummary } from "../panel-header";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center gap-3 px-3 py-2">
      <span className="w-20 shrink-0 text-[12.5px] text-muted">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">{children}</span>
    </div>
  );
}

/** Read-only summary (status, model); `compact` leaves out the description. */
export function ProfileOverview({ bot, compact }: { bot: Bot; compact?: boolean }) {
  const state = useBotAvatarState(bot.id);
  const model = useModelSummary(bot);
  const statusLabel = state === "done" ? "Fertig" : (BOT_STATUS_LABEL[state as BotStatus] ?? BOT_STATUS_LABEL.idle);

  return (
    <div className="space-y-3">
      {compact ? null : bot.description ? (
        <p className="selectable text-[13.5px] leading-relaxed text-fg/85">{bot.description}</p>
      ) : (
        <p className="text-[13px] text-muted">Noch keine Beschreibung.</p>
      )}
      <div className="divide-y divide-border rounded-2xl bg-surface">
        <Fact label="Status">
          <StatusDot state={state} size={8} className="relative ring-0" />
          <span className="truncate">{statusLabel}</span>
          {bot.archivedAt ? <span className="shrink-0 text-muted">· Archiviert</span> : null}
        </Fact>
        <Fact label="Modell">
          <HarnessLogo harnessId={bot.harness} size={15} />
          <span className="truncate" title={model.full}>
            {model.harnessLabel} · {model.modelLabel}
            {model.effort ? <span className="text-muted"> · {model.effort}</span> : null}
          </span>
        </Fact>
      </div>
    </div>
  );
}
