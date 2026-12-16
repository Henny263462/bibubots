import type { Message } from '@bibubots/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotAvatar, GroupAvatar } from '@/components/bot-avatar';
import { Composer, type SendPayload } from '@/components/composer';
import { DayDivider, MessageView, TypingBubble } from '@/components/message';
import { MessageActions } from '@/components/message-actions';
import { Empty, IconButton, Press, Spinner, Txt } from '@/components/ui';
import { hasVisibleContent } from '@/components/worklog';
import { avatarState, conversationBots, conversationTitle, harnessLabel, statusText } from '@/lib/bots';
import { dayLabel, sameDay } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { send } from '@/lib/realtime';
import { api, errorText } from '@/lib/session';
import { markReadLocal, setFocused, setHistory, showToast, upsertMessage, useApp } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

type MsgItem = {
  kind: 'msg';
  m: Message;
  groupFirst: boolean;
  groupLast: boolean;
  /** All messages of the bubble group incl. collapsed step-only ones (worklog link). */
  group: Message[];
  /** Message ids this row stands for (quote targets). */
  ids: string[];
  animateIn: boolean;
};
type Item = MsgItem | { kind: 'day'; key: string; label: string };

/** Consecutive messages of one author within this window form a bubble group. */
const GROUP_MS = 2 * 60 * 1000;

function sameRun(a: Message, b: Message): boolean {
  return (
    a.author.kind !== 'system' &&
    a.author.kind === b.author.kind &&
    a.author.id === b.author.id &&
    sameDay(a.createdAt, b.createdAt) &&
    Math.abs(new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) <= GROUP_MS
  );
}

/**
 * Chronological messages → list rows (newest first for the inverted list).
 * Bubbles of one author within ~2 min are grouped; done bot messages without visible
 * content collapse into their group (their steps count towards its "· N Schritte").
 */
function buildItems(list: Message[], inlineSteps: boolean, mountedAt: string): Item[] {
  const out: Item[] = [];
  let group: { shown: Message[]; all: Message[] } | null = null;
  const flush = () => {
    if (!group) return;
    const { shown, all } = group;
    const rows = shown.length ? shown : all.slice(-1);
    rows.forEach((m, k) => {
      const last = k === rows.length - 1;
      out.push({ kind: 'msg', m, groupFirst: k === 0, groupLast: last, group: all, ids: last ? all.map((x) => x.id) : [m.id], animateIn: m.createdAt > mountedAt });
    });
    group = null;
  };
  list.forEach((m, i) => {
    const prev = list[i - 1];
    if (!prev || !sameDay(prev.createdAt, m.createdAt)) {
      flush();
      out.push({ kind: 'day', key: `day-${m.id}`, label: dayLabel(m.createdAt) });
    }
    const tail = group?.all[group.all.length - 1];
    if (!group || !tail || !sameRun(tail, m)) {
      flush();
      group = { shown: [], all: [] };
    }
    group.all.push(m);
    if (hasVisibleContent(m, inlineSteps)) group.shown.push(m);
  });
  flush();
  return out.reverse();
}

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
  const inlineSteps = useApp((s) => s.settings?.showToolSteps ?? false);
  const reduced = useReducedMotion();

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

  const items = useMemo(() => buildItems(messages ?? [], inlineSteps, mountedAt), [messages, inlineSteps, mountedAt]);

  // Quote tap: scroll to the original (loading older pages if needed) and highlight it briefly.
  const listRef = useRef<FlatList<Item>>(null);
  const [jump, setJump] = useState<{ id: string; tries: number } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  useEffect(() => {
    if (!jump) return;
    const index = items.findIndex((it) => it.kind === 'msg' && it.ids.includes(jump.id));
    const hit = items[index];
    if (hit?.kind === 'msg') {
      listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !reduced });
      setJump(null);
      setHighlight(hit.m.id);
      return;
    }
    if (loadingOlder) return;
    if (!history?.hasMore || jump.tries >= 8) {
      setJump(null);
      showToast('info', 'Die Originalnachricht ist nicht mehr verfügbar.');
      return;
    }
    setJump({ id: jump.id, tries: jump.tries + 1 });
    void loadOlder();
  }, [jump, items, loadingOlder, history?.hasMore, loadOlder, reduced]);
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 1400);
    return () => clearTimeout(t);
  }, [highlight]);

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
          ref={listRef}
          inverted
          data={items}
          extraData={highlight}
          keyExtractor={(it) => (it.kind === 'msg' ? it.m.id : it.key)}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <DayDivider label={item.label} />
            ) : (
              <MessageView
                message={item.m}
                isGroup={isGroup}
                groupFirst={item.groupFirst}
                groupLast={item.groupLast}
                group={item.group}
                animateIn={item.animateIn}
                highlighted={item.m.id === highlight}
                onLongPress={(m) => {
                  haptic.select();
                  setActionMsg(m);
                }}
                onReply={setReplyTo}
                onQuotePress={(target) => setJump({ id: target, tries: 0 })}
              />
            )
          }
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
            setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !reduced }), 120);
          }}
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.4}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: space.sm, flexGrow: 1 }}
          ListHeaderComponent={
            typing.length ? (
              <View style={{ paddingBottom: 4 }}>
                {typing.map(([botId]) => (
                  <TypingBubble key={botId} botId={botId} showName={isGroup} />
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
