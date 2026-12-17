"use client";

import type { UsageReport } from "@bibubots/shared";
import { motion, useReducedMotion } from "motion/react";
import { formatTokens, formatUsd } from "./format";

const H = 120;

const dayLabel = (date: string, long: boolean) => {
  const d = new Date(`${date}T12:00:00`);
  return long ? d.toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) : d.toLocaleDateString("de-DE", { weekday: "short" });
};

/** Tokens per day as stacked bars (input light, output dark). Plain SVG, black/white. */
export function UsageChart({ days }: { days: UsageReport["days"] }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...days.map((d) => d.inputTokens + d.outputTokens));
  const n = days.length;
  const slot = 100 / n;
  const bar = slot * (n > 10 ? 0.7 : 0.55);
  const long = n > 10;
  return (
    <div>
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="h-[120px] w-full" role="img" aria-label="Tokens pro Tag">
        <line x1="0" x2="100" y1={H} y2={H} stroke="var(--border)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
        {days.map((d, i) => {
          const total = d.inputTokens + d.outputTokens;
          const h = (total / max) * (H - 6);
          const hOut = (d.outputTokens / max) * (H - 6);
          const x = i * slot + (slot - bar) / 2;
          return (
            <g key={d.date}>
              <title>{`${dayLabel(d.date, true)}: ${formatTokens(d.inputTokens)} Eingabe, ${formatTokens(d.outputTokens)} Ausgabe · ${formatUsd(d.costUsd)}`}</title>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              {total > 0 ? (
                <motion.g
                  style={{ transformBox: "fill-box", transformOrigin: "bottom" }}
                  initial={reduce ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.18, ease: "easeOut", delay: reduce ? 0 : i * 0.01 }}
                >
                  <rect x={x} y={H - h} width={bar} height={h - hOut} fill="color-mix(in srgb, var(--fg) 28%, transparent)" />
                  <rect x={x} y={H - hOut} width={bar} height={hOut} fill="var(--fg)" />
                </motion.g>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex text-[10.5px] text-muted">
        {days.map((d, i) => (
          <span key={d.date} className="flex-1 truncate text-center tabular-nums">
            {!long || i % 5 === n % 5 || i === n - 1 ? dayLabel(d.date, long) : ""}
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-4 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ backgroundColor: "color-mix(in srgb, var(--fg) 28%, transparent)" }} /> Eingabe
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-fg" /> Ausgabe
        </span>
      </div>
    </div>
  );
}
