import type { Conversation } from '@bibubots/shared';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { avatarState, conversationActivity, conversationBots, conversationTitle, statusText } from '@/lib/bots';
import { listTime } from '@/lib/format';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { BotAvatar, GroupAvatar } from './bot-avatar';
import { Icon } from './icon';
import { Badge, Press, Txt } from './ui';

export const ChatRow = memo(function ChatRow({ conversation, onPress, onLongPress }: { conversation: Conversation; onPress?: () => void; onLongPress?: () => void }) {
  const c = useColors();
  const bots = useApp((s) => s.bots);
  const act = conversationActivity(useApp((s) => s.activity[conversation.id]));
  const members = conversationBots(conversation, bots);
  const title = conversationTitle(conversation, bots);
  const first = members[0];
  const actBot = act ? bots[act.botId] : undefined;
  const waiting = members.some((b) => b.status === 'waiting');
  const unread = conversation.unread;

  let preview = conversation.lastMessagePreview ?? (conversation.kind === 'direct' ? first?.description || 'Sag Hallo 👋' : `${members.length} Bots`);
  let live = false;
  if (act) {
    preview = conversation.kind === 'group' && actBot ? `${actBot.name} ${statusText(actBot, act.activity)}` : statusText(actBot, act.activity);
    live = true;
  } else if (waiting) {
    preview = 'Wartet auf deine Freigabe';
    live = true;
  }

  return (
    <Press onPress={onPress} onLongPress={onLongPress} style={styles.row} accessibilityRole="button" accessibilityLabel={`${title}${conversation.pinnedAt ? ', angeheftet' : ''}, ${preview}${unread ? `, ${unread} ungelesen` : ''}`}>
      {conversation.kind === 'group' ? (
        <GroupAvatar appearances={members.slice(0, 2).map((b) => b.appearance)} size={54} />
      ) : (
        <BotAvatar appearance={first?.appearance} state={avatarState(first, act?.activity)} size={54} />
      )}
      <View style={[styles.body, { borderBottomColor: c.line }]}>
        <View style={styles.line}>
          <Txt weight="600" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Txt>
          {conversation.settings.muted ? (
            <Txt variant="tiny" muted>
              stumm
            </Txt>
          ) : null}
          <Txt variant="tiny" color={unread ? c.text : c.muted} weight={unread ? '600' : undefined}>
            {listTime(conversation.lastMessageAt)}
          </Txt>
        </View>
        <View style={styles.line}>
          <Txt variant="small" muted={!live} numberOfLines={2} style={{ flex: 1, fontStyle: live ? 'italic' : 'normal' }}>
            {preview}
          </Txt>
          {conversation.pinnedAt && !conversation.archived ? (
            <View accessibilityLabel="Angeheftet" style={styles.pin}>
              <Icon name="pin" size={14} color={c.muted} strokeWidth={2} />
            </View>
          ) : null}
          <Badge count={unread} />
        </View>
      </View>
    </Press>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg },
  body: { flex: 1, minWidth: 0, paddingVertical: 12, paddingRight: space.lg, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pin: { transform: [{ rotate: '45deg' }] },
});
