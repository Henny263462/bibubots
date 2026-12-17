import type { Bot, Conversation } from '@bibubots/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { avatarState, conversationTitle } from '@/lib/bots';
import type { Activity } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { BotAvatar, GroupAvatar } from './bot-avatar';
import { chatMenuSections } from './chat-menu';
import { Glass } from './glass';
import { Icon } from './icon';
import { NativeMenu } from './native-menu';
import { IconButton, Press, Txt } from './ui';

export const CHAT_HEADER_HEIGHT = 56;

/** Floating glass header of a chat: messages scroll underneath it. */
export function ChatHeader({ conv, bots, members, bot, act, subtitle, onProfile }: { conv: Conversation; bots: Record<string, Bot>; members: Bot[]; bot?: Bot; act?: Activity; subtitle: string; onProfile: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const title = conversationTitle(conv, bots);
  return (
    <Glass style={[styles.header, { paddingTop: insets.top }]} fallbackOpacity={0.9}>
      <View style={styles.inner}>
        <IconButton name="chevron-left" label="Zurück" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Press onPress={onProfile} style={styles.title} accessibilityRole="button" accessibilityLabel={`${title} – Profil öffnen`}>
          {conv.kind === 'group' ? <GroupAvatar appearances={members.slice(0, 2).map((b) => b.appearance)} size={38} /> : <BotAvatar appearance={bot?.appearance} state={avatarState(bot, act)} size={38} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="600" numberOfLines={1}>
              {title}
            </Txt>
            <Txt variant="tiny" muted numberOfLines={1}>
              {subtitle}
            </Txt>
          </View>
        </Press>
        <NativeMenu sections={chatMenuSections(conv)} title={title} style={styles.more} accessibilityLabel="Mehr">
          <View style={styles.more}>
            <Icon name="more" size={22} color={c.text} />
          </View>
        </NativeMenu>
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  // Glass draws its own hairline on fallback surfaces; only the bottom edge should show.
  header: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, borderWidth: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  inner: { height: CHAT_HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, gap: 2 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
});
