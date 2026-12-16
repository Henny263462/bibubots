import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { BotAvatar } from '@/components/bot-avatar';
import { Icon } from '@/components/icon';
import { Button, Empty, Field, Header, Row, Section, Segmented, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertConversation, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

export default function NewGroupScreen() {
  const c = useColors();
  const botsMap = useApp((s) => s.bots);
  const bots = useMemo(() => Object.values(botsMap).filter((b) => !b.archivedAt).sort((a, b) => a.name.localeCompare(b.name, 'de')), [botsMap]);
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [wakeMode, setWakeMode] = useState<'mention' | 'all'>('mention');
  const [busy, setBusy] = useState(false);

  function toggle(id: string) {
    haptic.select();
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 12 ? s : [...s, id]));
  }

  async function create() {
    setBusy(true);
    try {
      const conv = await api().call('POST /api/conversations', { body: { title: title.trim(), botIds: selected, wakeMode } });
      upsertConversation(conv);
      haptic.success();
      router.dismiss();
      router.push({ pathname: '/chat/[id]', params: { id: conv.id } });
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Neue Gruppe" back={false} right={<Button title="Abbrechen" kind="ghost" small onPress={() => router.back()} />} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Field label="Name der Gruppe" value={title} onChangeText={setTitle} placeholder="z. B. Büro" maxLength={80} />
        <View style={{ gap: space.sm }}>
          <Txt variant="label" muted>
            Wann antworten Bots?
          </Txt>
          <Segmented
            value={wakeMode}
            onChange={setWakeMode}
            options={[
              { value: 'mention', label: 'Bei @Erwähnung' },
              { value: 'all', label: 'Alle lesen alles' },
            ]}
          />
        </View>
        {bots.length === 0 ? (
          <Empty title="Noch keine Bots" text="Erstelle zuerst Bots, dann kannst du sie in einer Gruppe zusammenbringen." />
        ) : (
          <Section title={`Bots auswählen (${selected.length})`} footer="2 bis 6 Bots funktionieren am besten.">
            {bots.map((b, i) => {
              const on = selected.includes(b.id);
              return (
                <Row
                  key={b.id}
                  first={i === 0}
                  title={b.name}
                  subtitle={b.role || b.description}
                  onPress={() => toggle(b.id)}
                  left={<BotAvatar appearance={b.appearance} size={36} animated={false} />}
                  right={
                    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: on ? c.text : c.line, backgroundColor: on ? c.text : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {on ? <Icon name="check" size={14} strokeWidth={2.5} color={c.onAccent} /> : null}
                    </View>
                  }
                />
              );
            })}
          </Section>
        )}
        <Button title="Gruppe erstellen" onPress={() => void create()} loading={busy} disabled={!title.trim() || selected.length < 1} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
