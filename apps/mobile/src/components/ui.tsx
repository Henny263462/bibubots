import { router } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  View,
  type ViewStyle,
  type StyleProp,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font, motion, radius, space, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';

// ---------- Text ----------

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

// ---------- Pressables ----------

export function Press({ style, children, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <Pressable {...rest} style={({ pressed }) => [style, pressed && { opacity: 0.6 }, rest.disabled && { opacity: 0.4 }]}>
      {children}
    </Pressable>
  );
}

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

export function IconButton({ name, onPress, size = 40, filled, label, color, disabled }: { name: IconName; onPress?: () => void; size?: number; filled?: boolean; label: string; color?: string; disabled?: boolean }) {
  const c = useColors();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? c.surface2 : 'transparent' }}>
      <Icon name={name} size={Math.round(size * 0.55)} color={color ?? c.text} />
    </Press>
  );
}

// ---------- Surfaces ----------

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return <View style={[{ backgroundColor: c.bg, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: c.line }, padded && { padding: space.lg }, style]}>{children}</View>;
}

export function Section({ title, children, footer, right }: { title?: string; children: ReactNode; footer?: string; right?: ReactNode }) {
  return (
    <View style={{ marginBottom: space.xl }}>
      {(title || right) && (
        <View style={styles.sectionHead}>
          {title ? (
            <Txt variant="label" muted>
              {title}
            </Txt>
          ) : (
            <View />
          )}
          {right}
        </View>
      )}
      <Card padded={false}>{children}</Card>
      {footer ? (
        <Txt variant="tiny" muted style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

export function Row({
  title,
  subtitle,
  value,
  left,
  right,
  onPress,
  chevron,
  first,
  danger,
}: {
  title: string;
  subtitle?: string;
  value?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  first?: boolean;
  danger?: boolean;
}) {
  const c = useColors();
  const body = (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }]}>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt color={danger ? c.danger : undefined} numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="small" muted numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt variant="small" muted numberOfLines={1} style={{ maxWidth: '45%' }}>
          {value}
        </Txt>
      ) : null}
      {right}
      {chevron ? <Icon name="chevron-right" size={18} color={c.muted} /> : null}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}

export function ToggleRow({ title, subtitle, value, onChange, first, disabled }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; first?: boolean; disabled?: boolean }) {
  const c = useColors();
  return (
    <Row
      first={first}
      title={title}
      subtitle={subtitle}
      right={<Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.accent, false: c.surface2 }} thumbColor={value ? c.onAccent : '#FFFFFF'} ios_backgroundColor={c.surface2} />}
    />
  );
}

export function Chip({ label, selected, onPress, icon, small }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; small?: boolean }) {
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
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segment, active && { backgroundColor: c.bg, borderColor: c.line, borderWidth: StyleSheet.hairlineWidth * 2 }]} accessibilityRole="tab" accessibilityState={{ selected: active }}>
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
          { backgroundColor: c.surface, color: c.text, borderColor: c.line },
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

// ---------- Layout ----------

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
    const t = setTimeout(() => p.set(withTiming(1, { duration: motion.base })), delay);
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
  button: {
    height: 48,
    paddingHorizontal: 20,
    borderRadius: radius.chip,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonSmall: { height: 36, paddingHorizontal: 14, gap: 6 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm, marginHorizontal: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 13, minHeight: 52 },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.chip,
    borderWidth: StyleSheet.hairlineWidth * 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  segmented: { flexDirection: 'row', borderRadius: radius.chip, padding: 3 },
  segment: { flex: 1, height: 34, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48, fontSize: 16 },
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  headerInner: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, gap: space.xs },
});
