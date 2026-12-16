import type { Message, MessagePart } from '@bibubots/shared';
import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, withTiming, type EntryAnimationsValues, type LayoutAnimation } from 'react-native-reanimated';

import { clockTime } from '@/lib/format';
import { previewOf, useApp } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Markdown } from './markdown';
import { ApprovalCard, AttachmentView, NoticeView, Reactions, TaskCard, Thinking, ToolGroupView, TypingDots } from './parts';
import { Txt } from './ui';

/** New messages fade in and rise 6 px. */
function riseIn(values: EntryAnimationsValues): LayoutAnimation {
  'worklet';
  void values;
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 6 }] },
    animations: {
      opacity: withTiming(1, { duration: motion.base, easing: Easing.out(Easing.quad) }),
      transform: [{ translateY: withTiming(0, { duration: motion.base, easing: Easing.out(Easing.quad) }) }],
    },
  };
}

type ToolPart = Extract<MessagePart, { type: 'tool' }>;
type Segment = { kind: 'part'; part: MessagePart; index: number } | { kind: 'tools'; parts: ToolPart[]; index: number };

function segments(parts: MessagePart[]): Segment[] {
  const out: Segment[] = [];
  parts.forEach((part, index) => {
    const last = out[out.length - 1];
    if (part.type === 'tool') {
      if (last?.kind === 'tools') last.parts.push(part);
      else out.push({ kind: 'tools', parts: [part], index });
    } else out.push({ kind: 'part', part, index });
  });
  return out;
}

function ReplyQuote({ conversationId, replyToId, align }: { conversationId: string; replyToId: string; align: 'left' | 'right' }) {
  const c = useColors();
  const target = useApp((s) => s.messages[conversationId]?.find((m) => m.id === replyToId));
  const bots = useApp((s) => s.bots);
  const author = !target ? '' : target.author.kind === 'user' ? 'Du' : target.author.kind === 'bot' ? (bots[target.author.id ?? '']?.name ?? 'Bot') : 'System';
  const text = target ? (previewOf(target, bots)?.replace(/^Du: /, '') ?? '…') : 'Nachricht nicht geladen';
  return (
    <View style={[styles.quote, { borderLeftColor: c.muted, backgroundColor: c.surface, alignSelf: align === 'right' ? 'flex-end' : 'flex-start' }]}>
      {author ? (
        <Txt variant="tiny" weight="600">
          {author}
        </Txt>
      ) : null}
      <Txt variant="small" muted numberOfLines={2}>
        {text}
      </Txt>
    </View>
  );
}

export interface MessageViewProps {
  message: Message;
  isGroup?: boolean;
  /** First message of a run by the same author (shows avatar/name in groups). */
  showAuthor?: boolean;
  animateIn?: boolean;
  onLongPress?: (m: Message) => void;
}

export const MessageView = memo(function MessageView({ message, isGroup, showAuthor = true, animateIn, onLongPress }: MessageViewProps) {
  const c = useColors();
  const bot = useApp((s) => (message.author.kind === 'bot' && message.author.id ? s.bots[message.author.id] : undefined));
  const mine = message.author.kind === 'user';
  const streaming = message.status === 'streaming';
  const segs = segments(message.parts);
  const hasText = message.parts.some((p) => (p.type === 'text' && p.text.trim()) || p.type !== 'text');

  if (message.author.kind === 'system') {
    return (
      <Animated.View entering={animateIn ? riseIn : undefined} style={styles.system}>
        {segs.map((s) =>
          s.kind === 'part' && s.part.type === 'notice' ? (
            <NoticeView key={s.index} part={s.part} />
          ) : s.kind === 'part' && s.part.type === 'text' ? (
            <Txt key={s.index} variant="small" muted style={{ textAlign: 'center' }}>
              {s.part.text}
            </Txt>
          ) : (
            <View key={s.index} style={{ alignSelf: 'stretch' }}>
              {renderPart(s, message)}
            </View>
          ),
        )}
      </Animated.View>
    );
  }

  const body = segs.map((s) => <View key={s.index}>{renderPart(s, message)}</View>);
  const time = clockTime(message.createdAt);

  if (mine) {
    const attachments = segs.filter((s) => s.kind === 'part' && s.part.type === 'attachment');
    const rest = segs.filter((s) => !(s.kind === 'part' && s.part.type === 'attachment'));
    return (
      <Animated.View entering={animateIn ? riseIn : undefined} style={[styles.row, { alignItems: 'flex-end' }]}>
        {message.replyToId ? <ReplyQuote conversationId={message.conversationId} replyToId={message.replyToId} align="right" /> : null}
        <Pressable onLongPress={() => onLongPress?.(message)} delayLongPress={280} style={{ maxWidth: '84%', alignItems: 'flex-end', gap: 4 }}>
          {attachments.map((s) => (
            <View key={s.index}>{renderPart(s, message)}</View>
          ))}
          {rest.length ? <View style={[styles.bubble, { backgroundColor: c.surface2 }]}>{rest.map((s) => <View key={s.index}>{renderPart(s, message)}</View>)}</View> : null}
        </Pressable>
        <Reactions message={message} align="right" />
        <Txt variant="tiny" muted style={styles.time}>
          {time}
        </Txt>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={animateIn ? riseIn : undefined} style={styles.row}>
      {isGroup && showAuthor && bot ? (
        <View style={styles.author}>
          <BotAvatar appearance={bot.appearance} size={24} animated={false} />
          <Txt variant="small" weight="600">
            {bot.name}
          </Txt>
        </View>
      ) : null}
      {message.replyToId ? <ReplyQuote conversationId={message.conversationId} replyToId={message.replyToId} align="left" /> : null}
      <Pressable onLongPress={() => onLongPress?.(message)} delayLongPress={280} style={{ gap: 8, paddingRight: 8 }}>
        {body}
        {streaming && !hasText ? <TypingDots /> : null}
        {message.status === 'error' ? (
          <Txt variant="small" color={c.danger}>
            Antwort unvollständig – Fehler beim Bot.
          </Txt>
        ) : null}
      </Pressable>
      <Reactions message={message} align="left" />
      {!streaming ? (
        <Txt variant="tiny" muted style={styles.time}>
          {time}
        </Txt>
      ) : null}
    </Animated.View>
  );
});

function renderPart(s: Segment, message: Message): ReactNode {
  if (s.kind === 'tools') return <ToolGroupView parts={s.parts} />;
  const p = s.part;
  switch (p.type) {
    case 'text':
      return p.text ? <Markdown text={p.text} /> : null;
    case 'thinking':
      return <Thinking text={p.text} streaming={message.status === 'streaming'} />;
    case 'attachment':
      return <AttachmentView part={p} />;
    case 'task':
      return <TaskCard taskId={p.taskId} />;
    case 'approval':
      return <ApprovalCard approvalId={p.approvalId} />;
    case 'notice':
      return <NoticeView part={p} />;
    case 'tool':
      return null;
  }
}

/** Day separator pill. */
export function DayDivider({ label }: { label: string }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', marginVertical: space.md }}>
      <View style={{ backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
        <Txt variant="tiny" muted weight="600">
          {label}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, paddingVertical: 6, gap: 4 },
  bubble: { borderRadius: radius.bubble, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  system: { paddingHorizontal: space.lg, paddingVertical: 8, alignItems: 'center', gap: 8 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '84%', gap: 2 },
  time: { marginTop: 2 },
});
