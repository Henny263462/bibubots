import { router } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, View } from 'react-native';

import { openChatMenu } from '@/components/chat-menu';
import { ChatRow } from '@/components/chat-row';
import { Empty, Header, Txt } from '@/components/ui';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

export default function ArchivedScreen() {
  const c = useColors();
  const conversations = useApp((s) => s.conversations);
  const list = useMemo(
    () => Object.values(conversations).filter((x) => x.archived).sort((a, b) => ((b.lastMessageAt ?? b.createdAt) > (a.lastMessageAt ?? a.createdAt) ? 1 : -1)),
    [conversations],
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Archiviert" />
      <FlatList
        data={list}
        keyExtractor={(x) => x.id}
        renderItem={({ item }) => <ChatRow conversation={item} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.id } })} onLongPress={() => openChatMenu(item)} />}
        ListHeaderComponent={
          list.length ? (
            <Txt variant="small" muted style={{ padding: space.lg, paddingBottom: space.sm }}>
              Archivierte Chats bleiben erhalten. Gedrückt halten zum Wiederherstellen.
            </Txt>
          ) : undefined
        }
        ListEmptyComponent={<Empty title="Nichts archiviert" />}
      />
    </View>
  );
}
