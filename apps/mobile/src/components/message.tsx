import type { Message, MessagePart } from '@bibubots/shared';
import { memo, useRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { clockTime } from '@/lib/format';
import { useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { AVATAR, Bubble, INSET, PAD, riseIn, StackMeta, SwipeReply, type Tone, useBubbleMax, useTone } from './bubble';
import { hasCodeBlock, Markdown } from './markdown';
import { ApprovalCard, AttachmentView, NoticeView, ReactionPill, TaskCard, Thinking, ToolGroupView } from './parts';
import { QuoteBlock } from './quote';
import { SuggestionCard } from './suggestion-card';
import { UiPartView } from './ui-cards';
import { Txt } from './ui';
import { hasVisibleContent, isVisiblePart, openWorklog, stepCount, stepsLabel } from './worklog';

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

/**
 * A bot's working message (status "streaming") holds only steps – it is not shown in the list;
 * the status line above the composer and the worklog cover it. Older streaming messages that
 * already carry text still render as a normal bubble.
 */
export function hiddenWhileWorking(m: Message): boolean {
  return m.author.kind === 'bot' && m.status === 'streaming' && !m.parts.some(isVisiblePart);
}

/** Gap above a row: tight inside a stack, roomy between stacks. */
const STACK_GAP = 14;
const BUBBLE_GAP = 2;
/** Room under a bubble whose reaction pill hangs below its edge. */
const PILL_ROOM = 18;

export interface MessageViewProps {
  message: Message;
  isGroup?: boolean;
  /** First / last bubble of a run by the same author within ~2 min (corners, name, avatar, time). */
  groupFirst?: boolean;
  groupLast?: boolean;
  /** Messages covered by this stack's "· N Schritte" link (incl. collapsed step-only ones). Only read on the last bubble. */
  group?: Message[];
  animateIn?: boolean;
  /** Brief highlight after jumping here from a quote. */
  highlighted?: boolean;
  /** Long-press with the pressed content's window rect (the action overlay lifts a copy from there). */
  onLongPress?: (m: Message, rect: LiftRect) => void;
  /** Hidden while its copy is lifted in the action overlay. */
  lifted?: boolean;
  /** Swipe-to-reply; omitted = no swipe. */
  onReply?: (m: Message) => void;
  onQuotePress?: (id: string) => void;
}

export const MessageView = memo(function MessageView({
  message,
  isGroup,
  groupFirst = true,
  groupLast = true,
  group,
  animateIn,
  highlighted,
  onLongPress,
  lifted,
  onReply,
  onQuotePress,
}: MessageViewProps) {
  const c = useColors();
  const reduced = useReducedMotion();
  const max = useBubbleMax();
  const bot = useApp((s) => (message.author.kind === 'bot' && message.author.id ? s.bots[message.author.id] : undefined));
  // Grok-style default: tool/thinking steps and notices live in the worklog sheet, not inline.
  const inlineSteps = useApp((s) => s.settings?.showToolSteps ?? false);
  const mine = message.author.kind === 'user';
  const tone: Tone = mine ? 'user' : 'bot';
  const streaming = message.status === 'streaming';
  const entering = animateIn && !reduced ? riseIn : undefined;
  const segs = segments(message.parts);
  const time = clockTime(message.createdAt);
  const reacted = message.reactions.length > 0;
  const pressRef = useRef<ComponentRef<typeof View>>(null);
  const longPress = () => pressRef.current?.measureInWindow((x, y, w, h) => onLongPress?.(message, { x, y, w, h }));
  const liftStyle = lifted ? { opacity: 0 } : null;
  const reply = onReply ? () => onReply(message) : undefined;
  const quote = message.replyToId ? <QuoteBlock tone={tone} conversationId={message.conversationId} replyToId={message.replyToId} onPress={onQuotePress} /> : null;
  const rowStyle = [styles.row, { marginTop: groupFirst ? STACK_GAP : BUBBLE_GAP }];
  const fill = segs.some((s) => s.kind === 'part' && s.part.type === 'text' && hasCodeBlock(s.part.text));

  if (message.author.kind === 'system') {
    return (
      <Animated.View entering={entering} style={styles.system}>
        {segs.map((s) =>
          s.kind === 'part' && s.part.type === 'notice' ? (
            <NoticeView key={s.index} part={s.part} />
          ) : s.kind === 'part' && s.part.type === 'text' ? (
            <Txt key={s.index} variant="small" muted style={{ textAlign: 'center' }}>
              {s.part.text}
            </Txt>
          ) : (
            <View key={s.index} style={{ alignSelf: 'stretch' }}>
              {renderPart(s, message, tone)}
            </View>
          ),
        )}
      </Animated.View>
    );
  }

  if (mine) {
    const attachments = segs.filter((s) => s.kind === 'part' && s.part.type === 'attachment');
    const rest = segs.filter((s) => !(s.kind === 'part' && s.part.type === 'attachment'));
    return (
      <Animated.View entering={entering} style={[rowStyle, styles.mineRow]}>
        <SwipeReply enabled={!!reply} onReply={reply ?? noop}>
          <Pressable ref={pressRef} onLongPress={longPress} delayLongPress={280} style={[styles.mineCol, { maxWidth: max.user }, liftStyle]}>
            {attachments.map((s) => (
              <View key={s.index}>{renderPart(s, message, tone)}</View>
            ))}
            {rest.length || quote ? (
              <Bubble tone="user" first={groupFirst} last={groupLast} maxWidth={max.user} fill={fill} highlighted={highlighted}>
                {quote}
                {rest.map((s) => (
                  <View key={s.index}>{renderPart(s, message, tone)}</View>
                ))}
              </Bubble>
            ) : null}
            <ReactionPill message={message} side="right" />
          </Pressable>
        </SwipeReply>
        {reacted ? <View style={{ height: PILL_ROOM }} /> : null}
        {groupLast ? <StackMeta time={time} align="right" /> : null}
      </Animated.View>
    );
  }

  // ---- bot ----
  if (hiddenWhileWorking(message)) return null;
  const covered = group ?? [message];
  const groupSteps = inlineSteps ? 0 : stepCount(covered);
  const onSteps = groupSteps > 0 ? () => openWorklog(covered) : undefined;
  const meta = groupLast && !streaming ? <StackMeta time={time} steps={groupSteps} stepsText={stepsLabel(groupSteps)} onSteps={onSteps} align="left" /> : null;

  // Done message with nothing to show (only steps): just the stack's meta line.
  if (!hasVisibleContent(message, inlineSteps)) {
    if (!groupSteps || !meta) return null;
    return (
      <Animated.View entering={entering} style={rowStyle}>
        {meta}
      </Animated.View>
    );
  }

  // Files sit outside the bubble like on own messages; cards (incl. interactive `ui` cards) go below it.
  const inBubble = segs.filter((s) => s.kind === 'part' && s.part.type === 'text');
  const files = segs.filter((s) => s.kind === 'part' && s.part.type === 'attachment');
  const cards = segs.filter((s) => s.kind === 'part' && (s.part.type === 'task' || s.part.type === 'approval' || s.part.type === 'suggestion' || s.part.type === 'ui'));
  const stepsInline = inlineSteps ? segs.filter((s) => s.kind === 'tools' || (s.kind === 'part' && s.part.type === 'thinking')) : [];
  const notices = inlineSteps ? segs.filter((s) => s.kind === 'part' && s.part.type === 'notice') : [];
  const hasText = inBubble.some((s) => s.kind === 'part' && s.part.type === 'text' && !!s.part.text.trim());
  const showBubble = hasText || message.status === 'error' || !!quote;
  const showRow = showBubble || files.length > 0;

  return (
    <Animated.View entering={entering} style={rowStyle}>
      {isGroup && groupFirst && bot ? (
        <Txt variant="tiny" weight="600" muted style={styles.name} numberOfLines={1}>
          {bot.name}
        </Txt>
      ) : null}
      {stepsInline.length ? (
        <View style={styles.under}>
          {stepsInline.map((s) => (
            <View key={s.index}>{renderPart(s, message, tone)}</View>
          ))}
        </View>
      ) : null}
      {showRow ? (
        <View style={styles.botRow}>
          {/* Avatar beside the last bubble; accessories may poke out above (no clipping). */}
          <View style={styles.avatarSlot}>{groupLast && bot ? <BotAvatar appearance={bot.appearance} state="idle" size={AVATAR} animated={false} /> : null}</View>
          <View style={{ maxWidth: max.bot, flexShrink: 1 }}>
            <SwipeReply enabled={!!reply} onReply={reply ?? noop}>
              <View>
                <Pressable ref={pressRef} onLongPress={longPress} delayLongPress={280} style={[styles.botCol, liftStyle]}>
                  {files.map((s) => (
                    <View key={s.index}>{renderPart(s, message, tone)}</View>
                  ))}
                  {showBubble ? (
                    <Bubble tone="bot" first={groupFirst} last={groupLast} maxWidth={max.bot} fill={fill} highlighted={highlighted}>
                      {quote}
                      {inBubble.map((s) => (
                        <View key={s.index}>{renderPart(s, message, tone)}</View>
                      ))}
                      {message.status === 'error' ? (
                        <Txt variant="small" color={c.danger}>
                          Antwort unvollständig – Fehler beim Bot.
                        </Txt>
                      ) : null}
                    </Bubble>
                  ) : null}
                </Pressable>
                <ReactionPill message={message} side="left" />
              </View>
            </SwipeReply>
          </View>
        </View>
      ) : null}
      {reacted && showRow ? <View style={{ height: PILL_ROOM }} /> : null}
      {cards.length || notices.length ? (
        <View style={styles.under}>
          {cards.map((s) => (
            <View key={s.index}>{renderPart(s, message, tone, max.bot)}</View>
          ))}
          {notices.map((s) => (
            <View key={s.index}>{renderPart(s, message, tone)}</View>
          ))}
        </View>
      ) : null}
      {meta}
    </Animated.View>
  );
});

function noop() {}

export type LiftRect = { x: number; y: number; w: number; h: number };

/** The bubble content of a message as shown in the list – reused by the long-press overlay's lifted copy. */
export function MessageBody({ message, maxWidth }: { message: Message; maxWidth: number }) {
  const mine = message.author.kind === 'user';
  const tone: Tone = mine ? 'user' : 'bot';
  const segs = segments(message.parts);
  const quote = message.replyToId ? <QuoteBlock tone={tone} conversationId={message.conversationId} replyToId={message.replyToId} /> : null;
  const fill = segs.some((s) => s.kind === 'part' && s.part.type === 'text' && hasCodeBlock(s.part.text));
  const isAttachment = (s: Segment) => s.kind === 'part' && s.part.type === 'attachment';
  const inBubble = mine ? segs.filter((s) => !isAttachment(s) && !(s.kind === 'part' && s.part.type === 'ui')) : segs.filter((s) => s.kind === 'part' && s.part.type === 'text');
  return (
    <View style={mine ? styles.mineCol : styles.botCol}>
      {segs.filter(isAttachment).map((s) => (
        <View key={s.index}>{renderPart(s, message, tone)}</View>
      ))}
      {inBubble.length || quote ? (
        <Bubble tone={tone} first last maxWidth={maxWidth} fill={fill}>
          {quote}
          {inBubble.map((s) => (
            <View key={s.index}>{renderPart(s, message, tone)}</View>
          ))}
        </Bubble>
      ) : null}
    </View>
  );
}

function renderPart(s: Segment, message: Message, tone: Tone, width = 300): ReactNode {
  if (s.kind === 'tools') return <ToolGroupView parts={s.parts} />;
  const p = s.part;
  switch (p.type) {
    case 'text':
      return p.text ? <BubbleText text={p.text} tone={tone} /> : null;
    case 'thinking':
      return <Thinking text={p.text} streaming={message.status === 'streaming'} />;
    case 'attachment':
      return <AttachmentView part={p} />;
    case 'task':
      return <TaskCard taskId={p.taskId} />;
    case 'approval':
      return <ApprovalCard approvalId={p.approvalId} />;
    case 'suggestion':
      return <SuggestionCard part={p} />;
    case 'ui':
      return <UiPartView messageId={message.id} part={p} width={width} />;
    case 'notice':
      return <NoticeView part={p} />;
    case 'tool':
      return null;
  }
}

function BubbleText({ text, tone }: { text: string; tone: Tone }) {
  const t = useTone(tone);
  return <Markdown text={text} color={t.fg} colors={t.md} style={styles.text} />;
}

/** Day separator pill. */
export function DayDivider({ label }: { label: string }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', marginTop: space.lg, marginBottom: 2 }}>
      <View style={{ backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
        <Txt variant="tiny" muted weight="600">
          {label}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: PAD },
  mineRow: { alignItems: 'flex-end' },
  mineCol: { alignItems: 'flex-end', gap: 4 },
  botCol: { alignItems: 'flex-start', gap: 4 },
  system: { paddingHorizontal: space.lg, paddingVertical: 8, marginTop: 8, alignItems: 'center', gap: 8 },
  text: { fontSize: 16, lineHeight: 22 },
  botRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  avatarSlot: { width: AVATAR, paddingTop: 6 },
  under: { paddingLeft: INSET, gap: 8, marginTop: 6 },
  name: { paddingLeft: INSET + 4, marginBottom: 3 },
});
