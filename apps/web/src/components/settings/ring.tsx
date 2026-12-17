import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Progress ring (0–100 %) with content in the middle; `low` turns it red. */
export function Ring({
  pct,
  size,
  stroke,
  low = false,
  empty = false,
  children,
}: {
  pct: number;
  size: number;
  stroke: number;
  low?: boolean;
  empty?: boolean;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const hot = !empty && low;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-surface-2" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - Math.min(100, Math.max(0, pct)) / 100)}
          className={cn("transition-[stroke-dashoffset] duration-200 ease-out motion-reduce:transition-none", hot ? "stroke-danger" : "stroke-fg", empty && "opacity-0")}
        />
      </svg>
      <span className={cn("absolute inset-0 flex items-center justify-center font-semibold tabular-nums", hot ? "text-danger" : empty ? "text-muted" : "text-fg")}>
        {children}
      </span>
    </span>
  );
}
