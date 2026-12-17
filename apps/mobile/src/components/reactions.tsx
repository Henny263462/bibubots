import type { Message, Reaction } from '@bibubots/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { applyEvent, showToast, useApp } from '@/lib/store';
import { motion, useColors, useScheme } from '@/lib/theme';

import { showActionSheet } from './action-sheet';
import { Emoji } from './emoji';
import { Press, Txt } from './ui';


export function PopIn({ animate, children, style }: { animate: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const s = useSharedValue(animate && !reduced ? 0.6 : 1);
  useEffect(() => {
    if (s.get() !== 1) s.set(withSpring(1, motion.pop));
  }, [s]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }], opacity: Math.min(1, 0.2 + (s.get() - 0.6) * 2) }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Distinct emoji, most used first (ties: first reacted first). */
function emojiOrder(reactions: Reaction[]): string[] {
  const count = new Map<string, number>();
  for (const r of reactions) count.set(r.emoji, (count.get(r.emoji) ?? 0) + 1);
  return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
}

/**
 * One pill overlapping the bottom edge of a message's last bubble (bot: left, user: right).
 * The parent positions it (absolute); it pops in when reactions arrive while the message is on screen.
 */
export function ReactionPill({ message, side }: { message: Message; side: 'left' | 'right' }) {
  const c = useColors();
  const dark = useScheme() === 'dark';
  const reactions = message.reactions;
  const order = emojiOrder(reactions);
  // What was there when this row mounted does not animate (no popping while scrolling history).
  const [initial] = useState(() => new Set(order));
  if (!reactions.length) return null;
  const shown = order.slice(0, 3);
  const mine = reactions.filter((r) => r.actor.kind === 'user');
  const onPress = () => {
    if (reactions.length === 1 && mine.length === 1) void toggleReaction(message, mine[0]!.emoji);
    else openReactionList(message);
  };
  return (
    <PopIn animate={initial.size === 0} style={[styles.pillWrap, side === 'left' ? { left: 10 } : { right: 10 }, { backgroundColor: c.bg, boxShadow: dark ? undefined : '0px 1px 3px rgba(0,0,0,0.14)' }]}>
      <Press
        onPress={onPress}
        hitSlop={8}
        style={[styles.pill, { backgroundColor: dark ? c.surface : c.bg, borderColor: c.line }]}
        accessibilityRole="button"
        accessibilityLabel={`Reaktionen: ${order.join(' ')}${reactions.length > 1 ? `, ${reactions.length} insgesamt` : ''}${mine.length ? ', auch von dir' : ''}`}>
        {shown.map((e) => (
          <PopIn key={e} animate={!initial.has(e)}>
            <Emoji emoji={e} size={18} />
          </PopIn>
        ))}
        {reactions.length > 1 ? (
          <Txt variant="tiny" weight="600" style={{ marginLeft: 2, fontVariant: ['tabular-nums'] }}>
            {reactions.length}
          </Txt>
        ) : null}
      </Press>
    </PopIn>
  );
}

/** Who reacted with what; tapping your own entry removes it. */
function openReactionList(message: Message) {
  haptic.select();
  const bots = useApp.getState().bots;
  const sorted = [...message.reactions].sort((a, b) => (a.actor.kind === 'user' ? -1 : b.actor.kind === 'user' ? 1 : 0));
  showActionSheet(
    sorted.length === 1 ? '1 Reaktion' : `${sorted.length} Reaktionen`,
    sorted.map((r) => {
      const isMe = r.actor.kind === 'user';
      return {
        label: isMe ? 'Du' : (bots[r.actor.id]?.name ?? 'Bot'),
        left: <Emoji emoji={r.emoji} size={26} />,
        hint: isMe ? 'Tippen zum Entfernen' : undefined,
        run: isMe ? () => void toggleReaction(message, r.emoji) : undefined,
      };
    }),
  );
}

/** Toggle my reaction: optimistic, then the server's list (rolled back on error). */
export async function toggleReaction(message: Message, emoji: string) {
  haptic.light();
  const current = useApp.getState().messages[message.conversationId]?.find((m) => m.id === message.id) ?? message;
  const before = current.reactions;
  const had = before.some((r) => r.actor.kind === 'user' && r.emoji === emoji);
  const userId = useApp.getState().user?.id ?? '';
  const optimistic: Reaction[] = had ? before.filter((r) => !(r.actor.kind === 'user' && r.emoji === emoji)) : [...before, { emoji, actor: { kind: 'user', id: userId } }];
  applyEvent({ type: 'reactions.changed', conversationId: message.conversationId, messageId: message.id, reactions: optimistic });
  try {
    const reactions: Reaction[] = await api().call('POST /api/messages/:id/reactions', { params: { id: message.id }, body: { emoji } });
    applyEvent({ type: 'reactions.changed', conversationId: message.conversationId, messageId: message.id, reactions });
  } catch (e) {
    applyEvent({ type: 'reactions.changed', conversationId: message.conversationId, messageId: message.id, reactions: before });
    showToast('error', errorText(e));
  }
}

const styles = StyleSheet.create({
  pillWrap: { position: 'absolute', bottom: -18, borderRadius: 999, padding: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 1, height: 24, minWidth: 30, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 5, justifyContent: 'center' },
});
