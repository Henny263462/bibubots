import type { ReactNode } from 'react';
import { StyleSheet, Switch, TextInput, View, type TextInputProps } from 'react-native';

import { haptic } from '@/lib/haptics';
import { space, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Press, Txt } from './ui-base';

/**
 * Inset grouped lists (iOS settings style, also used on Android): a section title, a rounded
 * surface card without border, rows with 52 pt height and hairline separators inset past the icon.
 */

export function Section({ title, children, footer, right }: { title?: string; children: ReactNode; footer?: string; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: space.xl }}>
      {title || right ? (
        <View style={styles.head}>
          {title ? (
            <Txt variant="label" muted>
              {title}
            </Txt>
          ) : (
            <View />
          )}
          {right}
        </View>
      ) : null}
      <View style={[styles.card, { backgroundColor: c.surface }]}>{children}</View>
      {footer ? (
        <Txt variant="tiny" muted style={styles.footer}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

/** Rounded square icon for list rows. */
export function RowIcon({ name, color, bg }: { name: IconName; color?: string; bg?: string }) {
  const c = useColors();
  return (
    <View style={[styles.rowIcon, { backgroundColor: bg ?? c.bg }]}>
      <Icon name={name} size={17} color={color ?? c.text} />
    </View>
  );
}

function Separator({ inset }: { inset: number }) {
  const c = useColors();
  return <View pointerEvents="none" style={[styles.sep, { left: inset, backgroundColor: c.line }]} />;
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
  subtitleLines = 2,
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
  subtitleLines?: number;
}) {
  const c = useColors();
  const body = (
    <View style={styles.row}>
      {!first ? <Separator inset={left ? 58 : space.lg} /> : null}
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt color={danger ? c.danger : undefined} numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="small" muted numberOfLines={subtitleLines}>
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
  return onPress ? (
    <Press onPress={onPress} accessibilityRole="button">
      {body}
    </Press>
  ) : (
    body
  );
}

/** A themed switch that ticks on change. */
export function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic.select();
        onChange(v);
      }}
      disabled={disabled}
      trackColor={{ true: c.accent, false: c.surface2 }}
      thumbColor={value ? c.onAccent : '#FFFFFF'}
      ios_backgroundColor={c.surface2}
    />
  );
}

export function ToggleRow({ title, subtitle, value, onChange, first, disabled, left }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; first?: boolean; disabled?: boolean; left?: ReactNode }) {
  return <Row first={first} title={title} subtitle={subtitle} left={left} right={<Toggle value={value} onChange={onChange} disabled={disabled} />} />;
}

/** Editable row inside a section: small label on top, the value as a borderless input below. */
export function InputRow({ label, first, style, ...rest }: TextInputProps & { label: string; first?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.inputRow}>
      {!first ? <Separator inset={space.lg} /> : null}
      <Txt variant="tiny" muted weight="600">
        {label}
      </Txt>
      <TextInput placeholderTextColor={c.muted} selectionColor={c.text} {...rest} style={[styles.input, { color: c.text }, rest.multiline && { textAlignVertical: 'top' }, style]} accessibilityLabel={label} />
    </View>
  );
}

/** Navigation row: icon tile, title, optional count/detail, chevron. */
export function NavRow({ icon, title, detail, onPress, first }: { icon: IconName; title: string; detail?: string; onPress: () => void; first?: boolean }) {
  return <Row first={first} title={title} value={detail} left={<RowIcon name={icon} />} chevron onPress={onPress} />;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm, marginHorizontal: space.lg },
  card: { borderRadius: 18, overflow: 'hidden' },
  footer: { marginTop: space.sm, marginHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12, minHeight: 52 },
  sep: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth },
  rowIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  inputRow: { paddingHorizontal: space.lg, paddingTop: 10, paddingBottom: 8, gap: 2 },
  input: { fontSize: 16, lineHeight: 22, paddingVertical: 4, paddingHorizontal: 0, minHeight: 30 },
});
