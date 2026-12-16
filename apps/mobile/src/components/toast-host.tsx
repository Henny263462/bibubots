import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp, type Toast } from '@/lib/store';
import { useColors } from '@/lib/theme';

import { Icon } from './icon';

/** Small pill at the top for server toasts and local feedback. */
export function ToastHost() {
  const toast = useApp((s) => s.toast);
  const [visible, setVisible] = useState<Toast | null>(null);
  const insets = useSafeAreaInsets();
  const c = useColors();

  useEffect(() => {
    if (!toast) return;
    setVisible(toast);
    const t = setTimeout(() => setVisible((v) => (v?.id === toast.id ? null : v)), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  if (!visible) return null;
  const dot = visible.level === 'error' ? c.danger : visible.level === 'warning' ? c.warning : visible.level === 'success' ? c.success : c.muted;
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <Animated.View key={visible.id} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={[styles.pill, { backgroundColor: c.accent }]}>
        {visible.level === 'error' ? <Icon name="alert" size={16} color={dot} /> : <View style={[styles.dot, { backgroundColor: dot }]} />}
        <Text style={{ color: c.onAccent, fontSize: 14, fontWeight: '500', flexShrink: 1 }} numberOfLines={2}>
          {visible.text}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 1000 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, maxWidth: '90%' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
