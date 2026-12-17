import type { Bot, BotAppearance } from '@bibubots/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { avatarState, harnessLabel, statusText } from '@/lib/bots';
import { EFFORT_LABEL } from '@/lib/format';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { BotAvatar } from '../bot-avatar';
import { HarnessLogo } from '../harness-logo';
import { Icon } from '../icon';
import { openModelSheet } from '../model-sheet';
import { Button, Press, Txt } from '../ui';

/** Profile header: large avatar, name, role · status, model chip (opens the model sheet), chat button. */
export function BotHero({ bot, name, role, appearance }: { bot: Bot; name: string; role: string; appearance: BotAppearance }) {
  const c = useColors();
  const instance = useApp((s) => s.instance);
  const conversation = useApp((s) => Object.values(s.conversations).find((x) => x.kind === 'direct' && x.botId === bot.id));
  const line = [role, statusText(bot)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
  return (
    <View style={styles.hero}>
      <BotAvatar appearance={appearance} state={avatarState(bot)} size={112} />
      <Txt variant="large" style={styles.name} numberOfLines={1}>
        {name || bot.name}
      </Txt>
      {line ? (
        <Txt variant="small" muted numberOfLines={1}>
          {line}
        </Txt>
      ) : null}
      <Press onPress={() => openModelSheet(bot.id)} style={[styles.modelChip, { backgroundColor: c.surface }]} accessibilityRole="button" accessibilityLabel={`Modell: ${harnessLabel(instance, bot.harness)} ${bot.model} – ändern`}>
        <HarnessLogo harnessId={bot.harness} size={15} />
        <Txt variant="small" weight="600" numberOfLines={1} style={{ maxWidth: 220 }}>
          {harnessLabel(instance, bot.harness)} · {bot.model}
          {bot.effort ? ` · ${EFFORT_LABEL[bot.effort] ?? bot.effort}` : ''}
        </Txt>
        <Icon name="chevron-down" size={14} color={c.muted} />
      </Press>
      {bot.archivedAt ? (
        <Txt variant="tiny" muted>
          Archiviert
        </Txt>
      ) : null}
      {conversation ? (
        <Button title="Chat öffnen" icon="chat" small onPress={() => router.push({ pathname: '/chat/[id]', params: { id: conversation.id } })} style={{ marginTop: space.sm }} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: space.lg, paddingBottom: space.xl, paddingHorizontal: space.lg, gap: 6 },
  name: { marginTop: space.md, fontSize: 28, lineHeight: 34 },
  modelChip: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, borderRadius: 18, paddingHorizontal: 14, marginTop: space.sm },
});
