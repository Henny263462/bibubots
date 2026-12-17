import type { Bot, Message } from '@bibubots/shared';
import { memo, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeInDown, FadeOut, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import type { Activity } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Glass } from './glass';
import { Press } from './ui';
import { liveStatus, openWorklog } from './worklog';

export interface WorkingBot {
  bot: Bot;
  activity?: Activity;
  /** Its running message (only steps), if any. */
  message?: Message;
}

/** "Chef", "Chef und Mia", "Chef, Mia und Max", "Chef, Mia und 2 weitere". */
export function nameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} und ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} und ${names[2]}`;
  return `${names[0]}, ${names[1]} und ${names.length - 2} weitere`;
}

/** "Sucht im Web…" → "Sucht im Web …" (German spacing before the ellipsis). */
const ellipsis = (s: string) => s.replace(/\s*(…|\.\.\.)$/, '').trim() + ' …';

export function workLabel(list: WorkingBot[]): string {
  if (list.length !== 1) return `${nameList(list.map((w) => w.bot.name))} arbeiten …`;
  const w = list[0]!;
  const step = w.message ? liveStatus(w.message) : null;
  if (step && step !== 'Denkt nach…' && step !== 'Arbeitet…') return `${w.bot.name} · ${ellipsis(step)}`;
  if (w.activity === 'working' || step === 'Arbeitet…') return `${w.bot.name} arbeitet …`;
  return `${w.bot.name} denkt nach …`;
}

/** Shimmer: a soft highlight sweeps across the text every 1.4 s (no gradient/mask module in Expo Go – per-chunk opacity). */
const SWEEP_MS = 1400;
const CHUNK = 2;
const SPREAD = 3;

function Chunk({ text, i, n, t, color }: { text: string; i: number; n: number; t: SharedValue<number>; color: string }) {
  const a = useAnimatedStyle(() => {
    const center = t.get() * (n + 2 * SPREAD) - SPREAD;
    const glow = Math.max(0, 1 - Math.abs(center - i) / SPREAD);
    return { opacity: 0.45 + 0.55 * glow };
  });
  return <Animated.Text style={[styles.text, { color }, a]}>{text}</Animated.Text>;
}

export const Shimmer = memo(function Shimmer({ text }: { text: string }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.sin) }), -1, false));
    return () => cancelAnimation(t);
  }, [t, reduced]);
  if (reduced)
    return (
      <Animated.Text style={[styles.text, { color: c.muted }]} numberOfLines={1}>
        {text}
      </Animated.Text>
    );
  const chars = Array.from(text);
  const chunks: string[] = [];
  for (let i = 0; i < chars.length; i += CHUNK) chunks.push(chars.slice(i, i + CHUNK).join(''));
  return (
    <View style={styles.chunks} accessible accessibilityLabel={text} accessibilityLiveRegion="polite">
      {chunks.map((ch, i) => (
        <Chunk key={`${i}${ch}`} text={ch} i={i} n={chunks.length} t={t} color={c.text} />
      ))}
    </View>
  );
});

/** One line right above the composer while any bot works: mini avatars + shimmering status. Tap → worklog. */
/** `list`, but going empty only lands after `ms` without new entries (no blinking between bubbles). */
function useLingering<T>(list: T[], ms: number): T[] {
  const [last, setLast] = useState(list);
  const [keep, setKeep] = useState(false);
  const active = list.length > 0;
  if (active && last !== list) setLast(list);
  if (active && !keep) setKeep(true);
  useEffect(() => {
    if (active) return;
    const t = setTimeout(() => setKeep(false), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return active ? list : keep ? last : [];
}

export function WorkStatus({ working: live, fallback }: { working: WorkingBot[]; fallback?: Message[] }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const working = useLingering(live, 1200);
  if (!working.length) return null;
  const label = workLabel(working);
  const running = working.map((w) => w.message).filter((m): m is Message => !!m);
  const target = running.length ? running : fallback;
  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : FadeInDown.duration(motion.base)
              .easing(motion.ease)
              .withInitialValues({ transform: [{ translateY: 4 }] })
      }
      exiting={reduced ? undefined : FadeOut.duration(motion.fast).easing(motion.ease)}
      style={styles.wrap}>
      <Glass style={styles.pill} interactive>
        <Press
          onPress={target?.length ? () => openWorklog(target) : undefined}
          disabled={!target?.length}
          style={styles.row}
          accessibilityRole="button"
          accessibilityLabel={`${label}${target?.length ? ' – Arbeitsverlauf öffnen' : ''}`}>
          <View style={styles.avatars}>
            {working.slice(0, 3).map((w, i) => (
              <View
                key={w.bot.id}
                style={[
                  styles.ring,
                  {
                    backgroundColor: i ? c.bg : 'transparent',
                    marginLeft: i ? -8 : 0,
                    zIndex: 3 - i,
                  },
                ]}>
                <BotAvatar appearance={w.bot.appearance} state={w.activity ?? 'working'} size={20} animated={i === 0} />
              </View>
            ))}
          </View>
          <View style={{ flexShrink: 1, overflow: 'hidden' }}>
            <Shimmer text={label} />
          </View>
        </Press>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Floats just above the composer, over the newest messages (the list leaves room for it).
  wrap: {
    position: 'absolute',
    bottom: '100%',
    left: space.md,
    right: space.md,
    alignItems: 'flex-start',
    paddingBottom: 6,
  },
  pill: { borderRadius: 18, overflow: 'hidden', maxWidth: '100%' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingLeft: 6,
    paddingRight: 14,
  },
  avatars: { flexDirection: 'row', alignItems: 'center' },
  ring: { borderRadius: 13, padding: 2 },
  chunks: { flexDirection: 'row', flexWrap: 'nowrap' },
  text: { fontSize: 14, lineHeight: 19 },
});
