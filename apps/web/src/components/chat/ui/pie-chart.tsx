"use client";

import type { UiLeaf } from "@bibubots/shared";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtNum, SERIES_OPACITY } from "./kit";

type ChartB = Extract<UiLeaf, { type: "chart" }>;

const SIZE = 168;
const R = SIZE / 2 - 6;

function arc(cx: number, cy: number, r: number, inner: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const p = (rad: number, a: number) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)] as const;
  const [x0, y0] = p(r, a0);
  const [x1, y1] = p(r, a1);
  if (inner <= 0) return `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`;
  const [x2, y2] = p(inner, a1);
  const [x3, y3] = p(inner, a0);
  return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${inner},${inner} 0 ${large} 0 ${x3},${y3} Z`;
}

/** Pie / donut of the first series; slices in grayscale steps, hover/tap lifts a slice and shows its share. */
export function PieChart({ b }: { b: ChartB }) {
  const reduce = useReducedMotion();
  const [active, setActive] = useState<number | null>(null);
  const values = b.labels.map((_, i) => Math.max(0, b.series[0]?.values[i] ?? 0));
  const total = values.reduce((a, v) => a + v, 0) || 1;
  const inner = b.kind === "donut" ? R * 0.62 : 0;
  const ends = values.reduce<number[]>((out, v) => [...out, (out[out.length - 1] ?? 0) + v], []);
  const slices = values.map((v, i) => {
    const a0 = (((ends[i] ?? 0) - v) / total) * Math.PI * 2;
    const a1 = ((ends[i] ?? 0) / total) * Math.PI * 2;
    return { i, v, a0, a1, mid: (a0 + a1) / 2 };
  });
  const shown = active ?? null;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <motion.svg
          width={SIZE}
          height={SIZE}
          className="block overflow-visible"
          initial={reduce ? false : { rotate: -40, scale: 0.92, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 24 }}
          onPointerLeave={() => setActive(null)}
        >
          {slices.map((s) =>
            s.v > 0 ? (
              <motion.path
                key={s.i}
                d={arc(SIZE / 2, SIZE / 2, R, inner, s.a0, s.a1 - (s.a1 - s.a0 >= Math.PI * 2 - 1e-6 ? 1e-4 : 0))}
                className="fill-fg stroke-bg"
                strokeWidth={2}
                style={{ opacity: SERIES_OPACITY[s.i % SERIES_OPACITY.length] }}
                animate={{
                  x: active === s.i ? Math.sin(s.mid) * 5 : 0,
                  y: active === s.i ? -Math.cos(s.mid) * 5 : 0,
                }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                onPointerEnter={() => setActive(s.i)}
                onClick={() => setActive((a) => (a === s.i ? null : s.i))}
              />
            ) : null,
          )}
        </motion.svg>
        {b.kind === "donut" ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <div className="text-[17px] leading-tight font-semibold tabular-nums">{fmtNum(shown === null ? total : values[shown]!, b.unit)}</div>
            <div className="max-w-[90px] truncate text-[11.5px] text-muted">{shown === null ? "Gesamt" : b.labels[shown]}</div>
          </div>
        ) : null}
      </div>
      <ul className="flex min-w-[140px] flex-1 flex-col gap-1">
        {slices.map((s) => (
          <li
            key={s.i}
            onPointerEnter={() => setActive(s.i)}
            onPointerLeave={() => setActive(null)}
            className={cn("flex items-center gap-2 rounded-lg px-1.5 py-0.5 text-[12.5px] transition-colors duration-[120ms]", active === s.i && "bg-hover")}
          >
            <span className="size-2.5 shrink-0 rounded-[3px] bg-fg" style={{ opacity: SERIES_OPACITY[s.i % SERIES_OPACITY.length] }} />
            <span className="min-w-0 flex-1 truncate">{b.labels[s.i]}</span>
            <span className="text-muted tabular-nums">{Math.round((s.v / total) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
