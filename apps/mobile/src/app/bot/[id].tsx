import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AvatarEditor } from '@/components/avatar-editor';
import { BotAvatar } from '@/components/bot-avatar';
import { useAreaCounts } from '@/components/bot/areas';
import { BotAdvanced } from '@/components/bot/bot-advanced';
import { BotHero } from '@/components/bot/bot-hero';
import { useBotDraft } from '@/components/bot/use-bot-draft';
import { Glass } from '@/components/glass';
import { HarnessLogo } from '@/components/harness-logo';
import { Icon } from '@/components/icon';
import { openModelSheet } from '@/components/model-sheet';
import { Button, Empty, Header, InputRow, NavRow, Press, Row, RowIcon, Section, Txt } from '@/components/ui';
import { harnessLabel } from '@/lib/bots';
import { EFFORT_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

type Area = 'tasks' | 'memory' | 'routines' | 'skills' | 'screens';

/** Bot profile: overview first, then grouped settings; one save bar appears only while there are edits. */
export default function BotProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const bot = useApp((s) => s.bots[id]);
  const instance = useApp((s) => s.instance);
  const { draft, update, dirty, reset, save, saving } = useBotDraft(bot);
  const counts = useAreaCounts(id);
  const [lookOpen, setLookOpen] = useState(false);

  if (!bot || !draft) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Bot" />
        <Empty title="Bot nicht gefunden" />
      </View>
    );
  }

  const openArea = (area: Area) => {
    haptic.select();
    router.push({ pathname: '/bot/area', params: { id: bot.id, area } });
  };
  const layout = LinearTransition.duration(motion.base).easing(motion.ease);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={draft.name || bot.name} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + (dirty ? 110 : 48) }} keyboardShouldPersistTaps="handled">
        <BotHero bot={bot} name={draft.name} role={draft.role} appearance={draft.appearance} />

        <Section title="Übersicht">
          <NavRow first icon="list" title="Aufträge" detail={counts.tasks} onPress={() => openArea('tasks')} />
          <NavRow icon="brain" title="Gedächtnis" detail={counts.memory} onPress={() => openArea('memory')} />
          <NavRow icon="clock" title="Routinen" detail={counts.routines} onPress={() => openArea('routines')} />
          <NavRow icon="sparkles" title="Skills" detail={counts.skills} onPress={() => openArea('skills')} />
          <NavRow icon="image" title="Bildschirm" detail={counts.screens} onPress={() => openArea('screens')} />
        </Section>

        <Section title="Allgemein">
          <InputRow first label="Name" value={draft.name} onChangeText={(name) => update({ name })} maxLength={40} returnKeyType="done" />
          <InputRow label="Rolle" value={draft.role} onChangeText={(role) => update({ role })} placeholder="z. B. Postfach" maxLength={60} returnKeyType="done" />
          <InputRow label="Beschreibung" value={draft.description} onChangeText={(description) => update({ description })} placeholder="Was macht dieser Bot?" multiline maxLength={500} />
        </Section>

        <Section title="Verhalten">
          <Press onPress={() => router.push({ pathname: '/bot/instructions', params: { id: bot.id } })} style={styles.instructions} accessibilityRole="button" accessibilityLabel="Anweisungen bearbeiten">
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt>Anweisungen</Txt>
              <Txt variant="small" muted numberOfLines={2}>
                {bot.instructions.trim() || 'Noch keine – tippe, um festzulegen, wie der Bot arbeiten soll.'}
              </Txt>
            </View>
            <Icon name="chevron-right" size={18} color={c.muted} />
          </Press>
        </Section>

        <Section title="Aussehen">
          <Row
            first
            left={<BotAvatar appearance={draft.appearance} size={30} animated={false} />}
            title="Avatar anpassen"
            subtitle="Farbe, Form, Augen, Accessoire"
            right={<Icon name={lookOpen ? 'chevron-down' : 'chevron-right'} size={18} color={c.muted} />}
            onPress={() => {
              haptic.select();
              setLookOpen((o) => !o);
            }}
          />
          {lookOpen ? (
            <Animated.View layout={layout} entering={FadeInDown.duration(motion.base).easing(motion.ease)} style={[styles.look, { borderTopColor: c.line }]}>
              <AvatarEditor compact value={draft.appearance} onChange={(appearance) => update({ appearance })} />
            </Animated.View>
          ) : null}
        </Section>

        <Section title="Modell">
          <Row
            first
            left={
              <View style={[styles.logoTile, { backgroundColor: c.bg }]}>
                <HarnessLogo harnessId={bot.harness} size={18} />
              </View>
            }
            title={bot.model}
            subtitle={[harnessLabel(instance, bot.harness), bot.effort ? `Effort ${EFFORT_LABEL[bot.effort] ?? bot.effort}` : 'Effort Standard'].join(' · ')}
            chevron
            onPress={() => openModelSheet(bot.id)}
          />
        </Section>

        <BotAdvanced bot={bot} toolGroups={draft.toolGroups} onToolGroups={(toolGroups) => update({ toolGroups })} />
      </ScrollView>

      {dirty ? (
        <Animated.View entering={FadeInDown.duration(motion.base).easing(motion.ease)} exiting={FadeOut.duration(motion.fast)} style={[styles.saveWrap, { bottom: insets.bottom + space.sm }]}>
          <Glass style={styles.saveBar} interactive>
            <RowIcon name="settings" />
            <Txt weight="600" style={{ flex: 1 }}>
              Ungespeichert
            </Txt>
            <Button title="Verwerfen" kind="ghost" small onPress={reset} />
            <Button title="Speichern" small loading={saving} onPress={() => void save()} />
          </Glass>
        </Animated.View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  instructions: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12, minHeight: 64 },
  look: { padding: space.lg, borderTopWidth: StyleSheet.hairlineWidth },
  logoTile: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  saveWrap: { position: 'absolute', left: space.lg, right: space.lg },
  saveBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: 24, paddingLeft: 10, paddingRight: 6, height: 56, overflow: 'hidden' },
});
