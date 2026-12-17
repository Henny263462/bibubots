import type { Screen } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { Alert, StyleSheet, View } from 'react-native';

import { cronLabel, listTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk, queryClient } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { showToast, upsertRoutine, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { Button, Empty, Row, RowIcon, Section, Spinner, Toggle, Txt } from '../ui';

function confirmDelete(title: string, run: () => Promise<void>) {
  haptic.warn();
  Alert.alert(title, undefined, [
    { text: 'Abbrechen', style: 'cancel' },
    {
      text: 'Löschen',
      style: 'destructive',
      onPress: () => {
        run().catch((e: unknown) => showToast('error', errorText(e)));
      },
    },
  ]);
}

export function RoutinesList({ botId }: { botId: string }) {
  const c = useColors();
  const live = useApp((s) => s.routines);
  const q = useQuery({ queryKey: qk.routines(botId), queryFn: () => api().call('GET /api/routines', { query: { botId } }) });
  const list = (q.data ?? []).map((r) => live[r.id] ?? r);

  async function toggle(id: string, enabled: boolean) {
    try {
      upsertRoutine(await api().call('PATCH /api/routines/:id', { params: { id }, body: { enabled } }));
    } catch (e) {
      showToast('error', errorText(e));
    }
  }
  async function run(id: string) {
    try {
      await api().call('POST /api/routines/:id/run', { params: { id } });
      haptic.success();
      showToast('success', 'Routine gestartet');
    } catch (e) {
      showToast('error', errorText(e));
    }
  }

  if (q.isLoading) return <Spinner />;
  if (!list.length) return <Empty title="Keine Routinen" text="Bitte den Bot im Chat, z. B. jeden Morgen eine Zusammenfassung zu schicken." />;
  return (
    <View>
      {list.map((r) => (
        <Section key={r.id}>
          <View style={styles.card}>
            <View style={styles.head}>
              <RowIcon name="clock" bg={c.bg} />
              <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>
                {r.name}
              </Txt>
              <Toggle value={r.enabled} onChange={(v) => void toggle(r.id, v)} />
            </View>
            <Txt variant="small" muted>
              {cronLabel(r.cron)}
              {r.nextRunAt ? ` · nächste ${listTime(r.nextRunAt)}` : ''}
            </Txt>
            <Txt variant="small" numberOfLines={3}>
              {r.prompt}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Button title="Jetzt ausführen" icon="play" kind="secondary" small onPress={() => void run(r.id)} />
              <Button
                title="Löschen"
                kind="ghost"
                small
                onPress={() =>
                  confirmDelete(`„${r.name}“ löschen?`, async () => {
                    await api().call('DELETE /api/routines/:id', { params: { id: r.id } });
                    void queryClient.invalidateQueries({ queryKey: qk.routines(botId) });
                  })
                }
              />
            </View>
          </View>
        </Section>
      ))}
    </View>
  );
}

export function SkillsList({ botId }: { botId: string }) {
  const q = useQuery({ queryKey: qk.skills(botId), queryFn: () => api().call('GET /api/skills', { query: { botId } }) });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.length) return <Empty title="Keine Skills" text="Skills sind Anleitungen, die sich der Bot für wiederkehrende Aufgaben selbst schreibt." />;
  return (
    <Section footer="Der Bot legt Skills selbst an und nutzt sie, wenn sie passen.">
      {q.data.map((s, i) => (
        <Row
          key={s.id}
          first={i === 0}
          left={<RowIcon name="sparkles" />}
          title={s.name}
          subtitle={s.description}
          right={
            <Button
              title="Löschen"
              kind="ghost"
              small
              onPress={() =>
                confirmDelete(`Skill „${s.name}“ löschen?`, async () => {
                  await api().call('DELETE /api/skills/:id', { params: { id: s.id } });
                  void queryClient.invalidateQueries({ queryKey: qk.skills(botId) });
                })
              }
            />
          }
        />
      ))}
    </Section>
  );
}

const HOLDER: Record<Screen['holder']['kind'], string> = { none: 'Frei', session: 'Bot arbeitet darauf', task: 'Ein Auftrag nutzt ihn', human: 'Du hast übernommen' };

export function ScreensList({ botId }: { botId: string }) {
  const q = useQuery({ queryKey: qk.screens(botId), queryFn: () => api().call('GET /api/bots/:id/screens', { params: { id: botId } }) });
  const live = useApp((s) => s.screens);
  if (q.isLoading) return <Spinner />;
  const list = (q.data ?? []).map((s) => live[s.id] ?? s);
  if (!list.length) return <Empty title="Kein Bildschirm" text="Sobald der Bot einen Browser oder ein Programm braucht, bekommt er hier einen Bildschirm." />;
  return (
    <Section footer="Live-Ansicht und Übernehmen gibt es in der Web-App.">
      {list.map((s, i) => (
        <Row
          key={s.id}
          first={i === 0}
          left={<RowIcon name="image" />}
          title={s.kind === 'main' ? 'Hauptbildschirm' : `Bildschirm ${s.display}`}
          subtitle={[HOLDER[s.holder.kind], s.holder.reason, s.queue.length ? `${s.queue.length} warten` : ''].filter(Boolean).join(' · ')}
        />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.lg, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
