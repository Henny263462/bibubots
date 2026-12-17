import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useColors, useScheme } from '@/lib/theme';

import { alpha } from './bubble';

/** Liquid Glass needs iOS 26 with the runtime API present (some betas crash without the check). */
export const GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/**
 * A surface that is Liquid Glass on iOS 26 and a translucent, hairline-edged surface elsewhere
 * (Android, older iOS). Used sparingly: chat header, composer, work status, tab bar, reaction bar.
 * `tint` gives the glass a faint page-color tint so text on it keeps its contrast.
 */
export function Glass({ children, style, interactive, fallbackOpacity = 0.94, tint = true }: { children?: ReactNode; style?: StyleProp<ViewStyle>; interactive?: boolean; fallbackOpacity?: number; tint?: boolean }) {
  const c = useColors();
  const scheme = useScheme();
  if (GLASS) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme={scheme} isInteractive={interactive} tintColor={tint ? alpha(c.bg, 0.35) : undefined} style={style}>
        {children}
      </GlassView>
    );
  }
  return <View style={[{ backgroundColor: alpha(scheme === 'dark' ? c.surface : c.bg, fallbackOpacity), borderColor: c.line, borderWidth: StyleSheet.hairlineWidth }, style]}>{children}</View>;
}
