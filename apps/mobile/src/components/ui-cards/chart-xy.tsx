import { useEffect, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { haptic } from '@/lib/haptics';
import { motion, useColors } from '@/lib/theme';

import { alpha } from '../bubble';
import type { LeafOf } from './basic';
import { fmtNum, seriesColor } from './tokens';

type Chart = LeafOf<'chart'>;

export const PLOT_H = 150;
const X_LABEL_H = 18;
const INTRO_MS = 320;

function niceStep(raw: number): number {
  if (raw <= 0 || !Number.isFinite(raw)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

/** Value domain with 3–4 round ticks, always including 0. */
function scale(b: Chart) {
  const n = b.labels.length;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    if (b.stacked) {
      let pos = 0;
      let neg = 0;
      for (const s of b.series) {
        const v = s.values[i] ?? 0;
        if (v >= 0) pos += v;
        else neg += v;
      }
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    } else {
      for (const s of b.series) {
        const v = s.values[i];
        if (v === undefined) continue;
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
      }
    }
  }
  if (hi === lo) hi = lo + 1;
  const step = niceStep((hi - lo) / 3);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return { lo, hi, ticks };
}

/** Bar with 4 pt rounded data end, anchored square at the baseline (works for negative bars too). */
function barPath(x: number, y0: number, y1: number, w: number): string {
  const up = y1 < y0;
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (h < 0.5) return '';
  if (up) return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

/** Bar, line and area charts: recessive grid, thin marks, a tap column per label that selects its values. */
export function XyChart({ b, width, sel, onSelect }: { b: Chart; width: number; sel: number | null; onSelect: (i: number | null) => void }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const { lo, hi, ticks } = scale(b);
  const tickText = ticks.map((t) => fmtNum(t));
  const left = Math.max(...tickText.map((t) => t.length)) * 6 + 8;
  const plotW = Math.max(40, width - left - 4);
  const n = b.labels.length;
  const slot = plotW / n;
  const y = (v: number) => PLOT_H - ((v - lo) / (hi - lo)) * PLOT_H;
  const base = y(0);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 44))));
  const xAt = (i: number) => left + slot * i + slot / 2;

  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: INTRO_MS, easing: motion.ease }));
  }, [p, reduced]);
  // Bars grow from the baseline; lines/areas are revealed left to right.
  const mid = (PLOT_H + 1) / 2;
  const grow = useAnimatedStyle(() => {
    const s = Math.max(0.001, p.get());
    // Scale about the view center, then shift so the baseline stays put.
    return { transform: [{ translateY: (base - mid) * (1 - s) }, { scaleY: s }] };
  });
  const reveal = useAnimatedStyle(() => ({ width: left + plotW * p.get() + 4 }));

  const marks: ReactNode[] = [];
  if (b.kind === 'bar') {
    const k = b.stacked ? 1 : b.series.length;
    const groupW = slot * 0.72;
    const gap = k > 1 ? 2 : 0;
    const barW = Math.max(2, (groupW - gap * (k - 1)) / k);
    for (let i = 0; i < n; i++) {
      const dim = sel !== null && sel !== i;
      let pos = 0;
      let neg = 0;
      b.series.forEach((s, si) => {
        const v = s.values[i];
        if (v === undefined) return;
        let from = 0;
        let to = v;
        if (b.stacked) {
          from = v >= 0 ? pos : neg;
          to = from + v;
          if (v >= 0) pos = to;
          else neg = to;
        }
        const x = b.stacked ? left + slot * i + (slot - groupW) / 2 : left + slot * i + (slot - groupW) / 2 + si * (barW + gap);
        // Stacked segments keep a 2 pt surface gap between them.
        const y0 = b.stacked && from !== 0 ? y(from) + (v >= 0 ? -1 : 1) : y(from);
        const d = barPath(x, y0, y(to), b.stacked ? groupW : barW);
        if (d) marks.push(<Path key={`${i}-${si}`} d={d} fill={seriesColor(c.text, si)} opacity={dim ? 0.3 : 1} />);
      });
    }
  } else {
    const cum = new Array<number>(n).fill(0);
    b.series.forEach((s, si) => {
      const pts: [number, number][] = [];
      const lower: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        if (v === undefined) continue;
        const from = b.stacked ? cum[i]! : 0;
        const to = from + v;
        if (b.stacked) cum[i] = to;
        pts.push([xAt(i), y(to)]);
        lower.push([xAt(i), y(from)]);
      }
      if (!pts.length) return;
      const color = seriesColor(c.text, si);
      const line = pts.map(([px, py], j) => `${j ? 'L' : 'M'}${px},${py}`).join(' ');
      if (b.kind === 'area') {
        const back = [...lower].reverse().map(([px, py]) => `L${px},${py}`).join(' ');
        marks.push(<Path key={`a${si}`} d={`${line} ${back} Z`} fill={alpha(c.text, 0.1)} />);
      }
      marks.push(<Path key={`l${si}`} d={line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />);
      if (sel !== null && s.values[sel] !== undefined) {
        const pt = pts[lower.findIndex(([px]) => px === xAt(sel))];
        if (pt) marks.push(<Rect key={`d${si}`} x={pt[0] - 4.5} y={pt[1] - 4.5} width={9} height={9} rx={4.5} fill={color} stroke={c.bg} strokeWidth={2} />);
      }
    });
  }

  const tap = (i: number) => {
    haptic.select();
    onSelect(sel === i ? null : i);
  };

  return (
    <View style={{ width, height: PLOT_H + X_LABEL_H + 6 }}>
      <Svg width={width} height={PLOT_H + X_LABEL_H + 6} style={{ position: 'absolute' }}>
        {ticks.map((t, i) => (
          <G key={i}>
            <Line x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} stroke={c.line} strokeWidth={t === 0 ? 1.2 : 0.8} />
            <SvgText x={left - 6} y={y(t) + 3.5} fontSize={10} fill={c.muted} textAnchor="end">
              {tickText[i]}
            </SvgText>
          </G>
        ))}
        {b.labels.map((l, i) =>
          i % every === 0 ? (
            <SvgText key={i} x={xAt(i)} y={PLOT_H + 14} fontSize={10} fill={sel === i ? c.text : c.muted} fontWeight={sel === i ? '700' : '400'} textAnchor="middle">
              {l.length > 10 ? `${l.slice(0, 9)}…` : l}
            </SvgText>
          ) : null,
        )}
        {sel !== null && b.kind !== 'bar' ? <Line x1={xAt(sel)} x2={xAt(sel)} y1={0} y2={PLOT_H} stroke={c.muted} strokeWidth={1} strokeDasharray="3 3" /> : null}
      </Svg>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, height: PLOT_H + 1, overflow: 'hidden' }, b.kind === 'bar' ? { width } : reveal, b.kind === 'bar' ? grow : null]} pointerEvents="none">
        <Svg width={width} height={PLOT_H + 1}>
          {marks}
        </Svg>
      </Animated.View>
      {b.labels.map((l, i) => (
        <Pressable
          key={i}
          onPress={() => tap(i)}
          accessibilityRole="button"
          accessibilityLabel={`${l}: ${b.series.map((s) => (s.values[i] === undefined ? null : `${b.series.length > 1 ? `${s.name} ` : ''}${fmtNum(s.values[i]!, b.unit)}`)).filter(Boolean).join(', ')}`}
          style={{ position: 'absolute', top: 0, left: left + slot * i, width: slot, height: PLOT_H + X_LABEL_H }}
        />
      ))}
    </View>
  );
}
