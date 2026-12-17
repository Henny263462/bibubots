import type { RouteBody } from '@bibubots/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { BotAvatar, GroupAvatar } from '@/components/bot-avatar';
import { Button, Empty, Field, Header, Row, Section, Segmented, ToggleRow, Txt } from '@/components/ui';
import { conversationBots } from '@/lib/bots';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertConversation, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const conv = useApp((s) => s.conversations[id]);
  const bots = useApp((s) => s.bots);
  const members = useMemo(() => conversationBots(conv, bots), [conv, bots]);
  const others = useMemo(() => Object.values(bots).filter((b) => !members.some((m) => m.id === b.id) && !b.archivedAt), [bots, members]);
  const [title, setTitle] = useState(conv?.title ?? '');

  if (!conv) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Gruppe" />
        <Empty title="Gruppe nicht gefunden" />
      </View>
    );
  }

  async function patch(body: RouteBody<'PATCH /api/conversations/:id'>) {
    try {
      upsertConversation(await api().call('PATCH /api/conversations/:id', { params: { id }, body }));
      haptic.success();
    } catch (e) {
      showToast('error', errorText(e));
    }
  }

  function remove() {
    Alert.alert('Gruppe löschen?', 'Der Verlauf dieser Gruppe wird gelöscht. Die Bots bleiben erhalten.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          haptic.warn();
          try {
            await api().call('DELETE /api/conversations/:id', { params: { id } });
            router.dismissTo('/');
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  const memberIds = members.map((m) => m.id);
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={conv.title} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: space.md }}>
          <GroupAvatar appearances={members.slice(0, 2).map((b) => b.appearance)} size={96} />
          <Txt variant="title">{conv.title}</Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Name" value={title} onChangeText={setTitle} maxLength={80} />
          </View>
          {title.trim() && title.trim() !== conv.title ? <Button title="Speichern" small onPress={() => void patch({ title: title.trim() })} style={{ marginBottom: 6 }} /> : null}
        </View>
        <View style={{ gap: space.sm }}>
          <Txt variant="label" muted>
            Wann antworten Bots?
          </Txt>
          <Segmented
            value={conv.settings.wakeMode}
            onChange={(wakeMode) => void patch({ settings: { wakeMode } })}
            options={[
              { value: 'mention', label: 'Bei @Erwähnung' },
              { value: 'all', label: 'Alle lesen alles' },
            ]}
          />
        </View>
        <Section>
          <ToggleRow first title="Stummschalten" subtitle="Keine Push-Benachrichtigungen aus dieser Gruppe" value={conv.settings.muted} onChange={(muted) => void patch({ settings: { muted } })} />
        </Section>
        <Section title="Mitglieder">
          {members.map((b, i) => (
            <Row
              key={b.id}
              first={i === 0}
              title={b.name}
              subtitle={b.role}
              left={<BotAvatar appearance={b.appearance} size={36} animated={false} />}
              onPress={() => router.push({ pathname: '/bot/[id]', params: { id: b.id } })}
              right={members.length > 1 ? <Button title="Entfernen" kind="ghost" small onPress={() => void patch({ botIds: memberIds.filter((x) => x !== b.id) })} /> : undefined}
            />
          ))}
        </Section>
        {others.length ? (
          <Section title="Hinzufügen">
            {others.map((b, i) => (
              <Row key={b.id} first={i === 0} title={b.name} subtitle={b.role} left={<BotAvatar appearance={b.appearance} size={36} animated={false} />} right={<Button title="Hinzufügen" kind="secondary" small onPress={() => void patch({ botIds: [...memberIds, b.id] })} />} />
            ))}
          </Section>
        ) : null}
        <Button title="Gruppe löschen" kind="danger" icon="trash" onPress={remove} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

