import { router } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { motion, space, useColors } from '@/lib/theme';

import { IconButton, Txt } from './ui-base';


export function Header({ title, subtitle, back = true, right, left, large }: { title: string; subtitle?: string; back?: boolean; right?: ReactNode; left?: ReactNode; large?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  if (large) {
    return (
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm, backgroundColor: c.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <Txt variant="large">{title}</Txt>
          <View style={{ flexDirection: 'row', gap: space.xs }}>{right}</View>
        </View>
        {subtitle ? (
          <Txt variant="small" muted>
            {subtitle}
          </Txt>
        ) : null}
      </View>
    );
  }
  return (
    <View style={[styles.header, { paddingTop: insets.top, backgroundColor: c.bg, borderBottomColor: c.line }]}>
      <View style={styles.headerInner}>
        {back ? <IconButton name="chevron-left" label="Zurück" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : null}
        {left}
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: back ? 0 : space.sm }}>
          <Txt variant="body" weight="600" numberOfLines={1}>
            {title}
          </Txt>
          {subtitle ? (
            <Txt variant="tiny" muted numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>{right}</View>
      </View>
    </View>
  );
}

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return <View style={[{ flex: 1, backgroundColor: c.bg }, style]}>{children}</View>;
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: space.xl, gap: space.sm }}>
      {children}
      <Txt variant="title" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {text ? (
        <Txt muted style={{ textAlign: 'center' }}>
          {text}
        </Txt>
      ) : null}
    </View>
  );
}

export function Spinner({ size = 'small' }: { size?: 'small' | 'large' }) {
  const c = useColors();
  return <ActivityIndicator color={c.muted} size={size} />;
}

/** Fades in and rises a few px on mount (respects reduce motion via Reanimated defaults). */
export function Rise({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const p = useSharedValue(0);
  useEffect(() => {
    const t = setTimeout(() => p.set(withTiming(1, { duration: motion.base, easing: motion.ease })), delay);
    return () => clearTimeout(t);
  }, [delay, p]);
  const a = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ translateY: (1 - p.get()) * 6 }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

export function Divider() {
  const c = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: c.line }} />;
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  headerInner: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, gap: space.xs },
});
