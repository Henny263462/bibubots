import { randomAppearance } from '@bibubots/avatar';
import { BotAppearance, type BotInput, type BotTemplate, type ToolGroup } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { BotAvatar } from '@/components/bot-avatar';
import { ModelPicker, type ModelValue } from '@/components/model-picker';
import { Button, Field, Header, InputRow, Press, Section, Spinner, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { showToast, upsertBot, upsertConversation } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

export default function NewBotScreen() {
  const c = useColors();
  const templates = useQuery({ queryKey: qk.templates, queryFn: () => api().call('GET /api/bot-templates'), staleTime: 5 * 60_000 });
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [toolGroups, setToolGroups] = useState<ToolGroup[] | undefined>(undefined);
  const [appearance, setAppearance] = useState<BotAppearance>(() => randomAppearance(String(Date.now())));
  const [model, setModel] = useState<ModelValue>({});
  const [advanced, setAdvanced] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [creating, setCreating] = useState(false);

  function applyTemplate(t: BotTemplate | null) {
    haptic.select();
    setTemplateId(t?.id ?? null);
    setName(t?.name ?? '');
    setRole(t?.role ?? '');
    setDescription(t?.description ?? '');
    setInstructions(t?.instructions ?? '');
    setToolGroups(t?.toolGroups);
    setAppearance(t ? BotAppearance.parse(t.appearance) : randomAppearance(String(Date.now())));
  }

  async function draftFromText() {
    if (prompt.trim().length < 3) return;
    setDrafting(true);
    try {
      const d = await api().call('POST /api/bots/draft', { body: { description: prompt.trim() } });
      setTemplateId(d.templateId ?? null);
      setName(d.name);
      setRole(d.role ?? '');
      setDescription(d.description ?? '');
      setInstructions(d.instructions ?? '');
      setToolGroups(d.toolGroups);
      if (d.appearance) setAppearance(BotAppearance.parse({ ...appearance, ...d.appearance }));
      if (d.harness || d.model) setModel({ harness: d.harness, model: d.model, effort: d.effort });
      haptic.success();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setDrafting(false);
    }
  }

  async function create() {
    if (!name.trim()) return;
    setCreating(true);
    try {
      const body: BotInput = {
        name: name.trim(),
        role: role.trim(),
        description: description.trim(),
        instructions,
        appearance,
        harness: model.harness,
        model: model.model,
        effort: model.effort,
        toolGroups,
        templateId: templateId ?? undefined,
      };
      const res = await api().call('POST /api/bots', { body });
      upsertBot(res.bot);
      upsertConversation(res.conversation);
      haptic.success();
      router.dismiss();
      router.push({ pathname: '/chat/[id]', params: { id: res.conversation.id } });
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setCreating(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Neuer Bot" back={false} right={<Button title="Abbrechen" kind="ghost" small onPress={() => router.back()} />} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: space.sm }}>
          <Txt variant="label" muted>
            Beschreiben
          </Txt>
          <Field value={prompt} onChangeText={setPrompt} multiline style={{ minHeight: 80 }} placeholder="„Mach mir einen Bot, der meine Rechnungen sortiert …“" />
          <Button title="Entwurf erstellen" icon="sparkles" kind="secondary" loading={drafting} disabled={prompt.trim().length < 3} onPress={() => void draftFromText()} />
        </View>

        <View style={{ gap: space.sm }}>
          <Txt variant="label" muted>
            Oder eine Vorlage wählen
          </Txt>
          {templates.isLoading ? (
            <Spinner />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -space.lg }}>
              <View style={{ width: space.lg - 10 }} />
              {(templates.data ?? []).map((t) => (
                <TemplateCard key={t.id} title={t.name} subtitle={t.role} appearance={t.appearance} selected={templateId === t.id} onPress={() => applyTemplate(t)} />
              ))}
              <TemplateCard title="Leer" subtitle="Selbst gestalten" appearance={{ color: '#E9E9E9' }} selected={templateId === null && !!name} onPress={() => applyTemplate(null)} />
              <View style={{ width: space.lg - 10 }} />
            </ScrollView>
          )}
        </View>

        <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)} style={{ gap: space.lg }}>
          <Press
            onPress={() => {
              haptic.light();
              setAppearance(randomAppearance(`${Date.now()}`));
            }} style={{ alignSelf: 'center', alignItems: 'center', gap: 6 }} accessibilityLabel="Aussehen würfeln">
            <BotAvatar appearance={appearance} size={104} />
            <Txt variant="tiny" muted>
              Tippen zum Würfeln
            </Txt>
          </Press>
          <Section>
            <InputRow first label="Name" value={name} onChangeText={setName} placeholder="z. B. Postbote" maxLength={40} />
            <InputRow label="Rolle" value={role} onChangeText={setRole} placeholder="z. B. Postfach" maxLength={60} />
            <InputRow label="Beschreibung" value={description} onChangeText={setDescription} multiline maxLength={500} placeholder="Was soll der Bot für dich tun?" />
          </Section>
          <Press
            onPress={() => {
              haptic.select();
              setAdvanced((a) => !a);
            }}
            style={{ paddingVertical: 10, minHeight: 44 }}>
            <Txt weight="600">{advanced ? 'Weniger Optionen' : 'Anweisungen, Harness und Modell …'}</Txt>
          </Press>
          {advanced ? (
            <Animated.View entering={FadeIn.duration(motion.base).easing(motion.ease)} style={{ gap: space.lg }}>
              <Field label="Anweisungen" value={instructions} onChangeText={setInstructions} multiline style={{ minHeight: 160 }} placeholder="Wie soll der Bot arbeiten?" />
              <ModelPicker value={model} onChange={setModel} />
            </Animated.View>
          ) : null}
          <Button title="Bot erstellen" onPress={() => void create()} loading={creating} disabled={!name.trim()} />
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TemplateCard({ title, subtitle, appearance, selected, onPress }: { title: string; subtitle: string; appearance: Partial<BotAppearance>; selected: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press onPress={onPress} style={[styles.card, { borderColor: selected ? c.text : 'transparent', backgroundColor: c.surface }]} accessibilityState={{ selected }}>
      <BotAvatar appearance={appearance} size={56} animated={selected} />
      <Txt weight="600" numberOfLines={1}>
        {title}
      </Txt>
      <Txt variant="tiny" muted numberOfLines={1}>
        {subtitle}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { width: 112, borderRadius: 20, borderWidth: 1.5, alignItems: 'center', padding: 12, gap: 4 },
});
