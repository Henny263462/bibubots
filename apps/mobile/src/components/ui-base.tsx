import type { ReactNode } from 'react';
import { Pressable, type PressableProps, Text, type TextProps, type TextStyle, type StyleProp, type ViewStyle } from 'react-native';

import { font, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';

/** Type scale: large title 30/36, title 20/26, body 16/23, small 14/19, label 13/18, tiny 12/16. */
type Variant = 'body' | 'small' | 'tiny' | 'title' | 'large' | 'label' | 'mono';
const variants: Record<Variant, TextStyle> = {
  body: { fontSize: font.base, lineHeight: 23 },
  small: { fontSize: font.small, lineHeight: 19 },
  tiny: { fontSize: font.tiny, lineHeight: 16 },
  title: { fontSize: font.title, lineHeight: 26, fontWeight: '600', letterSpacing: -0.2 },
  large: { fontSize: font.large, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.2 },
  mono: { fontSize: 13, lineHeight: 19, fontFamily: 'monospace' },
};

export function Txt({ variant = 'body', muted, color, weight, style, ...rest }: TextProps & { variant?: Variant; muted?: boolean; color?: string; weight?: TextStyle['fontWeight'] }) {
  const c = useColors();
  return <Text {...rest} style={[variants[variant], { color: color ?? (muted ? c.muted : c.text) }, weight ? { fontWeight: weight } : null, style]} />;
}

export function Press({ style, children, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <Pressable {...rest} style={({ pressed }) => [style, pressed && { opacity: 0.6 }, rest.disabled && { opacity: 0.4 }]}>
      {children}
    </Pressable>
  );
}

/** Round icon button with a 44 pt minimum hit area. */
export function IconButton({ name, onPress, size = 40, filled, label, color, disabled }: { name: IconName; onPress?: () => void; size?: number; filled?: boolean; label: string; color?: string; disabled?: boolean }) {
  const c = useColors();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={Math.max(4, (44 - size) / 2)}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? c.surface2 : 'transparent' }}>
      <Icon name={name} size={Math.round(size * 0.55)} color={color ?? c.text} />
    </Press>
  );
}
