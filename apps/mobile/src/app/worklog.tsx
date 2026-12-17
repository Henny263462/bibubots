import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotAvatar } from '@/components/bot-avatar';
import { NoticeView, Thinking, ToolStep } from '@/components/parts';
import { Button, Empty, Header, Txt } from '@/components/ui';
import { isStep, liveStatus, StatusLine, stepCount, stepsLabel } from '@/components/worklog';
import { clockTime } from '@/lib/format';
import { useApp } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

/**
 * "Arbeitsverlauf": tool, thinking and notice steps of one bot message or of a whole
 * bubble group (several consecutive messages of one turn), live while it runs.
 */
export default function WorklogScreen() {
  const params = useLocalSearchParams<{ messageIds?: string; messageId?: string; conversationId: string; taskId?: string }>();
  const { conversationId, taskId } = params;
  const idsParam = params.messageIds ?? params.messageId ?? '';
  const c = useColors();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const source = useApp((s) => (taskId ? s.taskMessages[taskId] : s.messages[conversationId]));
  const messages = useMemo(() => {
    const ids = new Set(idsParam.split(',').filter(Boolean));
    return (source ?? []).filter((m) => ids.has(m.id));
  }, [idsParam, source]);
  const first = messages[0];
  const bot = useApp((s) => (first?.author.id ? s.bots[first.author.id] : undefined));

  const close = <Button title="Fertig" kind="ghost" small onPress={() => router.back()} />;
  if (!first) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Arbeitsverlauf" back={false} right={close} />
        <Empty title="Nachricht nicht gefunden" />
      </View>
    );
  }

  const live = messages.find((m) => m.status === 'streaming');
  const running = !!live;
  const steps = stepCount(messages);
  const status = live ? liveStatus(live) : null;
  const failed = !running && messages.some((m) => m.status === 'error');
  const subtitle = [bot?.name, running ? 'läuft …' : stepsLabel(steps), clockTime(first.createdAt)].filter(Boolean).join(' · ');
  const entering = reduced ? undefined : FadeIn.duration(motion.base).easing(motion.ease);
  const layout = reduced ? undefined : LinearTransition.duration(motion.base).easing(motion.ease);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header
        title="Arbeitsverlauf"
        subtitle={subtitle}
        back={false}
        left={bot ? <View style={{ paddingLeft: space.sm }}><BotAvatar appearance={bot.appearance} state={running ? 'working' : 'idle'} size={32} /></View> : undefined}
        right={close}
      />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xl }}>
        {steps === 0 && !running ? (
          <Empty title="Keine Schritte" text="Diese Antwort kam ohne Werkzeuge aus." />
        ) : (
          <View>
            {messages.map((m, mi) => {
              const own = m.parts.filter((p) => isStep(p));
              if (!own.length) return null;
              return (
                <Fragment key={m.id}>
                  {messages.length > 1 ? (
                    <View style={[styles.step, mi > 0 && { marginTop: space.xs }]}>
                      <View style={styles.rail} />
                      <Txt variant="tiny" muted style={{ paddingBottom: space.sm }}>
                        {clockTime(m.createdAt)}
                      </Txt>
                    </View>
                  ) : null}
                  {m.parts.map((p, i) =>
                    p.type === 'tool' || p.type === 'thinking' || p.type === 'notice' ? (
                      <Animated.View key={p.type === 'tool' ? p.callId : `${m.id}-${i}`} entering={entering} layout={layout} style={styles.step}>
                        <View style={styles.rail}>
                          <View style={[styles.dot, { backgroundColor: p.type === 'tool' && p.status === 'running' ? c.text : c.line }]} />
                          <View style={[styles.line, { backgroundColor: c.line }]} />
                        </View>
                        <View style={{ flex: 1, paddingBottom: space.md }}>
                          {p.type === 'tool' ? (
                            <ToolStep part={p} detailed />
                          ) : p.type === 'notice' ? (
                            <NoticeView part={p} step />
                          ) : (
                            <Thinking text={p.text} streaming={m.status === 'streaming' && i === m.parts.length - 1} />
                          )}
                        </View>
                      </Animated.View>
                    ) : null,
                  )}
                </Fragment>
              );
            })}
            {status ? (
              <View style={styles.step}>
                <View style={styles.rail}>
                  <View style={[styles.dot, { backgroundColor: c.text }]} />
                </View>
                <StatusLine text={status} />
              </View>
            ) : null}
            {failed ? (
              <Txt variant="small" color={c.danger}>
                Mit Fehler beendet.
              </Txt>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12 },
  rail: { width: 10, alignItems: 'center', paddingTop: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { flex: 1, width: StyleSheet.hairlineWidth * 2, marginTop: 4 },
});
