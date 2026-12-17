import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * One place for all haptics, so the feel stays consistent and calm:
 * - select:  discrete changes (tabs, segments, pickers, toggles, chips)
 * - light:   actions (send, swipe-to-reply threshold, long-press menu opens, reaction, pin)
 * - success: something was saved / done
 * - warn:    confirming something destructive, stop, failure
 * Bursts are throttled (one tick per 40 ms) so fast scrolling through options never buzzes.
 */
const supported = Platform.OS === 'ios' || Platform.OS === 'android';
let enabled = true;
let last = 0;

/** Global switch (e.g. from a future "Haptik" setting). */
export function setHapticsEnabled(on: boolean) {
  enabled = on;
}

function fire(run: () => Promise<void>) {
  if (!supported || !enabled) return;
  const now = Date.now();
  if (now - last < 40) return;
  last = now;
  void run().catch(() => {});
}

export const haptic = {
  select: () => fire(() => Haptics.selectionAsync()),
  light: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  medium: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warn: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
};
