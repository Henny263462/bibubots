import type { Conversation } from '@bibubots/shared';
import { Link, router } from 'expo-router';
import { Platform } from 'react-native';

import { chatMenuSections, openChatMenu } from './chat-menu';
import { ChatRow } from './chat-row';

/**
 * Chat list row. iOS: native context menu (UIMenu with SF Symbols) plus a live "peek" preview
 * of the chat on long-press, via expo-router's Link preview. Android: in-app action sheet.
 */
export function ChatListRow({ conversation }: { conversation: Conversation }) {
  const href = { pathname: '/chat/[id]', params: { id: conversation.id } } as const;
  if (Platform.OS !== 'ios') {
    return <ChatRow conversation={conversation} onPress={() => router.push(href)} onLongPress={() => openChatMenu(conversation)} />;
  }
  return (
    <Link href={href} asChild>
      <Link.Trigger>
        {/* Link injects onPress (navigation) into the row. */}
        <ChatRow conversation={conversation} />
      </Link.Trigger>
      <Link.Preview />
      <Link.Menu>
        {chatMenuSections(conversation).map((items, i) => (
          <Link.Menu key={i} inline>
            {items.map((it) => (
              <Link.MenuAction key={it.id} icon={it.sf} destructive={it.destructive} onPress={it.run}>
                {it.title}
              </Link.MenuAction>
            ))}
          </Link.Menu>
        ))}
      </Link.Menu>
    </Link>
  );
}
