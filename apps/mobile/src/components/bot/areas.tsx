import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { harnessLabel } from '@/lib/bots';
import { duration, listTime, TASK_STATUS_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk, queryClient } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { Icon } from '../icon';
import { Empty, IconButton, InputRow, Row, Section, Spinner } from '../ui';

/** Counts for the profile's navigation rows (cached; the area screens reuse the same queries). */
export function useAreaCounts(botId: string) {
  const tasks = useQuery({ queryKey: qk.tasks(botId), queryFn: () => api().call('GET /api/tasks', { query: { botId, status: 'all' } }) });
  const memories = useQuery({ queryKey: qk.memories(botId), queryFn: () => api().call('GET /api/memories', { query: { botId } }) });
  const routines = useQuery({ queryKey: qk.routines(botId), queryFn: () => api().call('GET /api/routines', { query: { botId } }) });
  const skills = useQuery({ queryKey: qk.skills(botId), queryFn: () => api().call('GET /api/skills', { query: { botId } }) });
  const screens = useQuery({ queryKey: qk.screens(botId), queryFn: () => api().call('GET /api/bots/:id/screens', { params: { id: botId } }) });
  const n = (x: { data?: unknown[] }) => (x.data ? String(x.data.length) : undefined);
  const running = tasks.data?.filter((t) => t.status === 'running' || t.status === 'queued' || t.status === 'waiting').length ?? 0;
  return {
    tasks: tasks.data ? (running ? `${running} laufen` : n(tasks)) : undefined,
    memory: n(memories),
    routines: n(routines),
    skills: n(skills),
    screens: n(screens),
  };
}

export function TasksList({ botId }: { botId: string }) {
  const c = useColors();
  const instance = useApp((s) => s.instance);
  const q = useQuery({ queryKey: qk.tasks(botId), queryFn: () => api().call('GET /api/tasks', { query: { botId, status: 'all' } }) });
  if (q.isLoading) return <Spinner />;
  const list = [...(q.data ?? [])].sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  if (!list.length) return <Empty title="Keine Aufträge" text="Längere Arbeit startet der Bot als eigenen Auftrag." />;
  return (
    <Section>
      {list.map((t, i) => (
        <Row
          key={t.id}
          first={i === 0}
          title={t.title}
          subtitle={[TASK_STATUS_LABEL[t.status], harnessLabel(instance, t.harness), duration(t.startedAt ?? t.createdAt, t.endedAt), listTime(t.createdAt)].filter(Boolean).join(' · ')}
          left={<Icon name={t.status === 'done' ? 'check' : t.status === 'error' ? 'alert' : t.status === 'cancelled' ? 'ban' : 'clock'} size={18} color={t.status === 'error' ? c.danger : c.text} />}
          chevron
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
        />
      ))}
    </Section>
  );
}

export function MemoryList({ botId }: { botId: string }) {
  const c = useColors();
  const [text, setText] = useState('');
  const q = useQuery({ queryKey: qk.memories(botId), queryFn: () => api().call('GET /api/memories', { query: { botId } }) });
  async function add() {
    if (!text.trim()) return;
    try {
      await api().call('POST /api/memories', { body: { botId, content: text.trim(), tags: [] } });
      setText('');
      haptic.success();
      void q.refetch();
    } catch (e) {
      showToast('error', errorText(e));
    }
  }
  function remove(id: string) {
    haptic.warn();
    Alert.alert('Erinnerung löschen?', undefined, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          try {
            await api().call('DELETE /api/memories/:id', { params: { id } });
            void queryClient.invalidateQueries({ queryKey: qk.memories(botId) });
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }
  return (
    <View style={{ gap: space.sm }}>
      <Section title="Neue Erinnerung">
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.sm }}>
          <View style={{ flex: 1 }}>
            <InputRow first label="Was soll sich der Bot merken?" value={text} onChangeText={setText} placeholder="z. B. Ich trinke Kaffee schwarz" onSubmitEditing={() => void add()} returnKeyType="done" />
          </View>
          <IconButton name="plus" label="Erinnerung hinzufügen" filled size={36} onPress={() => void add()} disabled={!text.trim()} />
        </View>
      </Section>
      {q.isLoading ? (
        <Spinner />
      ) : !q.data?.length ? (
        <Empty title="Noch nichts gemerkt" text="Der Bot legt hier selbst Erinnerungen an. Du kannst sie ansehen und löschen." />
      ) : (
        <Section title="Gemerkt">
          {q.data.map((m, i) => (
            <Row
              key={m.id}
              first={i === 0}
              title={m.content}
              subtitle={[m.tags.map((t) => `#${t}`).join(' '), listTime(m.updatedAt)].filter(Boolean).join(' · ')}
              right={<IconButton name="trash" label="Löschen" size={36} color={c.muted} onPress={() => remove(m.id)} />}
            />
          ))}
        </Section>
      )}
    </View>
  );
}
