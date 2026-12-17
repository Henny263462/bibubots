import { uiFieldDefault, uiValueText, validateUiForm, type UiValue } from '@bibubots/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { motion, useColors } from '@/lib/theme';

import { Txt } from '../ui';
import type { LeafOf } from './basic';
import { ActionButton } from './buttons';
import { useUiActionState, useUiCard } from './context';
import { FormField } from './form-fields';

type Form = LeafOf<'form'>;

/** Submitted answer, read-only. */
function Submitted({ b, values }: { b: Form; values: Record<string, UiValue> }) {
  const c = useColors();
  const shown = b.fields.filter((f) => values[f.name] !== undefined);
  return (
    <View style={[styles.answer, { backgroundColor: c.surface }]}>
      {shown.length === 0 ? (
        <Txt variant="small" muted>
          Ohne Angaben gesendet
        </Txt>
      ) : (
        shown.map((f) => (
          <View key={f.name} style={styles.answerRow}>
            <Txt variant="small" muted style={{ maxWidth: '45%' }}>
              {f.label}
            </Txt>
            <Txt variant="small" weight="600" style={{ flex: 1, textAlign: 'right' }} selectable>
              {uiValueText(f, values[f.name]!)}
            </Txt>
          </View>
        ))
      )}
    </View>
  );
}

export function FormBlock({ b }: { b: Form }) {
  const c = useColors();
  const card = useUiCard();
  const s = useUiActionState(b.id);
  const reduced = useReducedMotion();
  const [values, setValues] = useState<Record<string, UiValue>>(() => {
    const init: Record<string, UiValue> = {};
    for (const f of b.fields) {
      const v = uiFieldDefault(f);
      // Number inputs edit text; validateUiForm turns it back into a number.
      init[f.name] = f.kind === 'number' && typeof v === 'number' ? String(v) : v;
    }
    return init;
  });
  const [error, setError] = useState<string | null>(null);

  if (s.chosen && card.response) return <Submitted b={b} values={card.response.values ?? {}} />;

  const disabled = s.locked || s.busy;
  const set = (name: string, v: UiValue) => {
    setError(null);
    setValues((prev) => ({ ...prev, [name]: v }));
  };

  async function submit() {
    const res = validateUiForm(b.fields, values);
    if (!res.ok) {
      haptic.warn();
      setError(res.error);
      return;
    }
    await s.run(res.values);
  }

  return (
    <View style={{ gap: 14 }}>
      {b.fields.map((f) => (
        <FormField key={f.name} f={f} value={values[f.name]} onChange={(v) => set(f.name, v)} disabled={disabled} />
      ))}
      {error ? (
        <Animated.View entering={reduced ? undefined : FadeIn.duration(motion.fast).easing(motion.ease)}>
          <Txt variant="small" color={c.danger}>
            {error}
          </Txt>
        </Animated.View>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <ActionButton id={b.id} label={b.submitLabel ?? 'Senden'} style="primary" onPress={() => void submit()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  answer: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  answerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
});
