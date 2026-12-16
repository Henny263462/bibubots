import type { Approval, ApprovalAnswer, Message, MessagePart, Reaction, Task } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, withRepeat, Easing, type SharedValue } from 'react-native-reanimated';

import { harnessLabel } from '@/lib/bots';
import { duration, fileSize, RISK_LABEL, TASK_STATUS_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api, errorText, useSession } from '@/lib/session';
import { applyEvent, showToast, upsertApproval, upsertTask, useApp } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Icon, type IconName } from './icon';
import { Button, Press, Txt } from './ui';

// ---------- small building blocks ----------

export function useNow(intervalMs: number, enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, enabled]);
  return now;
}

function Chevron({ open, color }: { open: boolean; color: string }) {
  const rot = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    rot.set(withTiming(open ? 1 : 0, { duration: motion.base }));
  }, [open, rot]);
  const a = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.get() * 180}deg` }] }));
  return (
    <Animated.View style={a}>
      <Icon name="chevron-down" size={16} color={color} />
    </Animated.View>
  );
}

/** Pops in once: scale 0.8 → 1 (spec: reactions "ploppen"). */
export function Pop({ children }: { children: ReactNode }) {
  const s = useSharedValue(0.8);
  useEffect(() => {
    s.set(withTiming(1, { duration: motion.base, easing: Easing.out(Easing.cubic) }));
  }, [s]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }], opacity: Math.min(1, (s.get() - 0.8) * 5 + 0.2) }));
  return <Animated.View style={a}>{children}</Animated.View>;
}

/** Three softly pulsing dots (status indicator). */
function Dot({ t, i, color }: { t: SharedValue<number>; i: number; color: string }) {
  const a = useAnimatedStyle(() => ({ opacity: 0.25 + 0.75 * Math.abs(Math.sin((t.get() + i * 0.33) * Math.PI)) }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, a]} />;
}

export function TypingDots({ color }: { color?: string }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    // Reduce motion: three static dots at mixed opacity instead of the pulse.
    t.set(reduced ? 0.25 : withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [t, reduced]);
  return (
    <View style={{ flexDirection: 'row', gap: 4, paddingVertical: 8 }}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} t={t} i={i} color={color ?? c.muted} />
      ))}
    </View>
  );
}

// ---------- tool steps ----------

type ToolPart = Extract<MessagePart, { type: 'tool' }>;

const toolIcon = (s: ToolPart['status']): IconName => (s === 'done' ? 'check' : s === 'error' ? 'alert' : s === 'denied' ? 'ban' : 'tool');

function stringify(v: unknown, max: number): string {
  let s: string;
  try {
    s = typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  } catch {
    s = String(v);
  }
  return s.length > max ? `${s.slice(0, max)}\n…` : s;
}

const TOOL_STATUS_LABEL: Record<ToolPart['status'], string> = { running: 'läuft', done: 'fertig', error: 'Fehler', denied: 'abgelehnt' };

function MonoBlock({ label, text, muted }: { label: string; text: string; muted?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.mono, { backgroundColor: c.bg, borderColor: c.line }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt variant="tiny" muted>
          {label}
        </Txt>
        <Press
          hitSlop={8}
          accessibilityLabel={`${label} kopieren`}
          onPress={() => {
            void Clipboard.setStringAsync(text);
            haptic.select();
            showToast('success', 'Kopiert');
          }}>
          <Icon name="copy" size={14} color={c.muted} />
        </Press>
      </View>
      <Txt variant="mono" muted={muted} selectable>
        {text}
      </Txt>
    </View>
  );
}

/** `detailed`: worklog sheet variant with status label and copyable input/output. */
export function ToolStep({ part, detailed }: { part: ToolPart; detailed?: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const live = !!detailed && part.status === 'running' && !!part.startedAt;
  const now = useNow(1000, live);
  const took = detailed && part.startedAt && (part.endedAt || live) ? duration(part.startedAt, part.endedAt ?? new Date(now).toISOString()) : '';
  const color = part.status === 'error' ? c.danger : part.status === 'denied' ? c.warning : c.muted;
  return (
    <Animated.View layout={LinearTransition.duration(motion.base)} style={[styles.tool, { borderColor: c.line, backgroundColor: c.surface }]}>
      <Press onPress={() => setOpen((o) => !o)} style={styles.toolHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        {part.status === 'running' ? <ActivityIndicator size="small" color={c.muted} style={{ width: 16, height: 16, transform: [{ scale: 0.75 }] }} /> : <Icon name={toolIcon(part.status)} size={16} color={color} />}
        <Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>
          {part.title || part.tool}
        </Txt>
        {detailed ? (
          <Txt variant="tiny" muted color={part.status === 'error' ? c.danger : undefined}>
            {TOOL_STATUS_LABEL[part.status]}
            {took ? ` · ${took}` : ''}
          </Txt>
        ) : null}
        <Chevron open={open} color={c.muted} />
      </Press>
      {open ? (
        <Animated.View entering={FadeIn.duration(motion.base)} style={{ gap: 8, paddingHorizontal: 12, paddingBottom: 12 }}>
          <Txt variant="tiny" muted>
            {part.tool}
          </Txt>
          {detailed ? (
            <>
              {part.input !== undefined ? <MonoBlock label="Eingabe" text={stringify(part.input, 20000)} /> : null}
              {part.output ? <MonoBlock label="Ausgabe" text={stringify(part.output, 20000)} muted /> : null}
            </>
          ) : null}
          {!detailed && part.input !== undefined ? (
            <View style={[styles.mono, { backgroundColor: c.bg, borderColor: c.line }]}>
              <Txt variant="mono" numberOfLines={30}>
                {stringify(part.input, 1500)}
              </Txt>
            </View>
          ) : null}
          {!detailed && part.output ? (
            <View style={[styles.mono, { backgroundColor: c.bg, borderColor: c.line }]}>
              <Txt variant="mono" muted numberOfLines={40}>
                {stringify(part.output, 2500)}
              </Txt>
            </View>
          ) : null}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

export function ToolGroupView({ parts }: { parts: ToolPart[] }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const running = parts.some((p) => p.status === 'running');
  if (parts.length === 1) return <ToolStep part={parts[0]!} />;
  const last = parts[parts.length - 1]!;
  return (
    <Animated.View layout={LinearTransition.duration(motion.base)} style={{ gap: 6 }}>
      <Press onPress={() => setOpen((o) => !o)} style={[styles.tool, styles.toolHead, { borderColor: c.line, backgroundColor: c.surface }]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        {running ? <ActivityIndicator size="small" color={c.muted} style={{ width: 16, height: 16, transform: [{ scale: 0.75 }] }} /> : <Icon name="tool" size={16} color={c.muted} />}
        <Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>
          {running ? last.title || last.tool : `${parts.length} Werkzeug-Schritte`}
        </Txt>
        <Txt variant="tiny" muted>
          {parts.length}
        </Txt>
        <Chevron open={open} color={c.muted} />
      </Press>
      {open ? (
        <Animated.View entering={FadeIn.duration(motion.base)} style={{ gap: 6, paddingLeft: 12 }}>
          {parts.map((p) => (
            <ToolStep key={p.callId} part={p} />
          ))}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

export function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <Animated.View layout={LinearTransition.duration(motion.base)}>
      <Press onPress={() => setOpen((o) => !o)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }}>
        <Icon name="sparkles" size={14} color={c.muted} />
        <Txt variant="small" muted>
          {streaming ? 'Denkt nach …' : 'Gedanken'}
        </Txt>
        <Chevron open={open} color={c.muted} />
      </Press>
      {open ? (
        <Animated.View entering={FadeIn.duration(motion.base)} style={[styles.quoteBar, { borderLeftColor: c.line }]}>
          <Txt variant="small" muted style={{ fontStyle: 'italic' }}>
            {text}
          </Txt>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

// ---------- attachments ----------

export function AttachmentView({ part }: { part: Extract<MessagePart, { type: 'attachment' }> }) {
  const c = useColors();
  const token = useSession((s) => s.token);
  const server = useSession((s) => s.server);
  const url = `${server}/api/attachments/${encodeURIComponent(part.attachmentId)}`;
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (part.mime.startsWith('image/')) {
    return <Image source={{ uri: url, headers }} style={[styles.image, { backgroundColor: c.surface2 }]} contentFit="cover" transition={motion.base} accessibilityLabel={part.name} />;
  }
  return (
    <Press
      onPress={() => void WebBrowser.openBrowserAsync(`${url}${token ? `?token=${encodeURIComponent(token)}` : ''}`).catch(() => {})}
      style={[styles.fileChip, { borderColor: c.line, backgroundColor: c.surface }]}>
      <Icon name="file" size={18} color={c.text} />
      <View style={{ flexShrink: 1 }}>
        <Txt variant="small" numberOfLines={1}>
          {part.name}
        </Txt>
        <Txt variant="tiny" muted>
          {fileSize(part.size)}
        </Txt>
      </View>
    </Press>
  );
}

// ---------- task card ----------

export function TaskCard({ taskId }: { taskId: string }) {
  const c = useColors();
  const cached = useApp((s) => s.tasks[taskId]);
  const instance = useApp((s) => s.instance);
  const q = useQuery({
    queryKey: qk.task(taskId),
    queryFn: async () => {
      const r = await api().call('GET /api/tasks/:id', { params: { id: taskId } });
      upsertTask(r.task);
      return r;
    },
    enabled: !cached,
  });
  const task: Task | undefined = cached ?? q.data?.task;
  const running = task?.status === 'running' || task?.status === 'queued' || task?.status === 'waiting';
  useNow(15_000, running);
  if (!task) {
    return (
      <View style={[styles.card, { borderColor: c.line }]}>
        <ActivityIndicator size="small" color={c.muted} />
        <Txt variant="small" muted>
          Auftrag wird geladen …
        </Txt>
      </View>
    );
  }
  const icon: IconName = task.status === 'done' ? 'check' : task.status === 'error' ? 'alert' : task.status === 'cancelled' ? 'ban' : 'clock';
  const time = duration(task.startedAt ?? task.createdAt, task.endedAt);
  return (
    <Press onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })} style={[styles.card, { borderColor: c.line, backgroundColor: c.bg }]} accessibilityRole="button" accessibilityLabel={`Auftrag ${task.title}`}>
      <View style={[styles.taskIcon, { backgroundColor: c.surface2 }]}>
        {task.status === 'running' ? <ActivityIndicator size="small" color={c.text} /> : <Icon name={icon} size={18} color={task.status === 'error' ? c.danger : c.text} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="600" numberOfLines={1}>
          {task.title}
        </Txt>
        <Txt variant="small" muted numberOfLines={1}>
          {[TASK_STATUS_LABEL[task.status], harnessLabel(instance, task.harness), time].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      <Icon name="chevron-right" size={18} color={c.muted} />
    </Press>
  );
}

// ---------- approvals ----------

export function ApprovalCard({ approvalId, approval: given, showBot }: { approvalId?: string; approval?: Approval; showBot?: boolean }) {
  const c = useColors();
  const fromStore = useApp((s) => (approvalId ? s.approvals[approvalId] : undefined));
  const one = useQuery({
    queryKey: ['approval', approvalId],
    queryFn: async () => {
      const a = await api().call('GET /api/approvals/:id', { params: { id: approvalId! } });
      upsertApproval(a);
      return a;
    },
    enabled: !given && !fromStore && !!approvalId,
  });
  const approval = given ?? fromStore ?? one.data;
  const bot = useApp((s) => (approval ? s.bots[approval.botId] : undefined));
  const [busy, setBusy] = useState<ApprovalAnswer | null>(null);
  const [showDiff, setShowDiff] = useState(false);

  if (!approval) {
    return (
      <View style={[styles.card, { borderColor: c.line }]}>
        <Icon name="shield" size={18} color={c.muted} />
        <Txt variant="small" muted>
          Freigabe
        </Txt>
      </View>
    );
  }

  async function answer(a: ApprovalAnswer) {
    if (!approval) return;
    setBusy(a);
    haptic.select();
    try {
      const res = await api().call('POST /api/approvals/:id/answer', { params: { id: approval.id }, body: { answer: a } });
      upsertApproval(res);
      if (a === 'deny') haptic.warn();
      else haptic.success();
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const pending = approval.status === 'pending';
  const statusLabel = approval.status === 'allowed' ? 'Erlaubt' : approval.status === 'denied' ? 'Abgelehnt' : approval.status === 'expired' ? 'Abgelaufen' : 'Wartet auf dich';
  const risky = approval.risk === 'destructive' || approval.risk === 'payment' || approval.risk === 'privilege';
  return (
    <Animated.View layout={LinearTransition.duration(motion.base)} style={[styles.approval, { borderColor: pending ? c.text : c.line, backgroundColor: c.bg }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {showBot && bot ? <BotAvatar appearance={bot.appearance} state={pending ? 'waiting' : 'idle'} size={28} animated={false} /> : <Icon name="shield" size={18} color={c.text} />}
        <Txt variant="label" style={{ flex: 1 }} numberOfLines={1}>
          {showBot && bot ? `${bot.name} fragt` : 'Freigabe'}
        </Txt>
        <View style={[styles.riskPill, { backgroundColor: risky ? c.danger : c.surface2 }]}>
          <Txt variant="tiny" weight="600" color={risky ? '#FFFFFF' : c.text}>
            {RISK_LABEL[approval.risk] ?? approval.risk}
          </Txt>
        </View>
      </View>
      <Txt>{approval.summary}</Txt>
      <Txt variant="tiny" muted numberOfLines={1}>
        {approval.tool}
      </Txt>
      {approval.diff ? (
        <View style={{ gap: 6 }}>
          <Press onPress={() => setShowDiff((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Txt variant="small" weight="600">
              Vorher / Nachher
            </Txt>
            <Chevron open={showDiff} color={c.text} />
          </Press>
          {showDiff ? (
            <Animated.View entering={FadeIn.duration(motion.base)} style={{ gap: 6 }}>
              <View style={[styles.mono, { borderColor: c.line, backgroundColor: c.surface }]}>
                <Txt variant="tiny" muted>
                  Vorher
                </Txt>
                <Txt variant="mono" style={{ textDecorationLine: 'line-through' }} muted>
                  {approval.diff.before || '–'}
                </Txt>
              </View>
              <View style={[styles.mono, { borderColor: c.line, backgroundColor: c.surface }]}>
                <Txt variant="tiny" muted>
                  Nachher
                </Txt>
                <Txt variant="mono">{approval.diff.after || '–'}</Txt>
              </View>
            </Animated.View>
          ) : null}
        </View>
      ) : null}
      {pending ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          <Button title="Einmal erlauben" onPress={() => answer('allow_once')} loading={busy === 'allow_once'} disabled={!!busy} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Immer erlauben" kind="secondary" small onPress={() => answer('allow_always')} loading={busy === 'allow_always'} disabled={!!busy} style={{ flex: 1 }} />
            <Button title="Ablehnen" kind="danger" small onPress={() => answer('deny')} loading={busy === 'deny'} disabled={!!busy} style={{ flex: 1 }} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={approval.status === 'allowed' ? 'check' : approval.status === 'denied' ? 'ban' : 'clock'} size={15} color={approval.status === 'allowed' ? c.success : c.muted} />
          <Txt variant="small" muted>
            {statusLabel}
          </Txt>
        </View>
      )}
    </Animated.View>
  );
}

// ---------- notice ----------

/** `step`: left-aligned worklog variant instead of the centered chat pill. */
export function NoticeView({ part, step }: { part: Extract<MessagePart, { type: 'notice' }>; step?: boolean }) {
  const c = useColors();
  const [state, setState] = useState<'idle' | 'busy' | 'undone'>('idle');
  async function undo() {
    if (!part.undoToken) return;
    setState('busy');
    try {
      await api().call('POST /api/undo/:token', { params: { token: part.undoToken } });
      setState('undone');
      haptic.success();
    } catch (e) {
      setState('idle');
      showToast('error', errorText(e));
    }
  }
  return (
    <View style={[styles.notice, step && styles.noticeStep, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Icon name="sparkles" size={14} color={c.muted} />
      <Txt variant="small" muted style={{ flexShrink: 1, textDecorationLine: state === 'undone' ? 'line-through' : 'none' }}>
        {part.text}
      </Txt>
      {part.undoToken && state !== 'undone' ? (
        <Press onPress={undo} disabled={state === 'busy'} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="undo" size={14} color={c.text} />
          <Txt variant="small" weight="600">
            Rückgängig
          </Txt>
        </Press>
      ) : state === 'undone' ? (
        <Txt variant="small" weight="600">
          Rückgängig gemacht
        </Txt>
      ) : null}
    </View>
  );
}

// ---------- reactions ----------

export function Reactions({ message, align }: { message: Message; align: 'left' | 'right' }) {
  const c = useColors();
  if (!message.reactions.length) return null;
  const groups = new Map<string, { count: number; mine: boolean }>();
  for (const r of message.reactions) {
    const g = groups.get(r.emoji) ?? { count: 0, mine: false };
    g.count++;
    if (r.actor.kind === 'user') g.mine = true;
    groups.set(r.emoji, g);
  }
  return (
    <View style={[styles.reactions, { justifyContent: align === 'right' ? 'flex-end' : 'flex-start' }]}>
      {[...groups.entries()].map(([emoji, g]) => (
        <Pop key={`${emoji}${g.count}`}>
          <Press onPress={() => void toggleReaction(message, emoji)} style={[styles.reaction, { backgroundColor: g.mine ? c.surface2 : c.bg, borderColor: g.mine ? c.text : c.line }]} accessibilityLabel={`${emoji} ${g.count}`}>
            <Txt variant="small">{emoji}</Txt>
            {g.count > 1 ? (
              <Txt variant="tiny" weight="600">
                {g.count}
              </Txt>
            ) : null}
          </Press>
        </Pop>
      ))}
    </View>
  );
}

export async function toggleReaction(message: Message, emoji: string) {
  haptic.light();
  try {
    const reactions: Reaction[] = await api().call('POST /api/messages/:id/reactions', { params: { id: message.id }, body: { emoji } });
    applyEvent({ type: 'reactions.changed', conversationId: message.conversationId, messageId: message.id, reactions });
  } catch (e) {
    showToast('error', errorText(e));
  }
}

const styles = StyleSheet.create({
  dot: { width: 7, height: 7, borderRadius: 4 },
  tool: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  toolHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 40 },
  mono: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, padding: 10, gap: 4 },
  quoteBar: { borderLeftWidth: 2, paddingLeft: 10, marginTop: 4 },
  image: { width: 220, height: 220, borderRadius: radius.card },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 12, paddingVertical: 10, maxWidth: 260 },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.md },
  taskIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  approval: { borderRadius: radius.card, borderWidth: 1, padding: space.lg, gap: 8 },
  riskPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 8, alignSelf: 'center', maxWidth: '92%' },
  noticeStep: { alignSelf: 'stretch', borderRadius: 14, maxWidth: '100%', paddingVertical: 10, justifyContent: 'space-between' },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 8, height: 28 },
});
