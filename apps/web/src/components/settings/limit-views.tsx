"use client";

import { HarnessLogo } from "@/components/bots/harness-logo";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isLow, limitLabel, PACE_TEXT, paceOf, remainingPercent, resetsAtText, resetsIn, timeLeftPercent, type Limit } from "./limits";
import { Ring } from "./ring";

/** "setzt sich in 2 Std. zurück" / "inzwischen zurückgesetzt" / "". */
function resetLine(l: Limit, now: number): string {
  const rel = resetsIn(l, now);
  if (rel === null) return "inzwischen zurückgesetzt";
  return rel ? `setzt sich ${rel} zurück` : "";
}

/** "Reset in 2 Std." / "zurückgesetzt" / "". */
function resetShort(l: Limit, now: number): string {
  const rel = resetsIn(l, now);
  if (rel === null) return "zurückgesetzt";
  return rel ? `Reset ${rel}` : "";
}

/**
 * One limit as a bar of what is left. The tick marks how much of the window's time is left: a bar
 * shorter than the tick means the budget runs out before the window does.
 */
export function LimitBar({ limit, now }: { limit: Limit; now: number }) {
  const left = remainingPercent(limit, now);
  const time = timeLeftPercent(limit, now);
  const pace = paceOf(limit, now);
  const low = isLow(left);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="truncate">{limitLabel(limit.label)}</span>
        <span className={cn("shrink-0 font-medium tabular-nums", low && "text-danger")}>{left} % übrig</span>
      </div>
      <Tooltip content={resetsAtText(limit, now) ? `Zurückgesetzt ${resetsAtText(limit, now)}` : null}>
        <div className="relative mt-1.5 h-1.5 rounded-full bg-surface-2">
          <div className={cn("h-full rounded-full transition-[width] duration-200 ease-out", low ? "bg-danger" : "bg-fg")} style={{ width: `${left}%` }} />
          {time !== null ? <span className="absolute -top-[3px] h-3 w-0.5 -translate-x-1/2 rounded-full bg-muted" style={{ left: `${time}%` }} /> : null}
        </div>
      </Tooltip>
      <div className="mt-1 flex justify-between gap-3 text-[11.5px] text-muted">
        <span>{pace ? PACE_TEXT[pace] : ""}</span>
        <span className="truncate">{resetShort(limit, now)}</span>
      </div>
    </div>
  );
}

/** One limit as a ring card of what is left (tab "Nutzung"). */
export function LimitCard({ limit, harnessLabel, now }: { limit: Limit; harnessLabel: string; now: number }) {
  const left = remainingPercent(limit, now);
  const pace = paceOf(limit, now);
  const low = isLow(left);
  const at = resetsAtText(limit, now);
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border px-4 py-3.5">
      <Ring pct={left} size={68} stroke={5} low={low}>
        <span className="flex flex-col items-center leading-none">
          <span className="text-[16px]">
            {left}
            <span className="text-[10px] font-medium"> %</span>
          </span>
          <span className="mt-0.5 text-[9.5px] font-medium text-muted">übrig</span>
        </span>
      </Ring>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[12px] text-muted">
          <HarnessLogo harnessId={limit.harness} size={13} /> <span className="truncate">{harnessLabel}</span>
        </div>
        <div className="mt-0.5 truncate text-[14px] font-medium">{limitLabel(limit.label)}</div>
        <div className="mt-0.5 text-[12px] leading-[1.35] text-muted" title={at ? `Zurückgesetzt ${at}` : undefined}>
          {pace ? <div className={cn("truncate", pace === "ahead" && "text-fg")}>{PACE_TEXT[pace]}</div> : null}
          <div className="truncate">{resetLine(limit, now) || "Kein Reset-Zeitpunkt bekannt"}</div>
        </div>
      </div>
    </div>
  );
}
