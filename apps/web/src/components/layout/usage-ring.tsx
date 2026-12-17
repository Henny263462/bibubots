"use client";

import * as P from "@radix-ui/react-popover";
import type { UsageReport } from "@bibubots/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { Tooltip } from "@/components/ui/tooltip";
import { LimitBar, limitLabel, resetText, usageQuery } from "@/components/settings/usage";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app";

type Limit = UsageReport["limits"][number];

const SIZE = 26;
const STROKE = 2.5;
const R = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

/** The fullest subscription limit that has not been reset yet. */
function fullest(limits: Limit[], now: number): Limit | null {
  let best: Limit | null = null;
  for (const l of limits) {
    if (resetText(l, now).expired) continue;
    if (!best || l.usedPercent > best.usedPercent) best = l;
  }
  return best;
}

/** Small ring in the sidebar header: the fullest subscription limit; click shows all limits. */
export function UsageRing() {
  const q = useQuery({ ...usageQuery("7d"), refetchInterval: 120_000 });
  const harnesses = useApp((s) => s.instance?.harnesses);
  // "Now" = when the data arrived (refetched every 2 minutes); keeps render pure.
  const now = q.dataUpdatedAt;
  const limits = q.data?.limits ?? [];
  const top = fullest(limits, now);
  const pct = top ? Math.min(100, Math.max(0, Math.round(top.usedPercent))) : 0;
  const hot = pct >= 90;
  const labelOf = (id: string) => harnesses?.find((h) => h.id === id)?.label ?? id;
  const byHarness = new Map<string, Limit[]>();
  for (const l of limits) byHarness.set(l.harness, [...(byHarness.get(l.harness) ?? []), l]);
  const tip = top ? `${labelOf(top.harness)}: ${limitLabel(top.label)} ${pct} %` : "Nutzung";

  return (
    <P.Root>
      <Tooltip content={tip} side="bottom">
        <P.Trigger
          aria-label={`Nutzung${top ? `, ${pct} Prozent` : ""}`}
          className="inline-flex size-9 items-center justify-center rounded-full transition-colors duration-[120ms] hover:bg-hover data-[state=open]:bg-hover"
        >
          <span className="relative inline-flex" style={{ width: SIZE, height: SIZE }}>
            <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
              <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-surface-2" />
              <circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - pct / 100)}
                className={cn("transition-[stroke-dashoffset] duration-200 ease-out", hot ? "stroke-danger" : "stroke-fg", !top && "opacity-0")}
              />
            </svg>
            <span className={cn("absolute inset-0 flex items-center justify-center text-[9px] font-semibold tabular-nums", hot ? "text-danger" : "text-fg", !top && "text-muted")}>
              {top ? pct : "–"}
            </span>
          </span>
        </P.Trigger>
      </Tooltip>
      <P.Portal>
        <P.Content
          side="bottom"
          align="end"
          sideOffset={6}
          className="anim-pop z-[75] w-[300px] rounded-2xl border border-border bg-bg p-4 shadow-pop"
        >
          <div className="mb-3 text-[13.5px] font-semibold">Nutzung</div>
          {q.isError ? (
            <p className="text-[12.5px] text-muted">Nutzung konnte nicht geladen werden.</p>
          ) : byHarness.size ? (
            <div className="space-y-4">
              {[...byHarness.entries()].map(([harness, list]) => (
                <div key={harness}>
                  <div className="mb-2 flex items-center gap-2 text-[13px] font-medium">
                    <HarnessLogo harnessId={harness} size={15} /> {labelOf(harness)}
                  </div>
                  <div className="space-y-2.5">
                    {list.map((l) => (
                      <LimitBar key={l.label} limit={l} now={now} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">
              {q.isLoading ? "Wird geladen …" : "Abo-Limits erscheinen hier, sobald ein Bot mit Claude oder Codex gearbeitet hat."}
            </p>
          )}
          <P.Close asChild>
            <Link href="/settings#nutzung" className="mt-4 block text-[12.5px] font-medium text-muted transition-colors duration-[120ms] hover:text-fg">
              Alle Details →
            </Link>
          </P.Close>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
