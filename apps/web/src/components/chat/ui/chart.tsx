"use client";

import type { UiLeaf } from "@bibubots/shared";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PieChart } from "./pie-chart";
import { fmtNum, SERIES_OPACITY } from "./kit";

type ChartB = Extract<UiLeaf, { type: "chart" }>;

const compact = (n: number) => n.toLocaleString("de-DE", { notation: "compact", maximumFractionDigits: 1 });

/** Round axis max and 4 ticks. Pure. */
export function niceScale(max: number, min = 0): { lo: number; hi: number; ticks: number[] } {
  const lo = Math.min(0, min);
  const span = Math.max(max - lo, 1e-9);
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const hi = Math.ceil(max / step) * step || step;
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { lo: ticks[0] ?? 0, hi, ticks };
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Legend({ names, hidden, onToggle }: { names: string[]; hidden: Set<number>; onToggle?: (i: number) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
      {names.map((n, i) => (
        <button
          key={i}
          type="button"
          disabled={!onToggle}
          onClick={() => onToggle?.(i)}
          className={cn("inline-flex items-center gap-1.5 text-[12px] transition-opacity duration-[140ms]", hidden.has(i) ? "opacity-35" : "opacity-100")}
        >
          <span className="size-2.5 rounded-[3px] bg-fg" style={{ opacity: SERIES_OPACITY[i % SERIES_OPACITY.length] }} />
          {n}
        </button>
      ))}
    </div>
  );
}

const H = 190;
const PAD = { l: 36, r: 8, t: 10, b: 22 };

function XYChart({ b }: { b: ChartB }) {
  const reduce = useReducedMotion();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const [hover, setHover] = useState<number | null>(null);
  const n = b.labels.length;
  const series = b.series.map((s) => ({ ...s, values: b.labels.map((_, i) => s.values[i] ?? 0) }));
  const visible = series.map((s, i) => ({ s, i })).filter(({ i }) => !hidden.has(i));
  const stacked = b.stacked && b.kind !== "line";

  let max = 0;
  let min = 0;
  for (let x = 0; x < n; x++) {
    if (stacked) max = Math.max(max, visible.reduce((a, { s }) => a + Math.max(0, s.values[x]!), 0));
    for (const { s } of visible) {
      max = Math.max(max, s.values[x]!);
      min = Math.min(min, s.values[x]!);
    }
  }
  const { lo, hi, ticks } = niceScale(max, min);

  const iw = Math.max(width - PAD.l - PAD.r, 10);
  const ih = H - PAD.t - PAD.b;
  const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const band = iw / n;
  const xc = (i: number) => PAD.l + band * i + band / 2;
  const xl = (i: number) => (n === 1 ? PAD.l + iw / 2 : PAD.l + (iw * i) / (n - 1));
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 44))));

  const toggle = (i: number) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(i)) next.delete(i);
      else if (next.size < series.length - 1) next.add(i);
      return next;
    });

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left - PAD.l;
    const idx = b.kind === "bar" ? Math.floor(px / band) : Math.round((px / iw) * (n - 1));
    setHover(idx >= 0 && idx < n ? idx : null);
  };

  const hx = hover === null ? 0 : b.kind === "bar" ? xc(hover) : xl(hover);

  return (
    <div ref={ref} className="relative">
      {width > 0 ? (
        <svg width={width} height={H} className="block touch-pan-y overflow-visible" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeDasharray={t === 0 ? undefined : "3 4"} />
              <text x={PAD.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[10.5px] tabular-nums">
                {compact(t)}
              </text>
            </g>
          ))}
          {b.labels.map((l, i) =>
            i % labelEvery === 0 ? (
              <text key={i} x={b.kind === "bar" ? xc(i) : xl(i)} y={H - 6} textAnchor="middle" className="fill-muted text-[10.5px]">
                {l.length > 10 ? `${l.slice(0, 9)}…` : l}
              </text>
            ) : null,
          )}
          {b.kind === "bar" && hover !== null ? <rect x={PAD.l + band * hover} y={PAD.t} width={band} height={ih} className="fill-hover" rx={6} /> : null}
          {b.kind === "bar"
            ? b.labels.map((_, x) => {
                const gw = Math.min(band * 0.72, 28 * (stacked ? 1 : visible.length) + 4);
                const bw = stacked ? gw : gw / visible.length;
                let acc = 0;
                return visible.map(({ s, i }, k) => {
                  const v = s.values[x]!;
                  const base = stacked ? acc : 0;
                  if (stacked) acc += Math.max(0, v);
                  const top = y(base + Math.max(0, v));
                  const bottom = y(base + Math.min(0, v));
                  const bx = xc(x) - gw / 2 + (stacked ? 0 : k * bw);
                  return (
                    <motion.rect
                      key={`${x}-${i}`}
                      x={bx + (stacked ? 0 : 1)}
                      width={Math.max(bw - (stacked ? 0 : 2), 1)}
                      rx={Math.min(4, bw / 3)}
                      className="fill-fg"
                      style={{ opacity: SERIES_OPACITY[i % SERIES_OPACITY.length] }}
                      initial={reduce ? false : { y: y(0), height: 0 }}
                      animate={{ y: top, height: Math.max(bottom - top, 0.5) }}
                      transition={{ type: "spring", stiffness: 260, damping: 30, delay: reduce ? 0 : x * 0.025 }}
                    />
                  );
                });
              })
            : visible.map(({ s, i }) => {
                const pts = s.values.map((v, x) => [xl(x), y(v)] as const);
                const d = pts.map(([px, py], k) => `${k ? "L" : "M"}${px},${py}`).join(" ");
                const op = SERIES_OPACITY[i % SERIES_OPACITY.length];
                return (
                  <g key={i}>
                    {b.kind === "area" ? (
                      <motion.path
                        d={`${d} L${xl(n - 1)},${y(Math.max(lo, 0))} L${xl(0)},${y(Math.max(lo, 0))} Z`}
                        className="fill-fg"
                        initial={reduce ? false : { opacity: 0 }}
                        animate={{ opacity: op * 0.12 }}
                        transition={{ duration: 0.4 }}
                      />
                    ) : null}
                    <motion.path
                      d={d}
                      fill="none"
                      className="stroke-fg"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      style={{ opacity: op }}
                      initial={reduce ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
                    />
                    {hover !== null ? <circle cx={xl(hover)} cy={y(s.values[hover]!)} r={4} className="fill-bg stroke-fg" strokeWidth={2} style={{ opacity: op }} /> : null}
                  </g>
                );
              })}
          {b.kind !== "bar" && hover !== null ? <line x1={hx} x2={hx} y1={PAD.t} y2={PAD.t + ih} className="stroke-muted" strokeDasharray="2 3" /> : null}
        </svg>
      ) : (
        <div style={{ height: H }} />
      )}
      <AnimatePresence>
        {hover !== null ? (
          <motion.div
            key="tip"
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="pointer-events-none absolute top-0 z-10 min-w-[110px] rounded-xl border border-border bg-bg px-2.5 py-1.5 text-[12px] shadow-pop"
            style={{ left: Math.min(Math.max(hx - 60, 0), Math.max(width - 140, 0)) }}
          >
            <div className="mb-0.5 font-medium">{b.labels[hover]}</div>
            {visible.map(({ s, i }) => (
              <div key={i} className="flex items-center gap-1.5 tabular-nums">
                <span className="size-2 rounded-[2px] bg-fg" style={{ opacity: SERIES_OPACITY[i % SERIES_OPACITY.length] }} />
                {series.length > 1 ? <span className="text-muted">{s.name}</span> : null}
                <span className="ml-auto font-medium">{fmtNum(s.values[hover]!, b.unit)}</span>
              </div>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
      {series.length > 1 ? <Legend names={series.map((s) => s.name)} hidden={hidden} onToggle={toggle} /> : null}
    </div>
  );
}

/** Bar, line, area, pie and donut charts in grayscale; animated in, hover/tap shows values. */
export function ChartBlock({ b }: { b: ChartB }) {
  return (
    <div className="min-w-0">
      {b.title ? <div className="mb-2 text-[13.5px] font-medium">{b.title}</div> : null}
      {b.kind === "pie" || b.kind === "donut" ? <PieChart b={b} /> : <XYChart b={b} />}
    </div>
  );
}
