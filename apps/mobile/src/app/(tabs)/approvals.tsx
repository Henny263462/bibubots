import type { Approval } from '@bibubots/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { BotAvatar } from '@/components/bot-avatar';
import { ApprovalCard } from '@/components/parts';
import { Empty, Header, Press, Section, Txt } from '@/components/ui';
import { listTime, RISK_LABEL } from '@/lib/format';
import { qk } from '@/lib/query';
import { refreshBootstrap } from '@/lib/realtime';
import { api } from '@/lib/session';
import { selectPendingApprovals, upsertApproval, useApp } from '@/lib/store';
import { motion, space, useColors } from '@/lib/theme';

export default function ApprovalsScreen() {
  const c = useColors();
  const pending = useApp(useShallow(selectPendingApprovals));
  const bots = useApp((s) => s.bots);
  const [refreshing, setRefreshing] = useState(false);
  const history = useQuery({
    queryKey: qk.approvalsAll,
    queryFn: async () => {
      const list = await api().call('GET /api/approvals', { query: { status: 'all' } });
      for (const a of list) if (a.status !== 'pending') upsertApproval(a);
      return list;
    },
  });
  const decided = useMemo(
    () =>
      (history.data ?? [])
        .filter((a: Approval) => a.status !== 'pending')
        .sort((a, b) => ((b.decidedAt ?? b.createdAt) > (a.decidedAt ?? a.createdAt) ? 1 : -1))
        .slice(0, 30),
    [history.data],
  );

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([refreshBootstrap(), history.refetch()]);
    setRefreshing(false);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header large title="Freigaben" subtitle={pending.length ? `${pending.length} ${pending.length === 1 ? 'Anfrage wartet' : 'Anfragen warten'} auf dich` : undefined} />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingTop: space.sm, paddingBottom: space.xl, gap: space.md }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.muted} colors={[c.text]} progressBackgroundColor={c.surface} />}>
        {pending.length === 0 ? (
          <Empty title="Alles erledigt" text="Wenn ein Bot vor einer wichtigen Aktion fragt, erscheint das hier und als Benachrichtigung.">
            <BotAvatar appearance={{ color: '#12A150', mouth: 'smile' }} state="done" size={88} />
          </Empty>
        ) : (
          pending.map((a) => (
            <Animated.View key={a.id} layout={LinearTransition.duration(motion.base).easing(motion.ease)} exiting={FadeOut.duration(motion.base).easing(motion.ease)} style={{ gap: 6 }}>
              <ApprovalCard approval={a} showBot />
              {a.conversationId ? (
                <Press onPress={() => router.push({ pathname: '/chat/[id]', params: { id: a.conversationId! } })} style={{ alignSelf: 'flex-start', paddingHorizontal: 4 }}>
                  <Txt variant="small" muted>
                    Im Chat öffnen · {listTime(a.createdAt)}
                  </Txt>
                </Press>
              ) : null}
            </Animated.View>
          ))
        )}

        {decided.length ? (
          <View style={{ marginTop: space.lg }}>
            <Section title="Verlauf">
              {decided.map((a, i) => {
                const bot = bots[a.botId];
                return (
                  <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.lg, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
                    <BotAvatar appearance={bot?.appearance} size={32} animated={false} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="small" numberOfLines={2}>
                        {a.summary}
                      </Txt>
                      <Txt variant="tiny" muted>
                        {[bot?.name, RISK_LABEL[a.risk], listTime(a.decidedAt ?? a.createdAt)].filter(Boolean).join(' · ')}
                      </Txt>
                    </View>
                    <Txt variant="tiny" weight="600" color={a.status === 'allowed' ? c.success : a.status === 'denied' ? c.danger : c.muted}>
                      {a.status === 'allowed' ? 'Erlaubt' : a.status === 'denied' ? 'Abgelehnt' : 'Abgelaufen'}
                    </Txt>
                  </View>
                );
              })}
            </Section>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
