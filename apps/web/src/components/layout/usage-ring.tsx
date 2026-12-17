"use client";

import * as P from "@radix-ui/react-popover";
import { useQuery } from "@tanstack/react-query";
import { HarnessLogo } from "@/components/bots/harness-logo";
import { Tooltip } from "@/components/ui/tooltip";
import { Ring } from "@/components/settings/ring";
import { LimitBar } from "@/components/settings/limit-views";
import { isLow, limitLabel, remainingPercent, tightest, type Limit } from "@/components/settings/limits";
import { usageQuery } from "@/components/settings/usage";
import { useApp } from "@/store/app";

/** Small ring in the sidebar header: what is left of the tightest subscription limit; click shows all limits. */
export function UsageRing() {
  const q = useQuery({ ...usageQuery("7d"), refetchInterval: 120_000 });
  const harnesses = useApp((s) => s.instance?.harnesses);
  const openSettings = useApp((s) => s.openSettings);
  // "Now" = when the data arrived (refetched every 2 minutes); keeps render pure.
  const now = q.dataUpdatedAt;
  const limits = q.data?.limits ?? [];
  const top = tightest(limits, now);
  const left = top ? remainingPercent(top, now) : 0;
  const labelOf = (id: string) => harnesses?.find((h) => h.id === id)?.label ?? id;
  const byHarness = new Map<string, Limit[]>();
  for (const l of limits) byHarness.set(l.harness, [...(byHarness.get(l.harness) ?? []), l]);
  const tip = top ? `${labelOf(top.harness)} · ${limitLabel(top.label)}: ${left} % übrig` : "Nutzung";

  return (
    <P.Root>
      <Tooltip content={tip} side="bottom">
        <P.Trigger
          aria-label={`Nutzung${top ? `, ${left} Prozent übrig` : ""}`}
          className="inline-flex size-9 items-center justify-center rounded-full transition-colors duration-[120ms] hover:bg-hover data-[state=open]:bg-hover"
        >
          <Ring pct={left} size={26} stroke={2.5} empty={!top} low={isLow(left)}>
            <span className="text-[9px]">{top ? left : "–"}</span>
          </Ring>
        </P.Trigger>
      </Tooltip>
      <P.Portal>
        {/* Centred under the ring: fits without being pushed sideways, so it grows straight out of the ring.
            No autofocus: the link below would otherwise show its focus ring right away. */}
        <P.Content
          side="bottom"
          align="center"
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="anim-pop z-[75] w-[min(300px,calc(100vw-16px))] rounded-2xl border border-border bg-bg p-4 shadow-pop"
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
            <button
              onClick={() => openSettings("usage")}
              className="mt-4 block text-[12.5px] font-medium text-muted transition-colors duration-[120ms] hover:text-fg"
            >
              Alle Details →
            </button>
          </P.Close>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
