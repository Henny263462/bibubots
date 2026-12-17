import type { UiIcon, UiTone } from '@bibubots/shared';
import { StyleSheet, View } from 'react-native';

import { useColors, type Colors } from '@/lib/theme';

import { alpha } from '../bubble';
import { Icon, type IconName } from '../icon';

/** Every UiIcon has a matching line icon; unknown names (older clients, typos) fall back to a dot. */
const KNOWN = new Set<string>([
  'mail', 'calendar', 'clock', 'user', 'users', 'phone', 'map-pin', 'building', 'file', 'link', 'check', 'alert', 'info',
  'star', 'flag', 'tag', 'euro', 'chart', 'trending-up', 'trending-down', 'package', 'plane', 'car', 'home', 'sparkles',
]);

export function UiIconView({ name, size = 16, color }: { name: UiIcon | string; size?: number; color?: string }) {
  const c = useColors();
  const col = color ?? c.text;
  if (KNOWN.has(name)) return <Icon name={name as IconName} size={size} color={col} />;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.36, height: size * 0.36, borderRadius: size, backgroundColor: col }} />
    </View>
  );
}

/** Tones stay monochrome; success/warning/danger/info are small accents (dots, text, bars), never big fills. */
export function toneColor(tone: UiTone | undefined, c: Colors): string {
  switch (tone) {
    case 'success':
      return c.success;
    case 'warning':
      return c.warning;
    case 'danger':
      return c.danger;
    case 'muted':
      return c.muted;
    case 'info':
      return c.text;
    default:
      return c.text;
  }
}

/** Series colors: grayscale steps of the foreground (100 %, 60 %, 35 %, …). */
const STEPS = [1, 0.6, 0.35, 0.8, 0.48, 0.22];
export function seriesColor(fg: string, i: number): string {
  return alpha(fg, STEPS[i % STEPS.length]!);
}

/** Slices of a pie: evenly spread shades from full foreground down to ~18 %. */
export function sliceColor(fg: string, i: number, n: number): string {
  if (n <= 1) return fg;
  return alpha(fg, 1 - (i / (n - 1)) * 0.82);
}

/** Compact German number formatting (1.234,5 / 12,3 Tsd. avoided: keep it exact but short). */
export function fmtNum(v: number, unit?: string): string {
  const s = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('de-DE') : Number.isInteger(v) ? String(v) : v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  return unit ? `${s} ${unit}` : s;
}

export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hair: { height: StyleSheet.hairlineWidth * 2 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', gap: 5 },
  tile: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
