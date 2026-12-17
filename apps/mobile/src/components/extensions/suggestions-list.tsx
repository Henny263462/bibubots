import type { ExtensionSuggestion } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';

import { BotAvatar } from '@/components/bot-avatar';
import { Button, Empty, Spinner, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { useInstallEntry } from './discover-list';
import { extKeys, KIND_LABEL, useInstalled, useSuggestions } from './ext-queries';

export const openSuggestions = (list: ExtensionSuggestion[] | undefined) => (list ?? []).filter((s) => s.status === 'open');

export function SuggestionsList() {
  const q = useSuggestions();
  const list = openSuggestions(q.data);
  if (q.isLoading) {
    return (
      <View style={{ paddingVertical: space.xxl }}>
        <Spinner />
      </View>
    );
  }
  if (!list.length) return <Empty title="Keine Vorschläge" text="Wenn einem Bot ein Zugang oder ein Skill fehlt, schlägt er ihn hier vor." />;
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="small" muted>
        Deine Bots installieren nichts selbst. Du entscheidest, was sie bekommen.
      </Txt>
      {list.map((s) => (
        <Animated.View key={s.id} layout={LinearTransition.duration(motion.base).easing(motion.ease)} exiting={FadeOut.duration(motion.fast)}>
          <SuggestionItem s={s} />
        </Animated.View>
      ))}
    </View>
  );
}

function SuggestionItem({ s }: { s: ExtensionSuggestion }) {
  const c = useColors();
  const qc = useQueryClient();
  const bot = useApp((st) => st.bots[s.botId]);
  const installed = useInstalled();
  const { busy, run } = useInstallEntry();
  const [dismissing, setDismissing] = useState(false);
  const ext = installed.data?.extensions.find((e) => e.catalogId === s.catalogId);

  async function dismiss() {
    setDismissing(true);
    haptic.select();
    try {
      await api().call('POST /api/extensions/suggestions/:id/dismiss', { params: { id: s.id } });
      qc.setQueryData<ExtensionSuggestion[]>(extKeys.suggestions, (old) => old?.filter((x) => x.id !== s.id));
    } catch (e) {
      showToast('error', errorText(e));
      setDismissing(false);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.head}>
        {bot ? <BotAvatar appearance={bot.appearance} state="idle" size={28} animated={false} /> : null}
        <Txt variant="small" muted style={{ flex: 1 }} numberOfLines={1}>
          <Txt variant="small" weight="600">
            {bot?.name ?? 'Ein Bot'}
          </Txt>{' '}
          schlägt vor
        </Txt>
        <Txt variant="tiny" muted>
          {KIND_LABEL[s.kind]}
        </Txt>
      </View>
      <Txt variant="title">{s.name}</Txt>
      <Txt muted>{s.reason}</Txt>
      <View style={styles.actions}>
        <Button title="Ablehnen" kind="ghost" small loading={dismissing} onPress={() => void dismiss()} />
        {ext ? (
          <Button title="Öffnen" small onPress={() => router.push({ pathname: '/extensions/[id]', params: { id: ext.id } })} />
        ) : (
          <Button title="Installieren" small loading={busy === s.catalogId} onPress={() => void run(s.catalogId)} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card + 2, padding: space.lg, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, marginTop: space.sm },
});
