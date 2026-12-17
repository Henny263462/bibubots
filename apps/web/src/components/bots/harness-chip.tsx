"use client";

import type { Bot, Effort, ModelInfo, RouteBody } from "@bibubots/shared";
import * as P from "@radix-ui/react-popover";
import { useQueries } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { api } from "@/lib/api";
import { EFFORT_LABEL } from "@/lib/labels";
import { qk, useUpdateBot } from "@/lib/queries";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { EffortColumn, HarnessRail, ModelList, type PickerRow } from "./model-picker-parts";

export function modelLabel(models: ModelInfo[] | undefined, id: string) {
  return models?.find((m) => m.id === id)?.label ?? id;
}

const coarsePointer = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/**
 * Composer chip "Sonnet · Hoch" with the model picker (layout after T3 Code):
 * harness rail on the left, searchable model list, effort column on the right.
 */
export function HarnessChip({ bot, className }: { bot: Bot; className?: string }) {
  const harnesses = useApp((s) => s.instance?.harnesses);
  const harnessAuth = useApp((s) => s.harnessAuth);
  const update = useUpdateBot();
  const enabled = useMemo(() => (harnesses ?? []).filter((h) => h.enabled), [harnesses]);
  const [open, setOpen] = useState(false);
  const [browse, setBrowse] = useState(bot.harness);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);

  // Models of every harness (few harnesses), so search covers all of them.
  const results = useQueries({
    queries: enabled.map((h) => ({
      queryKey: qk.models(h.id),
      queryFn: () => api.call("GET /api/harness/:id/models", { params: { id: h.id } }),
      staleTime: 5 * 60_000,
      enabled: open || h.id === bot.harness,
    })),
  });
  const modelsOf = (id: string) => results[enabled.findIndex((h) => h.id === id)]?.data;
  const current = modelsOf(bot.harness)?.find((m) => m.id === bot.model);
  const offline = (id: string) => {
    const a = harnessAuth[id];
    return Boolean(a && a.status !== "ready");
  };

  const q = query.trim().toLowerCase();
  const rows: PickerRow[] = q
    ? enabled.flatMap((h) =>
        (modelsOf(h.id) ?? [])
          .filter((m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || h.label.toLowerCase().includes(q))
          .map((model) => ({ harness: h.id, model })),
      )
    : (modelsOf(browse) ?? []).map((model) => ({ harness: browse, model }));
  const loading = results.some((r) => r.isLoading);
  const browseDef = enabled.find((h) => h.id === browse);
  const note = !q && offline(browse) ? `${browseDef?.label ?? browse} ist nicht verbunden. Anmelden unter Einstellungen → Harnesses.` : null;

  const patch = (p: RouteBody<"PATCH /api/bots/:id">) =>
    update.mutate({ id: bot.id, patch: p }, { onError: (err) => toast.error(errorMessage(err)) });

  const pickModel = (r: PickerRow) => {
    const keep = bot.effort && r.model.efforts.includes(bot.effort) ? bot.effort : null;
    if (r.harness === bot.harness && r.model.id === bot.model) return;
    patch(r.harness === bot.harness ? { model: r.model.id, effort: keep } : { harness: r.harness, model: r.model.id, effort: keep });
  };

  const onOpenChange = (next: boolean) => {
    if (next) {
      setBrowse(bot.harness);
      setQuery("");
      const idx = (modelsOf(bot.harness) ?? []).findIndex((m) => m.id === bot.model);
      setHighlight(Math.max(0, idx));
    }
    setOpen(next);
  };

  const label = current?.label ?? bot.model;
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Trigger asChild>
        <button
          type="button"
          aria-label={`Modell: ${label}${bot.effort ? `, Effort ${EFFORT_LABEL[bot.effort]}` : ""}`}
          className={cn(
            "inline-flex h-8 max-w-[240px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-fg data-[state=open]:bg-hover data-[state=open]:text-fg",
            className,
          )}
        >
          <HarnessLogo harnessId={bot.harness} size={14} />
          <span className="truncate">
            {label}
            {bot.effort ? <span className="text-muted"> · {EFFORT_LABEL[bot.effort]}</span> : null}
          </span>
          <ChevronDown className="size-3 shrink-0 opacity-70" />
        </button>
      </P.Trigger>
      <P.Portal>
        <P.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label="Modell wählen"
          onOpenAutoFocus={(e) => {
            if (coarsePointer()) e.preventDefault();
          }}
          className="anim-pop z-[75] w-[min(480px,calc(100vw-16px))] overflow-hidden rounded-2xl border border-border bg-bg shadow-pop"
        >
          <div className="flex h-[346px] max-h-[calc(var(--radix-popover-content-available-height)-8px)] max-sm:h-auto max-sm:flex-col">
            <div className="flex min-h-0 min-w-0 flex-1 max-sm:h-[280px] max-sm:flex-none">
              {enabled.length > 1 ? (
                <HarnessRail
                  harnesses={enabled}
                  active={q ? "" : browse}
                  current={bot.harness}
                  offline={offline}
                  onPick={(id) => {
                    setBrowse(id);
                    setQuery("");
                    setHighlight(0);
                  }}
                />
              ) : null}
              <div className={cn("flex min-h-0 min-w-0 flex-1", enabled.length > 1 && "border-l border-border")}>
                <ModelList
                  query={query}
                  onQuery={(v) => {
                    setQuery(v);
                    setHighlight(0);
                  }}
                  rows={rows}
                  highlight={Math.min(highlight, Math.max(0, rows.length - 1))}
                  onHighlight={setHighlight}
                  isSelected={(r) => r.harness === bot.harness && r.model.id === bot.model}
                  onPick={pickModel}
                  showHarness={Boolean(q) && enabled.length > 1}
                  loading={loading}
                  note={note}
                  autoFocus={!coarsePointer()}
                />
              </div>
            </div>
            <EffortColumn
              modelLabel={label}
              efforts={current?.efforts ?? []}
              value={bot.effort ?? null}
              onPick={(e: Effort | null) => {
                patch({ effort: e });
                setOpen(false);
              }}
            />
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
