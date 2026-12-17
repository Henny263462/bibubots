import { useEffect, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type EntryAnimationsValues, type LayoutAnimation } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '@/lib/haptics';
import { motion, space, useColors, useScheme, type Colors } from '@/lib/theme';

import { Icon } from './icon';
import { Press, Txt } from './ui';

/** Messenger geometry. Rows: 12 pt side padding; bot bubbles start after a 28 pt avatar + 8 pt gap. */
export const PAD = space.md;
export const AVATAR = 28;
export const AVATAR_GAP = 8;
export const INSET = AVATAR + AVATAR_GAP;
const R = 20;
const R_TIGHT = 6;
const SWIPE_MAX = 72;
const SWIPE_FIRE = 48;

/** `#RRGGBB` + alpha → rgba(). */
export function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1]!, 16)},${parseInt(m[2]!, 16)},${parseInt(m[3]!, 16)},${a})`;
}

export type Tone = 'bot' | 'user';

export interface ToneColors {
  bg: string;
  fg: string;
  muted: string;
  /** Overrides for markdown on this surface (inline code, code blocks, rules). */
  md: Partial<Colors>;
  quoteBg: string;
  quoteBar: string;
  highlight: string;
}

/** Own messages are inverted (black bubble in light mode, white in dark); bots sit on a neutral gray. */
export function useTone(tone: Tone): ToneColors {
  const c = useColors();
  const dark = useScheme() === 'dark';
  if (tone === 'user') {
    // Pure white with black text in dark mode, pure black with white text in light mode.
    const fg = dark ? '#000000' : '#FFFFFF';
    return {
      bg: dark ? '#FFFFFF' : '#000000',
      fg,
      muted: alpha(fg, 0.7),
      md: { text: fg, muted: alpha(fg, 0.7), line: alpha(fg, 0.25), surface: alpha(fg, 0.1), surface2: alpha(fg, 0.16) },
      quoteBg: alpha(fg, 0.14),
      quoteBar: alpha(fg, 0.55),
      highlight: alpha(fg, 0.18),
    };
  }
  const fg = c.text;
  return {
    bg: dark ? '#1F1F1F' : '#EFEFEF',
    fg,
    muted: c.muted,
    md: { line: alpha(fg, 0.14), surface: alpha(fg, 0.05), surface2: alpha(fg, 0.08) },
    quoteBg: alpha(fg, 0.06),
    quoteBar: alpha(fg, 0.35),
    highlight: alpha(fg, 0.1),
  };
}

/**
 * Absolute bubble widths. Percentages resolve against shrink-wrapped parents in Yoga (and
 * compound through the swipe/press wrappers), which made bubbles collapse – so we use points.
 */
export function useBubbleMax(): { user: number; bot: number } {
  const { width } = useWindowDimensions();
  const cap = Math.min(width * 0.82, 560);
  return { user: Math.round(cap), bot: Math.round(Math.min(cap, width - 2 * PAD - INSET - 12)) };
}

/** New messages fade in and rise 4 pt. */
export function riseIn(values: EntryAnimationsValues): LayoutAnimation {
  'worklet';
  void values;
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 4 }] },
    animations: {
      opacity: withTiming(1, { duration: motion.base, easing: motion.ease }),
      transform: [{ translateY: withTiming(0, { duration: motion.base, easing: motion.ease }) }],
    },
  };
}

/** Bubble shell: stack-aware corners (tight on the sender's side between bubbles) and the "jumped here" glow. */
export function Bubble({
  tone,
  first,
  last,
  maxWidth,
  fill,
  highlighted,
  children,
}: {
  tone: Tone;
  first: boolean;
  last: boolean;
  maxWidth: number;
  /** Take the full max width (code blocks). */
  fill?: boolean;
  highlighted?: boolean;
  children: ReactNode;
}) {
  const t = useTone(tone);
  const reduced = useReducedMotion();
  const glow = useSharedValue(0);
  useEffect(() => {
    const to = highlighted ? 1 : 0;
    glow.set(reduced ? to : withTiming(to, { duration: highlighted ? motion.base : 600, easing: motion.ease }));
  }, [glow, highlighted, reduced]);
  const overlay = useAnimatedStyle(() => ({ opacity: glow.get() }));
  const corners: ViewStyle =
    tone === 'user'
      ? { borderTopLeftRadius: R, borderBottomLeftRadius: R, borderTopRightRadius: first ? R : R_TIGHT, borderBottomRightRadius: last ? R : R_TIGHT }
      : { borderTopRightRadius: R, borderBottomRightRadius: R, borderTopLeftRadius: first ? R : R_TIGHT, borderBottomLeftRadius: last ? R : R_TIGHT };
  return (
    <View style={[styles.bubble, corners, { backgroundColor: t.bg, maxWidth }, fill && { width: maxWidth }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.highlight }, overlay]} />
      {children}
    </View>
  );
}

/** JS-side haptic for the swipe threshold (called from the UI thread). */
function swipeTick() {
  haptic.light();
}

/** Swipe right to reply (WhatsApp): the bubble follows the finger, a reply icon fades in, haptic at the threshold. */
export function SwipeReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: ReactNode }) {
  const c = useColors();
  const x = useSharedValue(0);
  const armed = useSharedValue(false);
  const pan = usePanGesture({
    enabled,
    activeOffsetX: 14,
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      const t = Math.max(0, Math.min(SWIPE_MAX, e.translationX * 0.6));
      x.set(t);
      if (t >= SWIPE_FIRE && !armed.get()) {
        armed.set(true);
        scheduleOnRN(swipeTick);
      } else if (t < SWIPE_FIRE && armed.get()) armed.set(false);
    },
    onFinalize: () => {
      'worklet';
      if (armed.get()) scheduleOnRN(onReply);
      armed.set(false);
      x.set(withTiming(0, { duration: motion.base, easing: motion.ease }));
    },
  });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const icon = useAnimatedStyle(() => ({ opacity: Math.min(1, x.get() / SWIPE_FIRE), transform: [{ scale: 0.6 + 0.4 * Math.min(1, x.get() / SWIPE_FIRE) }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View>
        <Animated.View pointerEvents="none" style={[styles.swipeIcon, { backgroundColor: c.surface2 }, icon]}>
          <Icon name="reply" size={16} color={c.text} />
        </Animated.View>
        <Animated.View style={row}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** Time under the last bubble of a stack; bot stacks add "· N Schritte" (opens the worklog). */
export function StackMeta({ time, steps, stepsText, onSteps, align, style }: { time: string; steps?: number; stepsText?: string; onSteps?: () => void; align: 'left' | 'right'; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.meta, align === 'right' ? { alignSelf: 'flex-end', paddingRight: 4 } : { alignSelf: 'flex-start', paddingLeft: INSET + 4 }, style]}>
      <Txt muted style={styles.metaText}>
        {time}
      </Txt>
      {steps && onSteps ? (
        <Press onPress={onSteps} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Arbeitsverlauf, ${stepsText}`}>
          <Txt muted style={styles.metaText}>
            {time ? ' · ' : ''}
            {stepsText}
          </Txt>
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { paddingHorizontal: 14, paddingVertical: 8, gap: 6, overflow: 'hidden' },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  metaText: { fontSize: 11, lineHeight: 14 },
  swipeIcon: { position: 'absolute', left: 0, top: '50%', marginTop: -14, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
