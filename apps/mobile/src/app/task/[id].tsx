import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotAvatar } from '@/components/bot-avatar';
import { Icon } from '@/components/icon';
import { MessageView } from '@/components/message';
import { TypingDots, useNow } from '@/components/parts';
import { Button, Empty, Header, Press, Spinner, Txt } from '@/components/ui';
import { harnessLabel } from '@/lib/bots';
import { duration, EFFORT_LABEL, TASK_STATUS_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { setTaskMessages, showToast, upsertTask, useApp } from '@/lib/store';
import { radius, space, useColors } from '@/lib/theme';

/** Transcript of a task (Auftrag): its own harness run with live messages. */
export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const task = useApp((s) => s.tasks[id]);
  const messages = useApp((s) => s.taskMessages[id]);
  const bot = useApp((s) => (task ? s.bots[task.botId] : undefined));
  const instance = useApp((s) => s.instance);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const q = useQuery({
    queryKey: qk.task(id),
    queryFn: async () => {
      const r = await api().call('GET /api/tasks/:id', { params: { id } });
      upsertTask(r.task);
      setTaskMessages(id, r.messages);
      return r;
    },
  });
  useEffect(() => {
    if (q.error) showToast('error', errorText(q.error));
  }, [q.error]);

  const active = task?.status === 'running' || task?.status === 'queued' || task?.status === 'waiting';
  useNow(10_000, !!active);
  const data = useMemo(() => [...(messages ?? [])].reverse(), [messages]);

  async function cancel() {
    Alert.alert('Auftrag abbrechen?', 'Der Bot bekommt Bescheid, dass der Auftrag abgebrochen wurde.', [
      { text: 'Weiterlaufen lassen', style: 'cancel' },
      {
        text: 'Abbrechen',
        style: 'destructive',
        onPress: async () => {
          try {
            upsertTask(await api().call('POST /api/tasks/:id/cancel', { params: { id } }));
            haptic.warn();
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  async function sendMessage() {
    if (!text.trim()) return;
    setSending(true);
    try {
      await api().call('POST /api/tasks/:id/message', { params: { id }, body: { text: text.trim() } });
      setText('');
      haptic.light();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setSending(false);
    }
  }

  if (!task) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Auftrag" />
        {q.isLoading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Spinner />
          </View>
        ) : (
          <Empty title="Auftrag nicht gefunden" />
        )}
      </View>
    );
  }

  const meta = [TASK_STATUS_LABEL[task.status], harnessLabel(instance, task.harness), task.model, task.effort ? EFFORT_LABEL[task.effort] : null, duration(task.startedAt ?? task.createdAt, task.endedAt)].filter(Boolean).join(' · ');

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={task.title} subtitle={meta} right={active ? <Button title="Abbrechen" kind="ghost" small onPress={cancel} /> : undefined} />
      <FlatList
        inverted
        data={data}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <MessageView message={item} />}
        contentContainerStyle={{ paddingVertical: space.sm }}
        ListHeaderComponent={
          active ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.lg, paddingVertical: 6 }}>
              <BotAvatar appearance={bot?.appearance} state="working" size={26} />
              <TypingDots />
            </View>
          ) : task.result ? (
            <View style={[styles.result, { borderColor: c.line, backgroundColor: c.surface }]}>
              <Txt variant="label" muted>
                Ergebnis
              </Txt>
              <Txt>{task.result}</Txt>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          <View style={[styles.prompt, { borderColor: c.line }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <BotAvatar appearance={bot?.appearance} size={24} animated={false} />
              <Txt variant="small" weight="600">
                {bot?.name ?? 'Bot'} hat den Auftrag gestartet
              </Txt>
            </View>
            <Txt variant="small" muted>
              {task.prompt}
            </Txt>
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Spinner /> : undefined}
      />
      {active ? (
        <View style={[styles.inputRow, { paddingBottom: insets.bottom + space.sm, borderTopColor: c.line }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Hinweis an den Auftrag …"
            placeholderTextColor={c.muted}
            selectionColor={c.text}
            style={[styles.input, { backgroundColor: c.surface, color: c.text, borderColor: c.line }]}
            returnKeyType="send"
            onSubmitEditing={() => void sendMessage()}
          />
          <Press onPress={() => void sendMessage()} disabled={!text.trim() || sending} style={[styles.send, { backgroundColor: text.trim() ? c.accent : c.surface2 }]} accessibilityLabel="Senden">
            <Icon name="arrow-up" size={20} strokeWidth={2.2} color={text.trim() ? c.onAccent : c.muted} />
          </Press>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  result: { marginHorizontal: space.lg, marginVertical: space.sm, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.lg, gap: 6 },
  prompt: { marginHorizontal: space.lg, marginBottom: space.md, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.lg, gap: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.md, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 16, fontSize: 16 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
