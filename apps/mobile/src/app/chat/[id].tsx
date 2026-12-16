import type { Message } from '@bibubots/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotAvatar, GroupAvatar } from '@/components/bot-avatar';
import { Composer, type SendPayload } from '@/components/composer';
import { DayDivider, MessageView } from '@/components/message';
import { MessageActions } from '@/components/message-actions';
import { TypingDots } from '@/components/parts';
import { Empty, IconButton, Press, Spinner, Txt } from '@/components/ui';
import { avatarState, conversationBots, conversationTitle, harnessLabel, statusText } from '@/lib/bots';
import { dayLabel, sameDay } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { send } from '@/lib/realtime';
import { api, errorText } from '@/lib/session';
import { markReadLocal, setFocused, setHistory, showToast, upsertMessage, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

type Item = { kind: 'msg'; m: Message; showAuthor: boolean; animateIn: boolean } | { kind: 'day'; key: string; label: string };

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const conv = useApp((s) => s.conversations[id]);
  const bots = useApp((s) => s.bots);
  const instance = useApp((s) => s.instance);
  const messages = useApp((s) => s.messages[id]);
  const history = useApp((s) => s.history[id]);
  const activity = useApp((s) => s.activity[id]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [kb, setKb] = useState(false);
  const [mountedAt] = useState(() => new Date().toISOString());

  const members = useMemo(() => conversationBots(conv, bots), [conv, bots]);
  const isGroup = conv?.kind === 'group';
  const bot = !isGroup ? members[0] : undefined;

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKb(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Initial page.
  useEffect(() => {
    let alive = true;
    api()
      .call('GET /api/conversations/:id/messages', { params: { id }, query: { limit: 50 } })
      .then((r) => alive && setHistory(id, r.messages, r.hasMore, true))
      .catch((e: unknown) => showToast('error', errorText(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  // Focus (suppresses push banners for this chat) and read marker.
  useEffect(() => {
    setFocused(id);
    send({ type: 'conversation.focus', conversationId: id });
    return () => {
      setFocused(null);
      send({ type: 'conversation.focus', conversationId: null });
    };
  }, [id]);

  const lastId = messages?.[messages.length - 1]?.id;
  useEffect(() => {
    if (!lastId) return;
    markReadLocal(id);
    api()
      .call('POST /api/conversations/:id/read', { params: { id }, body: { messageId: lastId } })
      .catch(() => {});
  }, [id, lastId]);

  const loadOlder = useCallback(async () => {
    const oldest = messages?.[0];
    if (!history?.hasMore || loadingOlder || !oldest) return;
    setLoadingOlder(true);
    try {
      const r = await api().call('GET /api/conversations/:id/messages', { params: { id }, query: { before: oldest.id, limit: 50 } });
      setHistory(id, r.messages, r.hasMore, false);
    } catch (e) {
      showToast('error', errorText(e));
    } finally {
      setLoadingOlder(false);
    }
  }, [history?.hasMore, id, loadingOlder, messages]);

  const items = useMemo<Item[]>(() => {
    const list = messages ?? [];
    const out: Item[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]!;
      const older = list[i - 1];
      const showAuthor = !older || older.author.kind !== m.author.kind || older.author.id !== m.author.id || !sameDay(older.createdAt, m.createdAt);
      out.push({ kind: 'msg', m, showAuthor, animateIn: m.createdAt > mountedAt });
      if (!older || !sameDay(older.createdAt, m.createdAt)) out.push({ kind: 'day', key: `day-${m.id}`, label: dayLabel(m.createdAt) });
    }
    return out;
  }, [messages, mountedAt]);

  const streamingBots = useMemo(() => new Set((messages ?? []).filter((m) => m.status === 'streaming' && m.author.kind === 'bot').map((m) => m.author.id)), [messages]);
  const typing = Object.entries(activity ?? {}).filter(([botId]) => !streamingBots.has(botId));
  const runningBotIds = new Set([...Object.keys(activity ?? {}), ...[...streamingBots].filter((x): x is string => !!x)]);
  const running = runningBotIds.size > 0;
  // Steering works when every running bot's harness supports it (spec 2: Codex/Claude steering).
  const steer = running && [...runningBotIds].every((botId) => !!instance?.harnesses.find((h) => h.id === bots[botId]?.harness)?.supportsSteer);

  async function onSend(p: SendPayload): Promise<boolean> {
    try {
      const msg = await api().call('POST /api/conversations/:id/messages', { params: { id }, body: p });
      upsertMessage(msg);
      setReplyTo(null);
      return true;
    } catch (e) {
      showToast('error', `Nicht gesendet: ${errorText(e)}`);
      return false;
    }
  }

  async function onStop() {
    haptic.warn();
    try {
      await api().call('POST /api/conversations/:id/stop', { params: { id } });
    } catch (e) {
      showToast('error', errorText(e));
    }
  }

  const openProfile = () => {
    if (!conv) return;
    if (bot) router.push({ pathname: '/bot/[id]', params: { id: bot.id } });
    else router.push({ pathname: '/group/[id]', params: { id: conv.id } });
  };

  if (!conv) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <IconButton name="chevron-left" label="Zurück" onPress={() => router.back()} />
        <Empty title="Chat nicht gefunden" text="Er wurde vielleicht gelöscht." />
      </View>
    );
  }

  const act = bot ? activity?.[bot.id] : undefined;
  const subtitle = isGroup
    ? typing.length
      ? `${bots[typing[0]![0]]?.name ?? 'Bot'} ${typing[0]![1] === 'working' ? 'arbeitet' : 'schreibt'} …`
      : members.map((b) => b.name).join(', ')
    : statusText(bot, act);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior="padding">
      <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: c.line, backgroundColor: c.bg }]}>
        <View style={styles.headerInner}>
          <IconButton name="chevron-left" label="Zurück" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <Press onPress={openProfile} style={styles.headerTitle} accessibilityRole="button" accessibilityLabel={`${conversationTitle(conv, bots)} – Profil öffnen`}>
            {isGroup ? <GroupAvatar appearances={members.slice(0, 2).map((b) => b.appearance)} size={38} /> : <BotAvatar appearance={bot?.appearance} state={avatarState(bot, act)} size={38} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt weight="600" numberOfLines={1}>
                {conversationTitle(conv, bots)}
              </Txt>
              <Txt variant="tiny" muted numberOfLines={1}>
                {subtitle}
              </Txt>
            </View>
          </Press>
          <IconButton name="more" label="Mehr" onPress={openProfile} />
        </View>
      </View>

      {!history?.loaded && !messages?.length ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Spinner />
        </View>
      ) : (
        <FlatList
          inverted
          data={items}
          keyExtractor={(it) => (it.kind === 'msg' ? it.m.id : it.key)}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <DayDivider label={item.label} />
            ) : (
              <MessageView
                message={item.m}
                isGroup={isGroup}
                showAuthor={item.showAuthor}
                animateIn={item.animateIn}
                onLongPress={(m) => {
                  haptic.select();
                  setActionMsg(m);
                }}
              />
            )
          }
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.4}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: space.sm, flexGrow: 1 }}
          ListHeaderComponent={
            typing.length ? (
              <View style={{ paddingHorizontal: space.lg, paddingVertical: 6, gap: 6 }}>
                {typing.map(([botId, a]) => (
                  <View key={botId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <BotAvatar appearance={bots[botId]?.appearance} state={a} size={26} />
                    {isGroup ? (
                      <Txt variant="small" muted>
                        {bots[botId]?.name}
                      </Txt>
                    ) : null}
                    <TypingDots />
                  </View>
                ))}
              </View>
            ) : undefined
          }
          ListFooterComponent={loadingOlder ? <View style={{ padding: space.lg }}><Spinner /></View> : undefined}
          ListEmptyComponent={
            <View style={{ transform: [{ scaleY: -1 }], flex: 1, justifyContent: 'center' }}>
              <Empty title={isGroup ? conv.title : `Schreib ${bot?.name ?? 'dem Bot'} etwas`} text={isGroup ? 'Erwähne Bots mit @Name, damit sie antworten.' : bot?.description || undefined}>
                {isGroup ? <GroupAvatar appearances={members.slice(0, 2).map((b) => b.appearance)} size={88} /> : <BotAvatar appearance={bot?.appearance} size={96} />}
              </Empty>
            </View>
          }
        />
      )}

      <View style={{ paddingBottom: kb ? space.sm : insets.bottom + space.sm, backgroundColor: c.bg }}>
        <Composer
          conversationId={id}
          bots={members}
          isGroup={isGroup}
          running={running}
          steer={steer}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={onSend}
          onStop={() => void onStop()}
          placeholder={isGroup ? 'Nachricht an die Gruppe …' : `Nachricht an ${bot?.name ?? 'Bot'} …`}
          modelLabel={bot ? `${harnessLabel(instance, bot.harness)} · ${bot.model}` : undefined}
          onModelPress={bot ? () => router.push({ pathname: '/bot/[id]', params: { id: bot.id, tab: 'model' } }) : undefined}
        />
      </View>

      <MessageActions message={actionMsg} onClose={() => setActionMsg(null)} onReply={setReplyTo} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  headerInner: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, gap: 2 },
  headerTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
});
