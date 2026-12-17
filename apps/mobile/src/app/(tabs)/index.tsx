import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';

import { BotAvatar } from '@/components/bot-avatar';
import { ChatListRow } from '@/components/chat-list-row';
import { Icon } from '@/components/icon';
import { Button, Empty, Header, IconButton, Press, Spinner, Txt } from '@/components/ui';
import { refreshBootstrap } from '@/lib/realtime';
import { errorText } from '@/lib/session';
import { showToast, useApp } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

export default function ChatsScreen() {
  const c = useColors();
  const ready = useApp((s) => s.ready);
  const socket = useApp((s) => s.socket);
  const conversations = useApp((s) => s.conversations);
  const [refreshing, setRefreshing] = useState(false);

  const { list, archived } = useMemo(() => {
    // Pinned chats first (newest pin on top), then by recency.
    const recent = (x: (typeof conversations)[string]) => x.lastMessageAt ?? x.createdAt;
    const all = Object.values(conversations).sort((a, b) => {
      const pa = a.pinnedAt ?? '';
      const pb = b.pinnedAt ?? '';
      if (pa !== pb) return pa && pb ? (pb > pa ? 1 : -1) : pa ? -1 : 1;
      return recent(b) > recent(a) ? 1 : recent(b) < recent(a) ? -1 : 0;
    });
    return { list: all.filter((x) => !x.archived), archived: all.filter((x) => x.archived).length };
  }, [conversations]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refreshBootstrap();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setRefreshing(false);
    }
  }

  const subtitle = socket === 'open' ? undefined : socket === 'connecting' ? 'Verbinde …' : ready ? 'Offline – versuche erneut …' : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header
        large
        title="Chats"
        subtitle={subtitle}
        right={
          <>
            <IconButton name="users" label="Neue Gruppe" filled onPress={() => router.push('/group/new')} />
            <IconButton name="plus" label="Neuer Bot" filled onPress={() => router.push('/bot/new')} />
          </>
        }
      />
      {!ready ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Spinner />
        </View>
      ) : (
        <Animated.FlatList
          data={list}
          keyExtractor={(x) => x.id}
          itemLayoutAnimation={LinearTransition.duration(motion.base).easing(motion.ease)}
          renderItem={({ item }) => <ChatListRow conversation={item} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.muted} colors={[c.text]} progressBackgroundColor={c.surface} />}
          contentContainerStyle={{ paddingBottom: space.xl, flexGrow: 1 }}
          contentInsetAdjustmentBehavior="automatic"
          ListEmptyComponent={
            archived ? undefined : (
              <Empty title="Noch keine Bots" text="Erstelle deinen ersten Bot, zum Beispiel für dein Postfach.">
                <BotAvatar appearance={{ color: '#17131F' }} size={88} />
                <View style={{ height: space.sm }} />
                <Button title="Neuer Bot" icon="plus" onPress={() => router.push('/bot/new')} />
              </Empty>
            )
          }
          ListFooterComponent={
            <View style={{ marginTop: space.sm }}>
              {archived ? (
                <Press onPress={() => router.push('/archived')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14 }} accessibilityRole="button">
                  <View style={{ width: 54, alignItems: 'center' }}>
                    <Icon name="archive" size={22} color={c.muted} />
                  </View>
                  <Txt weight="600" style={{ flex: 1 }}>
                    Archiviert
                  </Txt>
                  <Txt variant="small" muted>
                    {archived}
                  </Txt>
                  <Icon name="chevron-right" size={18} color={c.muted} />
                </Press>
              ) : null}
              {list.length > 0 ? (
                <Txt variant="tiny" muted style={{ textAlign: 'center', marginTop: space.md }}>
                  Gedrückt halten für mehr Optionen
                </Txt>
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
}
