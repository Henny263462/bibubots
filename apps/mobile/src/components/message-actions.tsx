import type { Message } from '@bibubots/shared';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '@/lib/haptics';
import { motion, useColors, useScheme } from '@/lib/theme';

import { Glass } from './glass';
import { Icon } from './icon';
import { messageActionSections, type MessageAction } from './message-action-list';
import { MessageBody, type LiftRect } from './message';
import { CAPSULE_HEIGHT, CAPSULE_WIDTH, ReactionCapsule } from './reaction-capsule';
import { Press, Txt } from './ui';

export type ActionTarget = { message: Message; rect: LiftRect };

const GAP = 8;
const EDGE = 10;
const ROW = 46;
const SECTION_GAP = 8;
const MENU_WIDTH = 250;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * iMessage-style long-press: the page dims, a copy of the message lifts out of the list (scale
 * spring, shifted only as far as needed to fit), a glass reaction capsule appears above it and a
 * glass action menu below. 160 ms in, 120 ms out; reduce motion = cross-fade only.
 */
export function MessageActions({ target, onClose, onReply }: { target: ActionTarget | null; onClose: () => void; onReply: (m: Message) => void }) {
  if (!target) return null;
  return <Overlay key={target.message.id} target={target} onClose={onClose} onReply={onReply} />;
}

function Overlay({ target, onClose, onReply }: { target: ActionTarget; onClose: () => void; onReply: (m: Message) => void }) {
  const { message, rect } = target;
  const dark = useScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const mine = message.author.kind === 'user';
  const p = useSharedValue(0);
  const closing = useRef(false);

  useEffect(() => {
    p.set(withTiming(1, { duration: motion.base, easing: motion.ease }));
  }, [p]);

  const dismiss = (after?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    p.set(withTiming(0, { duration: motion.fast, easing: motion.ease }));
    setTimeout(() => {
      onClose();
      after?.();
    }, motion.fast);
  };

  const sections = messageActionSections(message, { reply: () => onReply(message) });
  const rows = sections.reduce((n, s) => n + s.length, 0);
  const menuH = rows * ROW + (sections.length - 1) * SECTION_GAP;

  // Vertical fit: capsule above, menu below; shift the group only as far as needed, clip very tall bubbles.
  const top = insets.top + EDGE;
  const bottom = H - insets.bottom - EDGE;
  const bubbleH = Math.min(rect.h, Math.max(72, bottom - top - CAPSULE_HEIGHT - menuH - 2 * GAP));
  let shift = 0;
  const capTop = rect.y - GAP - CAPSULE_HEIGHT;
  if (capTop < top) shift = top - capTop;
  const end = rect.y + shift + bubbleH + GAP + menuH;
  if (end > bottom) shift -= end - bottom;
  const y = rect.y + shift;

  // Horizontal: hug the bubble's outer edge (right for own messages, left for bots).
  const anchorX = (w: number) => clamp(mine ? rect.x + rect.w - w : rect.x, EDGE, W - EDGE - w);
  const capW = Math.min(CAPSULE_WIDTH, W - 2 * EDGE);
  const side = mine ? 'right' : 'left';

  const backdrop = useAnimatedStyle(() => ({ opacity: p.get() }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -shift * (1 - p.get()) }, { scale: reduced ? 1 : interpolate(p.get(), [0, 1], [1, 1.03]) }] }));

  return (
    <Modal transparent visible animationType="none" onRequestClose={() => dismiss()} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.22)' }, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => dismiss()} accessibilityLabel="Schließen" />
      </Animated.View>

      <Animated.View style={[styles.abs, { left: rect.x, top: y, width: rect.w, height: bubbleH, alignItems: mine ? 'flex-end' : 'flex-start', transformOrigin: side }, lift]}>
        <Pressable onPress={() => dismiss()} accessibilityLabel="Schließen" style={styles.clip}>
          <MessageBody message={message} maxWidth={rect.w} />
        </Pressable>
      </Animated.View>

      <Pop p={p} shift={shift} reduced={reduced} origin={`bottom ${side}`} style={{ left: anchorX(capW), top: y - GAP - CAPSULE_HEIGHT, width: capW }}>
        <ReactionCapsule message={message} onDone={() => dismiss()} />
      </Pop>

      <Pop p={p} shift={shift} reduced={reduced} origin={`top ${side}`} style={{ left: anchorX(MENU_WIDTH), top: y + bubbleH + GAP, width: MENU_WIDTH }}>
        <Glass style={styles.menu} interactive fallbackOpacity={0.98}>
          {sections.map((items, si) => (
            <Fragment key={si}>
              {si > 0 ? <View style={{ height: SECTION_GAP, backgroundColor: dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.06)' }} /> : null}
              {items.map((a, i) => (
                <ActionRow key={a.id} action={a} separator={i > 0} onPress={() => dismiss(a.run)} />
              ))}
            </Fragment>
          ))}
        </Glass>
      </Pop>
    </Modal>
  );
}

/** Capsule / menu entrance: scales from the bubble's corner and travels with the lifted bubble. */
function Pop({ p, shift, reduced, origin, style, children }: { p: SharedValue<number>; shift: number; reduced: boolean; origin: string; style: object; children: ReactNode }) {
  const a = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ translateY: -shift * (1 - p.get()) }, { scale: reduced ? 1 : interpolate(p.get(), [0, 1], [0.86, 1]) }],
  }));
  return <Animated.View style={[styles.abs, { transformOrigin: origin }, style, a]}>{children}</Animated.View>;
}

function ActionRow({ action, separator, onPress }: { action: MessageAction; separator: boolean; onPress: () => void }) {
  const c = useColors();
  const color = action.destructive ? c.danger : c.text;
  return (
    <Press
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={[styles.row, separator && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
      accessibilityRole="button"
      accessibilityLabel={action.title}>
      <Txt color={color} style={{ flex: 1, fontSize: 16 }} numberOfLines={1}>
        {action.title}
      </Txt>
      <Icon name={action.icon} size={19} color={color} />
    </Press>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  clip: { flex: 1, overflow: 'hidden', borderRadius: 20 },
  menu: { borderRadius: 18, overflow: 'hidden', boxShadow: '0px 10px 30px rgba(0,0,0,0.22)' },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
});
