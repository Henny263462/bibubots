import type { Approval, ApprovalAnswer, MessagePart, Task } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { harnessLabel } from '@/lib/bots';
import { duration, fileSize, RISK_LABEL, TASK_STATUS_LABEL } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { qk } from '@/lib/query';
import { api, errorText, useSession } from '@/lib/session';
import { showToast, upsertApproval, upsertTask, useApp } from '@/lib/store';
import { motion, radius, space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Icon, type IconName } from './icon';
import { Chevron, useNow } from './primitives';
import { Button, Press, Txt } from './ui';

// ---------- attachments ----------

/** Authenticated URL of an attachment: `uri` + `headers` for images, `openUrl` (token in the query) for the browser. */
export function useAttachmentSource(attachmentId: string): { uri: string; headers: Record<string, string>; openUrl: string } {
  const token = useSession((s) => s.token);
  const server = useSession((s) => s.server);
  const uri = `${server}/api/attachments/${encodeURIComponent(attachmentId)}`;
  return { uri, headers: token ? { authorization: `Bearer ${token}` } : {}, openUrl: `${uri}${token ? `?token=${encodeURIComponent(token)}` : ''}` };
}

export function AttachmentView({ part }: { part: Extract<MessagePart, { type: 'attachment' }> }) {
  const c = useColors();
  const { uri: url, headers, openUrl } = useAttachmentSource(part.attachmentId);
  if (part.mime.startsWith('image/')) {
    return <Image source={{ uri: url, headers }} style={[styles.image, { backgroundColor: c.surface2 }]} contentFit="cover" transition={motion.base} accessibilityLabel={part.name} />;
  }
  return (
    <Press
      onPress={() => void WebBrowser.openBrowserAsync(openUrl).catch(() => {})}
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
    <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)} style={[styles.approval, { borderColor: pending ? c.text : c.line, backgroundColor: c.bg }]}>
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
            <Animated.View entering={FadeIn.duration(motion.base).easing(motion.ease)} style={{ gap: 6 }}>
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

const styles = StyleSheet.create({
  mono: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, padding: 10, gap: 4 },
  image: { width: 220, height: 220, borderRadius: radius.card },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 12, paddingVertical: 10, maxWidth: 260 },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.md },
  taskIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  approval: { borderRadius: radius.card, borderWidth: 1, padding: space.lg, gap: 8 },
  riskPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 8, alignSelf: 'center', maxWidth: '92%' },
  noticeStep: { alignSelf: 'stretch', borderRadius: 14, maxWidth: '100%', paddingVertical: 10, justifyContent: 'space-between' },
});
