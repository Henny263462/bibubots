import type { Bot, Effort, ModelInfo, RouteBody } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { EFFORT_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api, errorText } from '@/lib/session';
import { showToast, upsertBot, useApp } from '@/lib/store';
import { motion, space, useColors, useScheme } from '@/lib/theme';

import { HarnessLogo } from './harness-logo';
import { Icon } from './icon';
import { Press, Segmented, Spinner, Txt } from './ui';

const useModelSheet = create<{ botId: string | null }>(() => ({ botId: null }));

/** Opens the model sheet for a bot (provider → model → effort); changes apply at once. */
export function openModelSheet(botId: string) {
  haptic.light();
  useModelSheet.setState({ botId });
}

type BotPatch = RouteBody<'PATCH /api/bots/:id'>;

/** Applies a model change to the bot right away (no save step) with haptic + toast. */
export async function patchBotModel(bot: Bot, body: BotPatch, done: string) {
  try {
    upsertBot(await api().call('PATCH /api/bots/:id', { params: { id: bot.id }, body }));
    haptic.success();
    showToast('success', done);
  } catch (e) {
    haptic.warn();
    showToast('error', errorText(e));
  }
}

/** Mounted once in the root layout. */
export function ModelSheetHost() {
  const botId = useModelSheet((s) => s.botId);
  const bot = useApp((s) => (botId ? s.bots[botId] : undefined));
  if (!bot) return null;
  return <ModelSheet key={bot.id} bot={bot} />;
}

/** iOS-style inset grouped list: one rounded card, hairline separators inset past the leading element. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  const c = useColors();
  const dark = useScheme() === 'dark';
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="tiny" weight="600" muted style={styles.groupLabel}>
        {label.toUpperCase()}
      </Txt>
      <View style={[styles.card, { backgroundColor: dark ? c.surface2 : c.bg }]}>{children}</View>
    </View>
  );
}

function Row({ first, inset, selected, onPress, left, title, subtitle, label }: { first: boolean; inset: number; selected: boolean; onPress: () => void; left?: ReactNode; title: string; subtitle?: string; label: string }) {
  const c = useColors();
  return (
    <Press onPress={onPress} style={styles.row} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={label}>
      {first ? null : <View style={[styles.sep, { left: inset, backgroundColor: c.line }]} />}
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight={selected ? '600' : undefined} numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="tiny" muted numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {selected ? <Icon name="check" size={18} color={c.text} strokeWidth={2.4} /> : null}
    </Press>
  );
}

function ModelSheet({ bot }: { bot: Bot }) {
  const c = useColors();
  const dark = useScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const instance = useApp((s) => s.instance);
  const auth = useApp((s) => s.harnessAuth);
  const harnesses = (instance?.harnesses ?? []).filter((h) => h.enabled);
  const [harness, setHarness] = useState(bot.harness);
  useEffect(() => setHarness(bot.harness), [bot.harness]);
  const models = useQuery({ queryKey: qk.models(harness), queryFn: () => api().call('GET /api/harness/:id/models', { params: { id: harness } }) });
  const list: ModelInfo[] = models.data ?? [];
  const sameHarness = harness === bot.harness;
  const current = sameHarness ? list.find((m) => m.id === bot.model) : undefined;
  const efforts = current?.efforts ?? [];
  const harnessName = harnesses.find((h) => h.id === harness)?.label ?? harness;

  // 160 ms in (fade + rise), 120 ms out, then unmount.
  const p = useSharedValue(0);
  const closing = useRef(false);
  useEffect(() => {
    p.set(withTiming(1, { duration: motion.base, easing: motion.ease }));
  }, [p]);
  const dismiss = () => {
    if (closing.current) return;
    closing.current = true;
    p.set(withTiming(0, { duration: motion.fast, easing: motion.ease }));
    setTimeout(() => useModelSheet.setState({ botId: null }), motion.fast);
  };
  const scrim = useAnimatedStyle(() => ({ opacity: p.get() }));
  const sheet = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get() * 1.6), transform: [{ translateY: (1 - p.get()) * 28 }] }));

  const pickModel = (m: ModelInfo) => {
    if (sameHarness && m.id === bot.model) return;
    haptic.select();
    // Keep the effort only when the new model supports it.
    const dropEffort = !!bot.effort && !m.efforts.includes(bot.effort);
    void patchBotModel(bot, { harness, model: m.id, ...(dropEffort ? { effort: null } : {}) }, `${bot.name} nutzt jetzt ${m.label}`);
  };
  const pickEffort = (e: Effort) => {
    const next = bot.effort === e ? null : e;
    void patchBotModel(bot, { effort: next }, next ? `Aufwand: ${EFFORT_LABEL[next] ?? next}` : 'Aufwand: Standard');
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={dismiss} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Schließen" />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View style={[styles.sheet, { backgroundColor: c.surface, maxHeight: height * 0.86 }, sheet]}>
          <View style={[styles.grabber, { backgroundColor: c.line }]} />
          <View style={styles.titleRow}>
            <View style={{ flex: 1 }}>
              <Txt variant="title">Modell</Txt>
              <Txt variant="small" muted>
                Gilt sofort für {bot.name}.
              </Txt>
            </View>
            <Press onPress={dismiss} hitSlop={10} style={[styles.close, { backgroundColor: c.surface2 }]} accessibilityLabel="Schließen">
              <Icon name="x" size={16} color={c.text} />
            </Press>
          </View>

          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.lg }]} showsVerticalScrollIndicator={false}>
            <Group label="Anbieter">
              {harnesses.map((h, i) => {
                const ready = auth.find((a) => a.harness === h.id)?.status === 'ready';
                return (
                  <Row
                    key={h.id}
                    first={i === 0}
                    inset={60}
                    selected={h.id === harness}
                    label={`${h.label}${ready ? '' : ', nicht verbunden'}`}
                    title={h.label}
                    subtitle={ready ? (h.id === bot.harness ? 'Aktiv' : 'Verbunden') : 'Nicht verbunden'}
                    left={
                      <View style={[styles.logo, { backgroundColor: dark ? c.surface : c.surface2 }]}>
                        <HarnessLogo harnessId={h.id} size={18} color={c.text} />
                      </View>
                    }
                    onPress={() => {
                      if (h.id !== harness) haptic.select();
                      setHarness(h.id);
                    }}
                  />
                );
              })}
            </Group>

            <Group label={`Modell · ${harnessName}`}>
              {models.isLoading ? (
                <View style={{ padding: space.lg }}>
                  <Spinner />
                </View>
              ) : list.length ? (
                list.map((m, i) => <Row key={m.id} first={i === 0} inset={16} selected={sameHarness && m.id === bot.model} label={m.label} title={m.label} subtitle={m.isDefault ? 'Standard' : undefined} onPress={() => pickModel(m)} />)
              ) : (
                <Txt variant="small" muted style={{ padding: space.lg }}>
                  {models.isError ? 'Modelle konnten nicht geladen werden.' : 'Keine Modelle gefunden.'}
                </Txt>
              )}
            </Group>

            {efforts.length ? (
              <View style={{ gap: 6 }}>
                <Txt variant="tiny" weight="600" muted style={styles.groupLabel}>
                  AUFWAND
                </Txt>
                <Segmented<Effort | ''> value={bot.effort ?? ''} options={efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] ?? e }))} onChange={(e) => e && pickEffort(e)} />
                <Txt variant="tiny" muted style={styles.groupLabel}>
                  {bot.effort ? 'Nochmal tippen für Standard.' : 'Standard des Modells – tippen zum Festlegen.'}
                </Txt>
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, gap: space.md, marginBottom: space.md },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: space.lg, gap: space.lg },
  groupLabel: { paddingHorizontal: 16, letterSpacing: 0.4 },
  card: { borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52, paddingVertical: 9 },
  sep: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth },
  logo: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
