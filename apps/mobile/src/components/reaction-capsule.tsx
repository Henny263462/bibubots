import type { Message } from '@bibubots/shared';
import { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { motion, useColors } from '@/lib/theme';

import { Emoji } from './emoji';
import { Glass } from './glass';
import { toggleReaction } from './parts';

/** Quick reactions – all ship as Fluent 3D images (see emoji.tsx), so the capsule looks the same everywhere. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];

export const CAPSULE_HEIGHT = 56;
const BUTTON = 44;
const PAD_X = 6;
export const CAPSULE_WIDTH = QUICK_REACTIONS.length * BUTTON + 2 * PAD_X + (QUICK_REACTIONS.length - 1) * 2;

const bare = (e: string) => e.replace(/️/g, '');

/** One emoji: staggered spring-in, squish on press, soft disc when already chosen. */
function EmojiButton({ emoji, index, chosen, onPick }: { emoji: string; index: number; chosen: boolean; onPick: () => void }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const enter = useSharedValue(reduced ? 1 : 0.4);
  const press = useSharedValue(1);
  useEffect(() => {
    if (!reduced) enter.set(withDelay(40 + index * 18, withSpring(1, motion.pop)));
  }, [enter, index, reduced]);
  const a = useAnimatedStyle(() => ({ opacity: Math.min(1, (enter.get() - 0.4) * 2.5), transform: [{ scale: enter.get() * press.get() }] }));
  return (
    <Pressable
      onPressIn={() => press.set(withSpring(0.8, motion.spring))}
      onPressOut={() => press.set(withSpring(1, motion.pop))}
      onPress={onPick}
      hitSlop={3}
      accessibilityRole="button"
      accessibilityState={{ selected: chosen }}
      accessibilityLabel={chosen ? `${emoji}-Reaktion entfernen` : `Mit ${emoji} reagieren`}>
      <Animated.View style={[styles.emoji, chosen && { backgroundColor: c.surface2 }, a]}>
        <Emoji emoji={emoji} size={30} />
      </Animated.View>
    </Pressable>
  );
}

/** Glass capsule of quick reactions above a lifted message. Picking toggles the reaction and closes. */
export function ReactionCapsule({ message, onDone }: { message: Message; onDone: () => void }) {
  const mineFor = (e: string) => message.reactions.find((r) => r.actor.kind === 'user' && bare(r.emoji) === bare(e));
  return (
    <Glass style={styles.capsule} interactive fallbackOpacity={0.98}>
      {QUICK_REACTIONS.map((e, i) => (
        <EmojiButton
          key={e}
          emoji={e}
          index={i}
          chosen={!!mineFor(e)}
          onPick={() => {
            haptic.select();
            void toggleReaction(message, mineFor(e)?.emoji ?? e);
            // Let the squish land before the overlay goes.
            setTimeout(onDone, 90);
          }}
        />
      ))}
    </Glass>
  );
}

const styles = StyleSheet.create({
  capsule: {
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
    borderRadius: CAPSULE_HEIGHT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: PAD_X,
    boxShadow: '0px 8px 24px rgba(0,0,0,0.18)',
  },
  emoji: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
});
