import type { MessagePart } from '@bibubots/shared';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { duration } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { showToast } from '@/lib/store';
import { motion, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Chevron, useNow } from './primitives';
import { Press, Txt } from './ui';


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
    <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)} style={[styles.tool, { borderColor: c.line, backgroundColor: c.surface }]}>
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
        <Animated.View entering={FadeIn.duration(motion.base).easing(motion.ease)} style={{ gap: 8, paddingHorizontal: 12, paddingBottom: 12 }}>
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
    <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)} style={{ gap: 6 }}>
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
        <Animated.View entering={FadeIn.duration(motion.base).easing(motion.ease)} style={{ gap: 6, paddingLeft: 12 }}>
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
    <Animated.View layout={LinearTransition.duration(motion.base).easing(motion.ease)}>
      <Press onPress={() => setOpen((o) => !o)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }}>
        <Icon name="sparkles" size={14} color={c.muted} />
        <Txt variant="small" muted>
          {streaming ? 'Denkt nach …' : 'Gedanken'}
        </Txt>
        <Chevron open={open} color={c.muted} />
      </Press>
      {open ? (
        <Animated.View entering={FadeIn.duration(motion.base).easing(motion.ease)} style={[styles.quoteBar, { borderLeftColor: c.line }]}>
          <Txt variant="small" muted style={{ fontStyle: 'italic' }}>
            {text}
          </Txt>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tool: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  toolHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 40 },
  mono: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, padding: 10, gap: 4 },
  quoteBar: { borderLeftWidth: 2, paddingLeft: 10, marginTop: 4 },
});
