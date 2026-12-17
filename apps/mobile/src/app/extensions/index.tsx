import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { DiscoverList } from '@/components/extensions/discover-list';
import { InstalledList } from '@/components/extensions/installed-list';
import { SkillsList } from '@/components/extensions/skills-list';
import { openSuggestions, SuggestionsList } from '@/components/extensions/suggestions-list';
import { useSuggestions } from '@/components/extensions/ext-queries';
import { Chip, Header } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { motion, space, useColors } from '@/lib/theme';

type Tab = 'installed' | 'discover' | 'suggestions' | 'skills';
const TABS: Tab[] = ['installed', 'discover', 'suggestions', 'skills'];
const LABEL: Record<Tab, string> = { installed: 'Installiert', discover: 'Entdecken', suggestions: 'Vorschläge', skills: 'Skills' };

/** Erweiterungen: installed servers + accounts, catalog search, bot suggestions, skills. */
export default function ExtensionsScreen() {
  const c = useColors();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.includes(params.tab as Tab) ? (params.tab as Tab) : 'installed');
  const [refreshing, setRefreshing] = useState(false);
  const suggestions = useSuggestions();
  const count = openSuggestions(suggestions.data).length;

  // Back from the browser / a login: show the new state.
  useFocusEffect(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['extensions'] });
    }, [qc]),
  );

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([qc.invalidateQueries({ queryKey: ['extensions'] }), qc.invalidateQueries({ queryKey: ['skills'] })]);
    setRefreshing(false);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Erweiterungen" />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md }}>
          {TABS.map((t) => (
            <Chip
              key={t}
              label={t === 'suggestions' && count > 0 ? `${LABEL[t]} · ${count}` : LABEL[t]}
              selected={tab === t}
              onPress={() => {
                if (tab !== t) haptic.select();
                setTab(t);
              }}
            />
          ))}
        </ScrollView>
      </View>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingTop: space.xs, paddingBottom: space.xxl }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.muted} colors={[c.text]} progressBackgroundColor={c.surface} />}>
        <Animated.View key={tab} entering={FadeIn.duration(motion.base).easing(motion.ease)}>
          {tab === 'installed' ? <InstalledList /> : tab === 'discover' ? <DiscoverList /> : tab === 'suggestions' ? <SuggestionsList /> : <SkillsList />}
        </Animated.View>
      </ScrollView>
    </View>
  );
}
