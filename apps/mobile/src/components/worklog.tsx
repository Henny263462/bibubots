import type { Message, MessagePart } from '@bibubots/shared';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, cancelAnimation } from 'react-native-reanimated';

import { motion, useColors } from '@/lib/theme';

/** A part that belongs in the "Arbeitsverlauf" (worklog): tools, thinking and – in compact mode – notices. */
export function isStep(p: MessagePart, withNotices = true): boolean {
  return p.type === 'tool' || p.type === 'thinking' || (withNotices && p.type === 'notice');
}

export function stepCount(m: Message | Message[], withNotices = true): number {
  let n = 0;
  for (const msg of Array.isArray(m) ? m : [m]) for (const p of msg.parts) if (isStep(p, withNotices)) n++;
  return n;
}

export function stepsLabel(n: number): string {
  return n === 1 ? '1 Schritt' : `${n} Schritte`;
}

/** Parts a bot bubble shows in compact mode (everything else lives in the worklog). */
export function isVisiblePart(p: MessagePart): boolean {
  return (p.type === 'text' && !!p.text.trim()) || p.type === 'attachment' || p.type === 'ui' || p.type === 'task' || p.type === 'approval' || p.type === 'suggestion';
}

/** Whether a message renders as a bubble at all (done bot messages with only steps collapse into the steps link). */
export function hasVisibleContent(m: Message, inlineSteps: boolean): boolean {
  if (m.author.kind !== 'bot' || m.status !== 'done') return true;
  return m.parts.some((p) => isVisiblePart(p) || (inlineSteps && (p.type === 'tool' || p.type === 'thinking' || p.type === 'notice')));
}

/** One-line status of a running message (German tool title), or null when nothing to show. */
export function liveStatus(m: Message): string | null {
  if (m.status !== 'streaming') return null;
  for (let i = m.parts.length - 1; i >= 0; i--) {
    const p = m.parts[i]!;
    if (p.type === 'tool' && p.status === 'running') return p.title || 'Arbeitet…';
  }
  const last = m.parts[m.parts.length - 1];
  if (last?.type === 'text' && last.text.trim()) return null; // the answer itself is streaming
  if (last?.type === 'tool') return 'Arbeitet…';
  return 'Denkt nach…';
}

/** Opens the worklog for one message or a whole bubble group (combined). */
export function openWorklog(m: Message | Message[]) {
  const list = Array.isArray(m) ? m : [m];
  const first = list[0];
  if (!first) return;
  router.push({
    pathname: '/worklog',
    params: { messageIds: list.map((x) => x.id).join(','), conversationId: first.conversationId, ...(first.taskId ? { taskId: first.taskId } : {}) },
  });
}

/** Calm, muted status line: soft opacity pulse, fade when the step changes. Sizes to its text (fits a typing bubble). */
export function StatusLine({ text }: { text: string }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (reduced) {
      pulse.set(1);
      return;
    }
    pulse.set(withRepeat(withTiming(0.45, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse, reduced]);
  const a = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  return (
    <Animated.View style={[styles.line, a]} accessibilityLiveRegion="polite" accessibilityLabel={text}>
      <Animated.Text key={text} entering={reduced ? undefined : FadeIn.duration(motion.base).easing(motion.ease)} numberOfLines={1} style={[styles.text, { color: c.muted }]}>
        {text}
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 22, justifyContent: 'center' },
  text: { fontSize: 14, lineHeight: 20 },
});

