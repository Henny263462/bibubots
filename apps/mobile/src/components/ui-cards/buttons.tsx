import type { UiIcon } from '@bibubots/shared';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/lib/theme';

import { Icon } from '../icon';
import type { LeafOf } from './basic';
import { useUiActionState } from './context';
import { UiIconView } from './tokens';

type Style = 'primary' | 'secondary' | 'danger';

/** One tappable action of a card. After the answer, the chosen one stays highlighted with a check; the rest dim. */
export function ActionButton({ id, label, style = 'secondary', icon, small, onPress }: { id: string; label: string; style?: Style; icon?: UiIcon; small?: boolean; /** Replaces sending the action directly (forms validate first). */ onPress?: () => void }) {
  const c = useColors();
  const s = useUiActionState(id);
  const filled = s.chosen || (!s.answered && style === 'primary');
  const bg = filled ? c.accent : style === 'danger' ? 'transparent' : c.surface2;
  const fg = filled ? c.onAccent : style === 'danger' ? c.danger : c.text;
  const dim = (s.answered && !s.chosen) || (s.locked && !s.answered);
  return (
    <Pressable
      onPress={onPress ?? (() => void s.run())}
      disabled={s.locked || s.busy || s.chosen}
      accessibilityRole="button"
      accessibilityState={{ selected: s.chosen, disabled: s.locked, busy: s.busy }}
      accessibilityLabel={s.chosen ? `${label}, ausgewählt` : label}
      style={({ pressed }) => [
        styles.btn,
        small && styles.small,
        { backgroundColor: bg },
        style === 'danger' && !filled && { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: c.line },
        dim && { opacity: 0.4 },
        pressed && { opacity: 0.6 },
      ]}>
      {s.busy ? (
        <ActivityIndicator size="small" color={fg} />
      ) : s.chosen ? (
        <Icon name="check" size={small ? 14 : 16} color={fg} strokeWidth={2.4} />
      ) : icon ? (
        <UiIconView name={icon} size={small ? 14 : 16} color={fg} />
      ) : null}
      <Text style={[styles.label, small && { fontSize: 13 }, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ButtonsBlock({ b }: { b: LeafOf<'buttons'> }) {
  return (
    <View style={styles.wrap}>
      {b.items.map((it) => (
        <ActionButton key={it.id} id={it.id} label={it.label} style={it.style} icon={it.icon} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { height: 40, paddingHorizontal: 16, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, flexShrink: 1 },
  small: { height: 30, paddingHorizontal: 12, gap: 5 },
  label: { fontSize: 15, fontWeight: '600' },
});
