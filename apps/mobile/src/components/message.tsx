import type { Message, MessagePart } from '@bibubots/shared';
import { memo, useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type EntryAnimationsValues,
  type LayoutAnimation,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { clockTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { previewOf, useApp } from '@/lib/store';
import { motion, space, useColors, useScheme } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Icon } from './icon';
import { Markdown } from './markdown';
import { ApprovalCard, AttachmentView, NoticeView, Reactions, TaskCard, Thinking, ToolGroupView, TypingDots } from './parts';
import { Press, Txt } from './ui';
import { hasVisibleContent, liveStatus, openWorklog, StatusLine, stepCount, stepsLabel } from './worklog';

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

/** Messenger geometry: 18 px corners, the tight corner on the sender's side (avatar side for bots). */
const R = 18;
const R_TIGHT = 6;
const AVATAR = 28;
const AVATAR_GAP = 8;
const INSET = AVATAR + AVATAR_GAP;
const SWIPE_MAX = 72;
const SWIPE_FIRE = 48;

/** Bubble colors: bots on the plain surface, own messages one step darker; hairline border in dark mode. */
function useBubbleColors() {
  const c = useColors();
  const dark = useScheme() === 'dark';
  return {
    bot: dark ? '#1C1C1C' : c.surface,
    user: dark ? '#262626' : c.surface2,
    border: dark ? c.line : 'transparent',
    quote: dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
    highlight: dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.09)',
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

/** Compact quote at the top of a bubble (author bold, 1–2 lines, accent bar). Tap jumps to the original. */
function QuoteBlock({ conversationId, replyToId, onPress }: { conversationId: string; replyToId: string; onPress?: (id: string) => void }) {
  const c = useColors();
  const b = useBubbleColors();
  const target = useApp((s) => s.messages[conversationId]?.find((m) => m.id === replyToId));
  const bots = useApp((s) => s.bots);
  const author = !target ? 'Ältere Nachricht' : target.author.kind === 'user' ? 'Du' : target.author.kind === 'bot' ? (bots[target.author.id ?? '']?.name ?? 'Bot') : 'System';
  const text = target ? (previewOf(target, bots)?.replace(/^Du: /, '') ?? '…') : 'Tippen zum Anzeigen';
  return (
    <Press
      onPress={onPress ? () => onPress(replyToId) : undefined}
      disabled={!onPress}
      style={[styles.quote, { backgroundColor: b.quote, borderLeftColor: c.text }]}
      accessibilityRole="button"
      accessibilityLabel={`Zitat von ${author}: ${text}. Zur Nachricht springen`}>
      <Txt variant="tiny" weight="700" numberOfLines={1}>
        {author}
      </Txt>
      <Txt variant="small" muted numberOfLines={2}>
        {text}
      </Txt>
    </Press>
  );
}

/** JS-side haptic for the swipe threshold (called from the UI thread). */
function swipeTick() {
  haptic.light();
}

/** Swipe right to reply (WhatsApp): the bubble follows the finger, a reply icon fades in, haptic at the threshold. */
function SwipeReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: ReactNode }) {
  const c = useColors();
  const x = useSharedValue(0);
  const armed = useSharedValue(false);
  const pan = usePanGesture({
    enabled,
    activeOffsetX: 14,
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      const t = Math.max(0, Math.min(SWIPE_MAX, e.translationX * 0.6));
      x.set(t);
      if (t >= SWIPE_FIRE && !armed.get()) {
        armed.set(true);
        scheduleOnRN(swipeTick);
      } else if (t < SWIPE_FIRE && armed.get()) armed.set(false);
    },
    onFinalize: () => {
      'worklet';
      if (armed.get()) scheduleOnRN(onReply);
      armed.set(false);
      x.set(withTiming(0, { duration: motion.base, easing: Easing.out(Easing.cubic) }));
    },
  });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const icon = useAnimatedStyle(() => ({ opacity: Math.min(1, x.get() / SWIPE_FIRE), transform: [{ scale: 0.6 + 0.4 * Math.min(1, x.get() / SWIPE_FIRE) }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View>
        <Animated.View pointerEvents="none" style={[styles.swipeIcon, { backgroundColor: c.surface2 }, icon]}>
          <Icon name="reply" size={16} color={c.text} />
        </Animated.View>
        <Animated.View style={row}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** Bubble shell with group radii and the brief "jumped here" highlight. */
function Bubble({ mine, first, highlighted, children }: { mine: boolean; first: boolean; highlighted?: boolean; children: ReactNode }) {
  const b = useBubbleColors();
  const reduced = useReducedMotion();
  const glow = useSharedValue(0);
  useEffect(() => {
    const to = highlighted ? 1 : 0;
    glow.set(reduced ? to : withTiming(to, { duration: highlighted ? motion.base : 600, easing: Easing.out(Easing.quad) }));
  }, [glow, highlighted, reduced]);
  const overlay = useAnimatedStyle(() => ({ opacity: glow.get() }));
  const corners = mine
    ? { borderTopLeftRadius: R, borderBottomLeftRadius: R, borderTopRightRadius: first ? R : R_TIGHT, borderBottomRightRadius: R_TIGHT }
    : { borderTopRightRadius: R, borderBottomRightRadius: R, borderTopLeftRadius: first ? R : R_TIGHT, borderBottomLeftRadius: R_TIGHT };
  return (
    <View style={[styles.bubble, corners, { backgroundColor: mine ? b.user : b.bot, borderColor: mine ? 'transparent' : b.border }]}>
      <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: b.highlight }, overlay]} />
      {children}
    </View>
  );
}

/** Time (and the group's steps link) in the bottom-right corner of the last bubble of a group. */
function BubbleMeta({ time, steps, onSteps }: { time: string; steps: number; onSteps?: () => void }) {
  return (
    <View style={styles.meta}>
      <Txt variant="tiny" muted>
        {time}
      </Txt>
      {steps > 0 && onSteps ? (
        <Press onPress={onSteps} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Arbeitsverlauf, ${stepsLabel(steps)}`}>
          <Txt variant="tiny" muted>
            · {stepsLabel(steps)}
          </Txt>
        </Press>
      ) : null}
    </View>
  );
}

export interface MessageViewProps {
  message: Message;
  isGroup?: boolean;
  /** First / last bubble of a run by the same author within ~2 min (radii, name, avatar, time). */
  groupFirst?: boolean;
  groupLast?: boolean;
  /** Messages covered by this group's "· N Schritte" link (incl. collapsed step-only ones). Only read on the last bubble. */
  group?: Message[];
  animateIn?: boolean;
  /** Brief highlight after jumping here from a quote. */
  highlighted?: boolean;
  onLongPress?: (m: Message) => void;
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
  onReply,
  onQuotePress,
}: MessageViewProps) {
  const c = useColors();
  const reduced = useReducedMotion();
  const bot = useApp((s) => (message.author.kind === 'bot' && message.author.id ? s.bots[message.author.id] : undefined));
  // Grok-style default: tool/thinking steps and notices live in the worklog sheet, not inline.
  const inlineSteps = useApp((s) => s.settings?.showToolSteps ?? false);
  const mine = message.author.kind === 'user';
  const streaming = message.status === 'streaming';
  const entering = animateIn && !reduced ? riseIn : undefined;
  const segs = segments(message.parts);
  const time = clockTime(message.createdAt);
  const longPress = () => onLongPress?.(message);
  const reply = onReply ? () => onReply(message) : undefined;
  const quote = message.replyToId ? <QuoteBlock conversationId={message.conversationId} replyToId={message.replyToId} onPress={onQuotePress} /> : null;
  const rowStyle = [styles.row, { paddingTop: groupFirst ? 8 : 2 }];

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
              {renderPart(s, message)}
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
      <Animated.View entering={entering} style={[rowStyle, { alignItems: 'flex-end' }]}>
        <SwipeReply enabled={!!reply} onReply={reply ?? noop}>
          <Pressable onLongPress={longPress} delayLongPress={280} style={styles.mineCol}>
            {attachments.map((s) => (
              <View key={s.index}>{renderPart(s, message)}</View>
            ))}
            {rest.length || quote ? (
              <Bubble mine first={groupFirst} highlighted={highlighted}>
                {quote}
                {rest.map((s) => (
                  <View key={s.index}>{renderPart(s, message)}</View>
                ))}
                {groupLast ? <BubbleMeta time={time} steps={0} /> : null}
              </Bubble>
            ) : groupLast ? (
              <BubbleMeta time={time} steps={0} />
            ) : null}
          </Pressable>
        </SwipeReply>
        <Reactions message={message} align="right" />
      </Animated.View>
    );
  }

  // ---- bot ----
  const covered = group ?? [message];
  const groupSteps = inlineSteps ? 0 : stepCount(covered);
  const onSteps = groupSteps > 0 ? () => openWorklog(covered) : undefined;

  // Done message with nothing to show (only steps): a tiny muted link instead of an empty bubble.
  if (!hasVisibleContent(message, inlineSteps)) {
    if (!groupSteps) return null;
    return (
      <Animated.View entering={entering} style={[rowStyle, { paddingLeft: space.lg + INSET }]}>
        <Press onPress={onSteps} hitSlop={10} style={{ alignSelf: 'flex-start' }} accessibilityRole="button" accessibilityLabel={`Arbeitsverlauf, ${stepsLabel(groupSteps)}`}>
          <Txt variant="tiny" muted>
            · {stepsLabel(groupSteps)}
          </Txt>
        </Press>
      </Animated.View>
    );
  }

  const inBubble = segs.filter((s) => s.kind === 'part' && (s.part.type === 'text' || s.part.type === 'attachment'));
  const cards = segs.filter((s) => s.kind === 'part' && (s.part.type === 'task' || s.part.type === 'approval'));
  const stepsInline = inlineSteps ? segs.filter((s) => s.kind === 'tools' || (s.kind === 'part' && s.part.type === 'thinking')) : [];
  const notices = inlineSteps ? segs.filter((s) => s.kind === 'part' && s.part.type === 'notice') : [];
  const hasText = inBubble.some((s) => s.kind === 'part' && (s.part.type !== 'text' || !!s.part.text.trim()));
  const status = streaming ? liveStatus(message) : null;
  const toolStatus = !inlineSteps && status && status !== 'Denkt nach…' ? status : null;
  const typing = streaming && !hasText;
  const showBubble = hasText || typing || message.status === 'error' || !!quote;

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
            <View key={s.index}>{renderPart(s, message)}</View>
          ))}
        </View>
      ) : null}
      {showBubble ? (
        <View style={styles.botRow}>
          <View style={styles.avatarSlot}>{groupLast && bot ? <BotAvatar appearance={bot.appearance} state={streaming ? 'working' : 'idle'} size={AVATAR} animated={streaming} /> : null}</View>
          <View style={styles.botCol}>
            <SwipeReply enabled={!!reply && !streaming} onReply={reply ?? noop}>
              <Pressable onLongPress={longPress} delayLongPress={280} disabled={typing}>
                <Bubble mine={false} first={groupFirst} highlighted={highlighted}>
                  {quote}
                  {inBubble.map((s) => (
                    <View key={s.index}>{renderPart(s, message)}</View>
                  ))}
                  {typing ? toolStatus ? <StatusLine text={toolStatus} /> : <TypingDots /> : toolStatus ? <StatusLine text={toolStatus} /> : null}
                  {message.status === 'error' ? (
                    <Txt variant="small" color={c.danger}>
                      Antwort unvollständig – Fehler beim Bot.
                    </Txt>
                  ) : null}
                  {groupLast && !streaming ? <BubbleMeta time={time} steps={groupSteps} onSteps={onSteps} /> : null}
                </Bubble>
              </Pressable>
            </SwipeReply>
          </View>
        </View>
      ) : null}
      {cards.length || notices.length ? (
        <View style={styles.under}>
          {cards.map((s) => (
            <View key={s.index}>{renderPart(s, message)}</View>
          ))}
          {notices.map((s) => (
            <View key={s.index}>{renderPart(s, message)}</View>
          ))}
        </View>
      ) : null}
      {!showBubble && groupLast && !streaming && groupSteps > 0 ? (
        <View style={[styles.under, { alignItems: 'flex-start' }]}>
          <BubbleMeta time={time} steps={groupSteps} onSteps={onSteps} />
        </View>
      ) : null}
      <View style={{ paddingLeft: INSET }}>
        <Reactions message={message} align="left" />
      </View>
    </Animated.View>
  );
});

function noop() {}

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

/** Typing bubble for a bot that is active before its message exists (list header). */
export function TypingBubble({ botId, showName }: { botId: string; showName?: boolean }) {
  const bot = useApp((s) => s.bots[botId]);
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : riseIn} style={[styles.row, { paddingTop: 8 }]}>
      {showName && bot ? (
        <Txt variant="tiny" weight="600" muted style={styles.name} numberOfLines={1}>
          {bot.name}
        </Txt>
      ) : null}
      <View style={styles.botRow}>
        <View style={styles.avatarSlot}>
          <BotAvatar appearance={bot?.appearance} state="thinking" size={AVATAR} />
        </View>
        <View style={styles.botCol}>
          <Bubble mine={false} first>
            <TypingDots />
          </Bubble>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, paddingBottom: 2, gap: 4 },
  system: { paddingHorizontal: space.lg, paddingVertical: 8, alignItems: 'center', gap: 8 },
  bubble: { paddingHorizontal: 14, paddingTop: 9, paddingBottom: 8, gap: 6, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', maxWidth: '100%' },
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  mineCol: { maxWidth: '85%', alignItems: 'flex-end', gap: 4 },
  botRow: { flexDirection: 'row', alignItems: 'flex-end', gap: AVATAR_GAP },
  botCol: { flex: 1, alignItems: 'flex-start', paddingRight: '10%' },
  avatarSlot: { width: AVATAR },
  under: { paddingLeft: INSET, gap: 8, paddingRight: space.lg },
  name: { paddingLeft: INSET + 4, marginBottom: 1 },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, gap: 1, alignSelf: 'stretch' },
  meta: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 4, marginTop: -2 },
  swipeIcon: { position: 'absolute', left: 0, top: '50%', marginTop: -14, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
