"use client";

import type { Bot, Effort, ModelInfo, RouteBody } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import {
  Dropdown,
  DropdownContent,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/menu";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { api } from "@/lib/api";
import { EFFORT_LABEL } from "@/lib/labels";
import { qk, useModels, useUpdateBot } from "@/lib/queries";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

export function modelLabel(models: ModelInfo[] | undefined, id: string) {
  return models?.find((m) => m.id === id)?.label ?? id;
}

/** "Claude Code · Sonnet · Hoch" chip with a menu to switch harness, model and effort. */
export function HarnessChip({ bot, className }: { bot: Bot; className?: string }) {
  const harnesses = useApp((s) => s.instance?.harnesses);
  const harnessAuth = useApp((s) => s.harnessAuth);
  const models = useModels(bot.harness);
  const update = useUpdateBot();
  const qc = useQueryClient();
  const enabled = (harnesses ?? []).filter((h) => h.enabled);
  const current = models.data?.find((m) => m.id === bot.model);
  const efforts = current?.efforts ?? [];
  const hLabel = harnesses?.find((h) => h.id === bot.harness)?.label ?? bot.harness;

  const patch = (p: RouteBody<"PATCH /api/bots/:id">) =>
    update.mutate({ id: bot.id, patch: p }, { onError: (err) => toast.error(errorMessage(err)) });

  const switchHarness = async (harness: string) => {
    if (harness === bot.harness) return;
    try {
      const list = await qc.fetchQuery({
        queryKey: qk.models(harness),
        queryFn: () => api.call("GET /api/harness/:id/models", { params: { id: harness } }),
        staleTime: 5 * 60_000,
      });
      const def = list.find((m) => m.isDefault) ?? list[0];
      patch({ harness, model: def?.id ?? bot.model, effort: bot.effort && def?.efforts.includes(bot.effort) ? bot.effort : null });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          className={cn(
            "inline-flex h-8 max-w-[260px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-fg data-[state=open]:bg-hover data-[state=open]:text-fg",
            className,
          )}
        >
          <HarnessLogo harnessId={bot.harness} size={14} />
          <span className="truncate">
            {hLabel} · {modelLabel(models.data, bot.model)}
            {bot.effort ? ` · ${EFFORT_LABEL[bot.effort]}` : ""}
          </span>
          <ChevronDown className="size-3 shrink-0 opacity-70" />
        </button>
      </DropdownTrigger>
      <DropdownContent align="start" side="top" className="w-64">
        <DropdownLabel>Harness</DropdownLabel>
        <DropdownRadioGroup value={bot.harness} onValueChange={switchHarness}>
          {enabled.map((h) => {
            const auth = harnessAuth[h.id];
            return (
              <DropdownRadioItem key={h.id} value={h.id}>
                <HarnessLogo harnessId={h.id} size={16} />
                <span className="flex-1 truncate">{h.label}</span>
                {auth && auth.status !== "ready" ? <span className="text-[11px] text-muted">nicht verbunden</span> : null}
              </DropdownRadioItem>
            );
          })}
        </DropdownRadioGroup>
        <DropdownSeparator />
        <DropdownLabel>Modell</DropdownLabel>
        {models.isLoading ? <div className="px-2.5 py-2 text-[12.5px] text-muted">Lädt …</div> : null}
        <DropdownRadioGroup
          value={bot.model}
          onValueChange={(model) => {
            const m = models.data?.find((x) => x.id === model);
            patch({ model, effort: m && bot.effort && !m.efforts.includes(bot.effort) ? undefined : bot.effort });
          }}
        >
          {(models.data ?? []).map((m) => (
            <DropdownRadioItem key={m.id} value={m.id}>
              <span className="truncate">{m.label}</span>
            </DropdownRadioItem>
          ))}
        </DropdownRadioGroup>
        {efforts.length ? (
          <>
            <DropdownSeparator />
            <DropdownLabel>Effort</DropdownLabel>
            <DropdownRadioGroup value={bot.effort ?? "__default"} onValueChange={(v) => patch({ effort: v === "__default" ? null : (v as Effort) })}>
              <DropdownRadioItem value="__default">Standard</DropdownRadioItem>
              {efforts.map((e) => (
                <DropdownRadioItem key={e} value={e}>
                  {EFFORT_LABEL[e]}
                </DropdownRadioItem>
              ))}
            </DropdownRadioGroup>
          </>
        ) : null}
      </DropdownContent>
    </Dropdown>
  );
}
