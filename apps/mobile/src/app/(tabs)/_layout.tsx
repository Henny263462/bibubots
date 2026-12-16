import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { selectPendingCount, selectUnreadTotal, useApp } from '@/lib/store';
import { useColors } from '@/lib/theme';

export default function TabsLayout() {
  const c = useColors();
  const pending = useApp(selectPendingCount);
  const unread = useApp(selectUnreadTotal);
  const icon = (name: IconName) =>
    function TabIcon({ color }: { color: unknown }) {
      return <Icon name={name} size={24} color={typeof color === 'string' ? color : c.text} />;
    };
  const badgeStyle = { backgroundColor: c.accent, color: c.onAccent, fontSize: 11, fontWeight: '700' as const };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.text,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth * 2, elevation: 0 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: c.bg },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Chats', tabBarIcon: icon('chat'), tabBarBadge: unread > 0 ? unread : undefined, tabBarBadgeStyle: badgeStyle }} />
      <Tabs.Screen name="approvals" options={{ title: 'Freigaben', tabBarIcon: icon('shield'), tabBarBadge: pending > 0 ? pending : undefined, tabBarBadgeStyle: badgeStyle }} />
      <Tabs.Screen name="settings" options={{ title: 'Einstellungen', tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}
