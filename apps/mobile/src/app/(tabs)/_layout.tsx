import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';

import { haptic } from '@/lib/haptics';
import { selectPendingCount, selectUnreadTotal, useApp } from '@/lib/store';
import { useColors } from '@/lib/theme';

const badge = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * System tab bar (UITabBarController / Material bottom navigation): Liquid Glass on iOS 26,
 * SF Symbols on iOS, Material Symbols on Android. Screens get the bar's inset automatically
 * (iOS: scroll views with `contentInsetAdjustmentBehavior="automatic"`, Android: safe-area wrapper).
 */
export default function TabsLayout() {
  const c = useColors();
  const pending = useApp(selectPendingCount);
  const unread = useApp(selectUnreadTotal);
  const android = Platform.OS === 'android';
  return (
    <NativeTabs
      screenListeners={{ tabPress: () => haptic.select() }}
      tintColor={c.text}
      iconColor={{ default: c.muted, selected: c.text }}
      labelStyle={{ default: { color: c.muted, fontSize: 11 }, selected: { color: c.text, fontSize: 11, fontWeight: '600' } }}
      backgroundColor={android ? c.bg : undefined}
      indicatorColor={android ? c.surface2 : undefined}
      rippleColor={android ? c.surface2 : undefined}
      badgeBackgroundColor={android ? c.text : undefined}
      badgeTextColor={android ? c.bg : undefined}
      disableTransparentOnScrollEdge
      minimizeBehavior="never">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Chats</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill' }} md="chat" />
        {unread > 0 ? <NativeTabs.Trigger.Badge>{badge(unread)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="approvals">
        <NativeTabs.Trigger.Label>Freigaben</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'checkmark.shield', selected: 'checkmark.shield.fill' }} md="verified_user" />
        {pending > 0 ? <NativeTabs.Trigger.Badge>{badge(pending)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Einstellungen</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
