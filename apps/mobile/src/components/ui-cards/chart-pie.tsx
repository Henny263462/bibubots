import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { haptic } from '@/lib/haptics';
import { motion, useColors } from '@/lib/theme';

import { Press, Txt } from '../ui';
import type { LeafOf } from './basic';
import { fmtNum, sliceColor } from './tokens';

type Chart = LeafOf<'chart'>;

function polar(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/** Annular (or full) sector from angle a0 to a1 (radians, 0 = 3 o'clock). */
function sector(cx: number, cy: number, r: number, ir: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  // A full circle is drawn as two halves (an arc cannot start and end at the same point).
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    const mid = a0 + Math.PI;
    return sector(cx, cy, r, ir, a0, mid) + ' ' + sector(cx, cy, r, ir, mid, a1);
  }
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  if (ir <= 0) return `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`;
  const [ix1, iy1] = polar(cx, cy, ir, a1);
  const [ix0, iy0] = polar(cx, cy, ir, a0);
  return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} L${ix1},${iy1} A${ir},${ir} 0 ${large} 0 ${ix0},${iy0} Z`;
}

/** Pie / donut with a legend list; tapping a slice or legend row selects it (slice pops out, donut center shows it). */
export function PieChart({ b, width, sel, onSelect }: { b: Chart; width: number; sel: number | null; onSelect: (i: number | null) => void }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const values = b.labels.map((_, i) => Math.max(0, b.series[0]?.values[i] ?? 0));
  const total = values.reduce((a, v) => a + v, 0) || 1;
  const size = Math.min(width, 180);
  const r = size / 2 - 6;
  const ir = b.kind === 'donut' ? r * 0.6 : 0;
  const cx = size / 2;
  const n = values.length;

  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: 360, easing: motion.ease }));
  }, [p, reduced]);
  const intro = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get() * 1.6), transform: [{ rotate: `${(p.get() - 1) * 40}deg` }, { scale: 0.9 + 0.1 * p.get() }] }));

  const tap = (i: number) => {
    haptic.select();
    onSelect(sel === i ? null : i);
  };

  let a = -Math.PI / 2;
  const slices = values.map((v, i) => {
    const a0 = a;
    const a1 = a + (v / total) * Math.PI * 2;
    a = a1;
    const mid = (a0 + a1) / 2;
    const off = sel === i ? 5 : 0;
    return { i, v, a0, a1, dx: Math.cos(mid) * off, dy: Math.sin(mid) * off };
  });
  const pct = (v: number) => `${Math.round((v / total) * 100)} %`;
  const focus = sel !== null ? sel : null;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <Animated.View style={[{ width: size, height: size }, intro]}>
          <Svg width={size} height={size}>
            {slices.map((s) =>
              s.v > 0 ? (
                <Path
                  key={s.i}
                  d={sector(cx + s.dx, cx + s.dy, r, ir, s.a0, s.a1)}
                  fill={sliceColor(c.text, s.i, n)}
                  stroke={c.bg}
                  strokeWidth={2}
                  opacity={sel !== null && sel !== s.i ? 0.35 : 1}
                  onPress={() => tap(s.i)}
                />
              ) : null,
            )}
          </Svg>
        </Animated.View>
        {b.kind === 'donut' ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
            <Txt weight="700" style={{ fontSize: 18, lineHeight: 22, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
              {fmtNum(focus !== null ? values[focus]! : total, b.unit)}
            </Txt>
            <Txt variant="tiny" muted numberOfLines={1} style={{ maxWidth: ir * 1.6 }}>
              {focus !== null ? b.labels[focus] : 'Gesamt'}
            </Txt>
          </View>
        ) : null}
      </View>
      <View>
        {b.labels.map((l, i) => (
          <Press key={i} onPress={() => tap(i)} style={[styles.row, sel === i && { backgroundColor: c.surface }]} accessibilityRole="button" accessibilityState={{ selected: sel === i }}>
            <View style={[styles.swatch, { backgroundColor: sliceColor(c.text, i, n) }]} />
            <Txt variant="small" weight={sel === i ? '700' : '400'} style={{ flex: 1 }} numberOfLines={1}>
              {l}
            </Txt>
            <Txt variant="small" weight="600" style={{ fontVariant: ['tabular-nums'] }}>
              {fmtNum(values[i]!, b.unit)}
            </Txt>
            <Txt variant="tiny" muted style={{ width: 40, textAlign: 'right', fontVariant: ['tabular-nums'] }}>
              {pct(values[i]!)}
            </Txt>
          </Press>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 8 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
