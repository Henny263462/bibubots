import { BotAppearance, ToolGroup, type Bot, type RouteBody } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, Switch, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { AvatarEditor } from '@/components/avatar-editor';
import { BotAvatar } from '@/components/bot-avatar';
import { Icon } from '@/components/icon';
import { ModelPicker, type ModelValue } from '@/components/model-picker';
import { Button, Chip, Empty, Field, Header, IconButton, Row, Section, Spinner, ToggleRow, Txt } from '@/components/ui';
import { avatarState, harnessLabel, statusText } from '@/lib/bots';
import { cronLabel, duration, EFFORT_LABEL, listTime, TASK_STATUS_LABEL, TOOL_GROUP_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk, queryClient } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { showToast, upsertBot, upsertRoutine, useApp } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

type Tab = 'profile' | 'model' | 'look' | 'tasks' | 'memory' | 'routines';
const TABS: { value: Tab; label: string }[] = [
  { value: 'profile', label: 'Profil' },
  { value: 'model', label: 'Modell & Werkzeuge' },
  { value: 'look', label: 'Aussehen' },
  { value: 'tasks', label: 'Aufträge' },
  { value: 'memory', label: 'Gedächtnis' },
  { value: 'routines', label: 'Routinen' },
];

interface Draft {
  name: string;
  role: string;
  description: string;
  instructions: string;
  harness: string;
  model: string;
  effort?: Bot['effort'];
  toolGroups: ToolGroup[];
  appearance: BotAppearance;
}

const draftOf = (b: Bot): Draft => ({
  name: b.name,
  role: b.role,
  description: b.description,
  instructions: b.instructions,
  harness: b.harness,
  model: b.model,
  effort: b.effort,
  toolGroups: [...b.toolGroups],
  appearance: BotAppearance.parse(b.appearance),
});

type BotPatch = RouteBody<'PATCH /api/bots/:id'>;

function diff(bot: Bot, d: Draft): BotPatch {
  const out: BotPatch = {};
  const base = draftOf(bot);
  if (d.name.trim() !== base.name) out.name = d.name.trim();
  if (d.role !== base.role) out.role = d.role;
  if (d.description !== base.description) out.description = d.description;
  if (d.instructions !== base.instructions) out.instructions = d.instructions;
  if (d.harness !== base.harness) out.harness = d.harness;
  if (d.model !== base.model) out.model = d.model;
  if (d.effort !== base.effort) out.effort = d.effort ?? null; // null = harness default
  if ([...d.toolGroups].sort().join() !== [...base.toolGroups].sort().join()) out.toolGroups = d.toolGroups;
  if (JSON.stringify(d.appearance) !== JSON.stringify(base.appearance)) out.appearance = d.appearance;
  return out;
}

export default function BotProfileScreen() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const c = useColors();
  const bot = useApp((s) => s.bots[id]);
  const instance = useApp((s) => s.instance);
  const conversation = useApp((s) => Object.values(s.conversations).find((x) => x.kind === 'direct' && x.botId === id));
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initialTab) ? (initialTab as Tab) : 'profile');
  const [draft, setDraft] = useState<Draft | null>(bot ? draftOf(bot) : null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Adopt server changes when there are no local edits.
    if (bot && (!draft || Object.keys(diff(bot, draft)).length === 0)) setDraft(draftOf(bot));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot]);

  const changes = useMemo(() => (bot && draft ? diff(bot, draft) : {}), [bot, draft]);
  const dirty = Object.keys(changes).length > 0;

  if (!bot || !draft) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Bot" />
        <Empty title="Bot nicht gefunden" />
      </View>
    );
  }

  const update = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  async function save() {
    if (!bot || !dirty) return;
    if (changes.name !== undefined && !changes.name) return showToast('warning', 'Der Name darf nicht leer sein.');
    setSaving(true);
    try {
      const updated = await api().call('PATCH /api/bots/:id', { params: { id: bot.id }, body: changes });
      upsertBot(updated);
      setDraft(draftOf(updated));
      haptic.success();
      showToast('success', 'Gespeichert');
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    if (!bot) return;
    Alert.alert(`${bot.name} löschen?`, 'Der Bot, sein Chat, Gedächtnis und Routinen werden entfernt.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          try {
            await api().call('DELETE /api/bots/:id', { params: { id: bot.id } });
            router.dismissTo('/');
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  const modelValue: ModelValue = { harness: draft.harness, model: draft.model, effort: draft.effort };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header
        title={bot.name}
        right={
          dirty ? (
            <Animated.View entering={FadeIn.duration(motion.fast)} exiting={FadeOut.duration(motion.fast)} style={{ flexDirection: 'row', gap: 4 }}>
              <Button title="Verwerfen" kind="ghost" small onPress={() => setDraft(draftOf(bot))} />
              <Button title="Speichern" small loading={saving} onPress={() => void save()} />
            </Animated.View>
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', paddingTop: space.xl, paddingBottom: space.lg, gap: 6 }}>
          <BotAvatar appearance={draft.appearance} state={avatarState(bot)} size={128} />
          <Txt variant="title" style={{ marginTop: space.sm }}>
            {draft.name || bot.name}
          </Txt>
          <Txt variant="small" muted>
            {[draft.role, statusText(bot)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}
          </Txt>
          <Txt variant="tiny" muted>
            {harnessLabel(instance, bot.harness)} · {bot.model}
            {bot.effort ? ` · ${EFFORT_LABEL[bot.effort]}` : ''}
          </Txt>
          {conversation ? (
            <Button title="Chat öffnen" icon="chat" small kind="secondary" style={{ marginTop: space.sm }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: conversation.id } })} />
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          {TABS.map((t) => (
            <Chip key={t.value} label={t.label} selected={tab === t.value} onPress={() => setTab(t.value)} />
          ))}
        </ScrollView>

        <Animated.View key={tab} entering={FadeIn.duration(motion.base)} layout={LinearTransition.duration(motion.base)} style={{ paddingHorizontal: space.lg }}>
          {tab === 'profile' ? (
            <View style={{ gap: space.lg }}>
              <Field label="Name" value={draft.name} onChangeText={(name) => update({ name })} maxLength={40} />
              <Field label="Rolle" value={draft.role} onChangeText={(role) => update({ role })} placeholder="z. B. Postfach" maxLength={60} />
              <Field label="Beschreibung" value={draft.description} onChangeText={(description) => update({ description })} multiline maxLength={500} placeholder="Was macht dieser Bot?" />
              <Field
                label="Anweisungen"
                value={draft.instructions}
                onChangeText={(instructions) => update({ instructions })}
                multiline
                style={{ minHeight: 180 }}
                placeholder="Wie soll der Bot arbeiten? Was darf er, was nicht?"
                hint="Wenn der Bot seine Anweisungen selbst ändern will, fragt er dich vorher."
              />
              <Button title="Bot löschen" kind="danger" icon="trash" onPress={remove} style={{ marginTop: space.lg }} />
            </View>
          ) : null}

          {tab === 'model' ? (
            <View style={{ gap: space.xl }}>
              <ModelPicker value={modelValue} onChange={(v) => update({ harness: v.harness ?? draft.harness, model: v.model ?? '', effort: v.effort })} />
              <Section title="Werkzeuge" footer="Kritische Aktionen (Senden, Löschen, Bezahlen …) fragen immer erst nach.">
                {ToolGroup.options.map((g, i) => (
                  <ToggleRow
                    key={g}
                    first={i === 0}
                    title={TOOL_GROUP_LABEL[g]?.label ?? g}
                    subtitle={TOOL_GROUP_LABEL[g]?.hint}
                    value={draft.toolGroups.includes(g)}
                    onChange={(on) => update({ toolGroups: on ? [...draft.toolGroups, g] : draft.toolGroups.filter((x) => x !== g) })}
                  />
                ))}
              </Section>
            </View>
          ) : null}

          {tab === 'look' ? <AvatarEditor value={draft.appearance} onChange={(appearance) => update({ appearance })} /> : null}
          {tab === 'tasks' ? <TasksList botId={bot.id} /> : null}
          {tab === 'memory' ? <MemoryList botId={bot.id} /> : null}
          {tab === 'routines' ? <RoutinesList botId={bot.id} /> : null}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TasksList({ botId }: { botId: string }) {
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

function MemoryList({ botId }: { botId: string }) {
  const c = useColors();
  const [text, setText] = useState('');
  const q = useQuery({ queryKey: qk.memories(botId), queryFn: () => api().call('GET /api/memories', { query: { botId } }) });
  async function add() {
    if (!text.trim()) return;
    try {
      await api().call('POST /api/memories', { body: { botId, content: text.trim(), tags: [] } });
      setText('');
      void q.refetch();
    } catch (e) {
      showToast('error', errorText(e));
    }
  }
  function remove(id: string) {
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
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field value={text} onChangeText={setText} placeholder="Etwas, das sich der Bot merken soll …" onSubmitEditing={() => void add()} returnKeyType="done" />
        </View>
        <IconButton name="plus" label="Erinnerung hinzufügen" filled size={48} onPress={() => void add()} disabled={!text.trim()} />
      </View>
      {q.isLoading ? (
        <Spinner />
      ) : !q.data?.length ? (
        <Empty title="Noch nichts gemerkt" text="Der Bot legt hier selbst Erinnerungen an. Du kannst sie ansehen und löschen." />
      ) : (
        <Section>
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

function RoutinesList({ botId }: { botId: string }) {
  const c = useColors();
  const live = useApp((s) => s.routines);
  const q = useQuery({ queryKey: qk.routines(botId), queryFn: () => api().call('GET /api/routines', { query: { botId } }) });
  const list = (q.data ?? []).map((r) => live[r.id] ?? r);

  async function toggle(id: string, enabled: boolean) {
    try {
      upsertRoutine(await api().call('PATCH /api/routines/:id', { params: { id }, body: { enabled } }));
      haptic.select();
    } catch (e) {
      showToast('error', errorText(e));
    }
  }
  async function run(id: string) {
    try {
      await api().call('POST /api/routines/:id/run', { params: { id } });
      showToast('success', 'Routine gestartet');
    } catch (e) {
      showToast('error', errorText(e));
    }
  }
  function remove(id: string, name: string) {
    Alert.alert(`„${name}“ löschen?`, undefined, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          try {
            await api().call('DELETE /api/routines/:id', { params: { id } });
            void queryClient.invalidateQueries({ queryKey: qk.routines(botId) });
          } catch (e) {
            showToast('error', errorText(e));
          }
        },
      },
    ]);
  }

  if (q.isLoading) return <Spinner />;
  if (!list.length) return <Empty title="Keine Routinen" text="Bitte den Bot im Chat, z. B. jeden Morgen eine Zusammenfassung zu schicken." />;
  return (
    <View style={{ gap: space.md }}>
      {list.map((r) => (
        <View key={r.id} style={{ borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: space.lg, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="clock" size={18} color={c.text} />
            <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>
              {r.name}
            </Txt>
            <Switch value={r.enabled} onValueChange={(v) => void toggle(r.id, v)} trackColor={{ true: c.accent, false: c.surface2 }} thumbColor={r.enabled ? c.onAccent : '#FFFFFF'} ios_backgroundColor={c.surface2} />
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
            <Button title="Löschen" kind="ghost" small onPress={() => remove(r.id, r.name)} />
          </View>
        </View>
      ))}
    </View>
  );
}
