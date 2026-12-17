import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import { motion, useColors } from '@/lib/theme';

import { Icon } from './icon';

/** Small animated building blocks shared by message parts. */

export function useNow(intervalMs: number, enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, enabled]);
  return now;
}

export function Chevron({ open, color }: { open: boolean; color: string }) {
  const rot = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    rot.set(withTiming(open ? 1 : 0, { duration: motion.base }));
  }, [open, rot]);
  const a = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.get() * 180}deg` }] }));
  return (
    <Animated.View style={a}>
      <Icon name="chevron-down" size={16} color={color} />
    </Animated.View>
  );
}

/** Pops in once: scale 0.8 → 1 (spec: reactions "ploppen"). */
export function Pop({ children }: { children: ReactNode }) {
  const s = useSharedValue(0.8);
  useEffect(() => {
    s.set(withTiming(1, { duration: motion.base, easing: motion.ease }));
  }, [s]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }], opacity: Math.min(1, (s.get() - 0.8) * 5 + 0.2) }));
  return <Animated.View style={a}>{children}</Animated.View>;
}

/** Three softly pulsing dots (status indicator). */
function Dot({ t, i, color }: { t: SharedValue<number>; i: number; color: string }) {
  const a = useAnimatedStyle(() => ({ opacity: 0.25 + 0.75 * Math.abs(Math.sin((t.get() + i * 0.33) * Math.PI)) }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, a]} />;
}

export function TypingDots({ color }: { color?: string }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    // Reduce motion: three static dots at mixed opacity instead of the pulse.
    t.set(reduced ? 0.25 : withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [t, reduced]);
  return (
    <View style={{ flexDirection: 'row', gap: 4, paddingVertical: 8 }}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} t={t} i={i} color={color ?? c.muted} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 7, height: 7, borderRadius: 4 },
});
