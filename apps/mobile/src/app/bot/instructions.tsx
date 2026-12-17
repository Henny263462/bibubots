import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { patchBot } from '@/components/bot/use-bot-draft';
import { Button, IconButton, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

/** Full-screen editor for a bot's instructions (plain, readable text – not monospace). Saves directly. */
export default function InstructionsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const bot = useApp((s) => s.bots[id]);
  const [text, setText] = useState(bot?.instructions ?? '');
  const [saving, setSaving] = useState(false);
  const dirty = !!bot && text !== bot.instructions;

  async function save() {
    if (!bot || !dirty) return;
    setSaving(true);
    const ok = await patchBot(bot, { instructions: text }, () => 'Anweisungen gespeichert');
    setSaving(false);
    if (ok) router.back();
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.bar, { borderBottomColor: c.line, paddingTop: Math.max(insets.top, space.sm) }]}>
        <IconButton
          name="x"
          label="Schließen"
          onPress={() => {
            haptic.select();
            router.back();
          }}
        />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt weight="600">Anweisungen</Txt>
          {bot ? (
            <Txt variant="tiny" muted>
              {bot.name}
            </Txt>
          ) : null}
        </View>
        <Button title="Sichern" small disabled={!dirty} loading={saving} onPress={() => void save()} />
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoFocus
        placeholder="Wie soll der Bot arbeiten? Was darf er, was nicht? Worauf soll er achten?"
        placeholderTextColor={c.muted}
        selectionColor={c.text}
        style={[styles.input, { color: c.text, paddingBottom: insets.bottom + space.xl }]}
        textAlignVertical="top"
        accessibilityLabel="Anweisungen"
      />
      <Txt variant="tiny" muted style={styles.hint}>
        Wenn der Bot seine Anweisungen selbst ändern will, fragt er dich vorher.
      </Txt>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, fontSize: 17, lineHeight: 25, paddingHorizontal: space.lg, paddingTop: space.lg },
  hint: { paddingHorizontal: space.lg, paddingVertical: space.sm },
});
