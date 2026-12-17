import { useLocalSearchParams } from 'expo-router';
import { KeyboardAvoidingView, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MemoryList, TasksList } from '@/components/bot/areas';
import { RoutinesList, ScreensList, SkillsList } from '@/components/bot/areas-more';
import { Header } from '@/components/ui';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

type BotArea = 'tasks' | 'memory' | 'routines' | 'skills' | 'screens';

const AREA_TITLE: Record<BotArea, string> = {
  tasks: 'Aufträge',
  memory: 'Gedächtnis',
  routines: 'Routinen',
  skills: 'Skills',
  screens: 'Bildschirm',
};

/** One sub-area of a bot profile (opened from its navigation rows). */
export default function BotAreaScreen() {
  const { id, area } = useLocalSearchParams<{ id: string; area: BotArea }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const bot = useApp((s) => s.bots[id]);
  const title = AREA_TITLE[area] ?? 'Bot';
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={title} subtitle={bot?.name} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
        {area === 'tasks' ? <TasksList botId={id} /> : null}
        {area === 'memory' ? <MemoryList botId={id} /> : null}
        {area === 'routines' ? <RoutinesList botId={id} /> : null}
        {area === 'skills' ? <SkillsList botId={id} /> : null}
        {area === 'screens' ? <ScreensList botId={id} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
