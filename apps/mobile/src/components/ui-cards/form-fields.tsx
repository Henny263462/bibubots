import type { UiField, UiValue } from '@bibubots/shared';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { useColors } from '@/lib/theme';

import { Icon } from '../icon';
import { Toggle, Txt } from '../ui';
import { fmtNum } from './tokens';

type Props = { f: UiField; value: UiValue | undefined; onChange: (v: UiValue) => void; disabled?: boolean };

const PLACEHOLDER: Partial<Record<UiField['kind'], string>> = { date: 'JJJJ-MM-TT', time: 'HH:MM' };

/** Single or multi choice as pills (select, choice, multi). */
function Pills({ f, value, onChange, disabled, multi }: Props & { multi?: boolean }) {
  const c = useColors();
  const chosen = new Set(Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []);
  return (
    <View style={styles.pills} accessibilityRole={multi ? undefined : 'radiogroup'}>
      {(f.options ?? []).map((o) => {
        const on = chosen.has(o.value);
        return (
          <Pressable
            key={o.value}
            disabled={disabled}
            onPress={() => {
              haptic.select();
              if (multi) onChange(on ? [...chosen].filter((x) => x !== o.value) : [...chosen, o.value]);
              else onChange(on && !f.required ? '' : o.value);
            }}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: on, disabled }}
            style={({ pressed }) => [styles.pill, { backgroundColor: on ? c.accent : c.bg, borderColor: on ? c.accent : c.line }, pressed && { opacity: 0.6 }, disabled && !on && { opacity: 0.4 }]}>
            {multi && on ? <Icon name="check" size={13} color={c.onAccent} strokeWidth={2.6} /> : null}
            <Text style={{ color: on ? c.onAccent : c.text, fontSize: 14, fontWeight: '500' }} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Slider substitute: a stepper with − / + (step, min, max honoured). */
function Stepper({ f, value, onChange, disabled }: Props) {
  const c = useColors();
  const step = f.step && f.step > 0 ? f.step : 1;
  const n = typeof value === 'number' ? value : Number(value) || (f.min ?? 0);
  const clamp = (v: number) => Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, Math.round(v / step) * step));
  const btn = (dir: -1 | 1) => {
    const next = clamp(n + dir * step);
    const off = next === n;
    return (
      <Pressable
        disabled={disabled || off}
        onPress={() => {
          haptic.select();
          onChange(Math.round(next * 1e6) / 1e6);
        }}
        accessibilityRole="button"
        accessibilityLabel={dir < 0 ? 'Weniger' : 'Mehr'}
        hitSlop={6}
        style={({ pressed }) => [styles.step, { backgroundColor: c.surface2 }, (pressed || off || disabled) && { opacity: off || disabled ? 0.35 : 0.6 }]}>
        <Text style={{ color: c.text, fontSize: 20, lineHeight: 22, fontWeight: '500' }}>{dir < 0 ? '−' : '+'}</Text>
      </Pressable>
    );
  };
  const range = f.min !== undefined && f.max !== undefined && f.max > f.min ? (n - f.min) / (f.max - f.min) : null;
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.stepper} accessibilityRole="adjustable" accessibilityValue={{ min: f.min, max: f.max, now: n }}>
        {btn(-1)}
        <Txt weight="700" style={{ flex: 1, textAlign: 'center', fontSize: 18, fontVariant: ['tabular-nums'] }}>
          {fmtNum(n, f.unit)}
        </Txt>
        {btn(1)}
      </View>
      {range !== null ? (
        <View style={[styles.track, { backgroundColor: c.surface2 }]}>
          <View style={[styles.track, { width: `${Math.max(0, Math.min(1, range)) * 100}%`, backgroundColor: c.text }]} />
        </View>
      ) : null}
    </View>
  );
}

export function FormField(props: Props) {
  const c = useColors();
  const { f, value, onChange, disabled } = props;
  const label = (
    <Txt variant="tiny" weight="600" muted>
      {f.label}
      {f.required ? ' *' : ''}
    </Txt>
  );
  if (f.kind === 'toggle') {
    return (
      <View style={styles.toggleRow}>
        <Txt variant="small" style={{ flex: 1 }}>
          {f.label}
        </Txt>
        <Toggle value={value === true} onChange={(v) => onChange(v)} disabled={disabled} />
      </View>
    );
  }
  let control;
  if (f.kind === 'select' || f.kind === 'choice' || f.kind === 'multi') control = <Pills {...props} multi={f.kind === 'multi'} />;
  else if (f.kind === 'slider') control = <Stepper {...props} />;
  else {
    const multiline = f.kind === 'textarea';
    control = (
      <View style={[styles.inputWrap, { backgroundColor: c.surface }, disabled && { opacity: 0.5 }]}>
        <TextInput
          value={value === undefined ? '' : String(value)}
          onChangeText={onChange}
          editable={!disabled}
          multiline={multiline}
          placeholder={f.placeholder ?? PLACEHOLDER[f.kind]}
          placeholderTextColor={c.muted}
          selectionColor={c.text}
          keyboardType={f.kind === 'number' ? 'decimal-pad' : f.kind === 'date' || f.kind === 'time' ? 'numbers-and-punctuation' : 'default'}
          maxLength={f.kind === 'date' ? 10 : f.kind === 'time' ? 5 : 4000}
          accessibilityLabel={f.label}
          style={[styles.input, { color: c.text }, multiline && { minHeight: 84, textAlignVertical: 'top', paddingTop: 10 }]}
        />
        {f.unit && f.kind === 'number' ? (
          <Txt variant="small" muted>
            {f.unit}
          </Txt>
        ) : null}
      </View>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      {label}
      {control}
    </View>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { height: 32, paddingHorizontal: 12, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, flexDirection: 'row', alignItems: 'center', gap: 5 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  step: { width: 40, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 2 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 12, gap: 6 },
  input: { flex: 1, minHeight: 44, fontSize: 16, paddingVertical: 8 },
});
