import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle, type StyleProp } from 'react-native';

import { haptic } from '@/lib/haptics';
import { radius, space, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Press, Txt } from './ui-base';

// UI kit, split by responsibility; everything is importable from './ui'.
export { IconButton, Press, Txt } from './ui-base';
export { InputRow, NavRow, Row, RowIcon, Section, Toggle, ToggleRow } from './ui-list';
export { Divider, Empty, Header, Rise, Screen, Spinner } from './ui-layout';

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  small,
  style,
}: {
  title: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const bg = kind === 'primary' ? c.accent : kind === 'secondary' ? c.surface2 : kind === 'danger' ? 'transparent' : 'transparent';
  const fg = kind === 'primary' ? c.onAccent : kind === 'danger' ? c.danger : c.text;
  return (
    <Press
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={[
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg },
        kind === 'danger' && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <Text style={[styles.buttonText, small && { fontSize: 14 }, { color: fg }]} numberOfLines={1}>
        {title}
      </Text>
    </Press>
  );
}



export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return <View style={[{ backgroundColor: c.surface, borderRadius: 18 }, padded && { padding: space.lg }, style]}>{children}</View>;
}

export function Chip({ label, selected, onPress, icon, left, small }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; left?: ReactNode; small?: boolean }) {
  const c = useColors();
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={[
        styles.chip,
        small && { height: 28, paddingHorizontal: 10 },
        { backgroundColor: selected ? c.accent : c.bg, borderColor: selected ? c.accent : c.line },
      ]}>
      {icon ? <Icon name={icon} size={14} color={selected ? c.onAccent : c.text} /> : null}
      {left}
      <Text style={{ color: selected ? c.onAccent : c.text, fontSize: small ? 13 : 14, fontWeight: '500' }} numberOfLines={1}>
        {label}
      </Text>
    </Press>
  );
}

export function Badge({ count, inverted }: { count: number; inverted?: boolean }) {
  const c = useColors();
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: inverted ? c.bg : c.accent }]}>
      <Text style={{ color: inverted ? c.text : c.onAccent, fontSize: 12, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={[styles.segmented, { backgroundColor: c.surface2 }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => {
              if (!active) haptic.select();
              onChange(o.value);
            }} style={[styles.segment, active && { backgroundColor: c.bg, borderColor: c.line, borderWidth: StyleSheet.hairlineWidth * 2 }]} accessibilityRole="tab" accessibilityState={{ selected: active }}>
            <Text style={{ color: active ? c.text : c.muted, fontSize: 14, fontWeight: active ? '600' : '500' }} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Inputs ----------

export function Field({ label, hint, style, ...rest }: TextInputProps & { label?: string; hint?: string }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Txt variant="label" muted>
          {label}
        </Txt>
      ) : null}
      <TextInput
        placeholderTextColor={c.muted}
        selectionColor={c.text}
        {...rest}
        style={[
          styles.input,
          { backgroundColor: c.surface, color: c.text },
          rest.multiline && { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
          style,
        ]}
      />
      {hint ? (
        <Txt variant="tiny" muted>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  button: { height: 48, paddingHorizontal: 20, borderRadius: radius.chip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonSmall: { height: 36, paddingHorizontal: 14, gap: 6 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.chip, borderWidth: StyleSheet.hairlineWidth * 2, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  segmented: { flexDirection: 'row', borderRadius: radius.chip, padding: 3 },
  segment: { flex: 1, height: 36, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  input: { borderRadius: 14, paddingHorizontal: 14, minHeight: 48, fontSize: 16 },
});
