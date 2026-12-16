"use client";

import type { Conversation, Message } from "@bibubots/shared";
import { ArrowDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar, useBotAvatarState } from "@/components/bots/bot-avatar";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { cn, errorMessage, formatDayLabel, formatTime, startOfDay } from "@/lib/utils";
import { useApp, type Activity } from "@/store/app";
import { getSocket, loadLatestMessages } from "@/store/realtime";
import { MessageBody, MessageRow } from "./message-item";

type Item =
  | { type: "day"; key: string; label: string }
  | { type: "group"; key: string; authorKind: "user" | "bot"; authorId: string | null; messages: Message[] }
  | { type: "system"; key: string; message: Message };

const GROUP_GAP = 5 * 60_000;

function buildItems(messages: Message[]): Item[] {
  const out: Item[] = [];
  let lastDay = -1;
  for (const m of messages) {
    const t = Date.parse(m.createdAt);
    const day = startOfDay(new Date(t));
    if (day !== lastDay) {
      out.push({ type: "day", key: `d${day}`, label: formatDayLabel(m.createdAt) });
      lastDay = day;
    }
    if (m.author.kind === "system") {
      out.push({ type: "system", key: m.id, message: m });
      continue;
    }
    const prev = out[out.length - 1];
    if (
      prev?.type === "group" &&
      prev.authorKind === m.author.kind &&
      prev.authorId === m.author.id &&
      t - Date.parse(prev.messages[prev.messages.length - 1]!.createdAt) < GROUP_GAP
    ) {
      prev.messages.push(m);
    } else {
      out.push({ type: "group", key: m.id, authorKind: m.author.kind, authorId: m.author.id, messages: [m] });
    }
  }
  return out;
}

function BotName({ botId, time }: { botId: string | null; time: string }) {
  const name = useApp((s) => (botId ? (s.bots[botId]?.name ?? "Bot") : "Bot"));
  return (
    <div className="mb-1 flex items-baseline gap-2">
      <span className="text-[13.5px] font-semibold">{name}</span>
      <span className="text-[11.5px] text-muted">{formatTime(time)}</span>
    </div>
  );
}

function TypingRow({ botId, activity }: { botId: string; activity: Activity }) {
  const name = useApp((s) => s.bots[botId]?.name ?? "Bot");
  const state = useBotAvatarState(botId);
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="flex items-center gap-3 py-1.5"
    >
      <BotAvatar botId={botId} size={32} />
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <span>
          {name} {activity === "working" || state === "working" ? "arbeitet" : "denkt nach"}
        </span>
        <span className="inline-flex gap-0.5">
          <span className="typing-dot size-1 rounded-full bg-current" />
          <span className="typing-dot size-1 rounded-full bg-current" />
          <span className="typing-dot size-1 rounded-full bg-current" />
        </span>
      </div>
    </motion.div>
  );
}

export function MessageList({ conversation }: { conversation: Conversation }) {
  const convId = conversation.id;
  const cm = useApp((s) => s.convMessages[convId]);
  const ids = cm?.ids;
  const messages = useApp(useShallow((s) => (ids ?? []).map((id) => s.messages[id]).filter((m): m is Message => !!m)));
  const meId = useApp((s) => s.user?.id);
  const activity = useApp((s) => s.activity[convId]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const restore = useRef<{ height: number; top: number } | null>(null);
  const mountedAt = useRef(Date.now());
  const [atBottom, setAtBottom] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // initial load
  useEffect(() => {
    if (cm?.loaded) return;
    setError(null);
    loadLatestMessages(convId).catch((err) => setError(errorMessage(err)));
  }, [convId, cm?.loaded]);

  const items = useMemo(() => buildItems(messages), [messages]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Only the user scrolling up releases the pin. Content growing between a
  // programmatic scroll and its scroll event must not un-stick the list.
  const lastTop = useRef(0);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (dist < 80) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
    setAtBottom(dist < 200);
  };

  // Keep pinned to the bottom while content grows (streaming, images loading).
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const ro = new ResizeObserver(() => {
      if (stick.current && !restore.current) scrollToBottom();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [scrollToBottom]);

  // New messages: stick to bottom if we were there, or if I sent it.
  const lastId = messages[messages.length - 1]?.id;
  const lastMine = messages[messages.length - 1]?.author.kind === "user";
  useLayoutEffect(() => {
    if (restore.current) return;
    if (stick.current || lastMine) {
      stick.current = true;
      scrollToBottom();
    }
  }, [lastId, lastMine, scrollToBottom]);

  // Restore position after prepending older messages.
  const firstId = messages[0]?.id;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const r = restore.current;
    if (!el || !r) return;
    el.scrollTop = el.scrollHeight - r.height + r.top;
    restore.current = null;
  }, [firstId]);

  // Load older when the top sentinel becomes visible.
  const loadOlder = useCallback(async () => {
    const st = useApp.getState();
    const cur = st.convMessages[convId];
    const el = scrollRef.current;
    if (!cur?.hasMore || loadingOlder || !el) return;
    const before = cur.ids.find((id) => !id.startsWith("local_"));
    if (!before) return;
    setLoadingOlder(true);
    try {
      const res = await api.call("GET /api/conversations/:id/messages", { params: { id: convId }, query: { before, limit: 50 } });
      restore.current = { height: el.scrollHeight, top: el.scrollTop };
      st.upsertMessages(res.messages, { conversationId: convId, hasMore: res.hasMore, older: true });
      if (!res.messages.length) restore.current = null;
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }, [convId, loadingOlder]);

  useEffect(() => {
    const el = topRef.current;
    const root = scrollRef.current;
    if (!el || !root) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && void loadOlder(), { root, rootMargin: "400px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadOlder, cm?.hasMore]);

  // Mark as read while visible.
  useEffect(() => {
    if (!lastId || lastId.startsWith("local_")) return;
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      const c = useApp.getState().conversations[convId];
      useApp.getState().markRead(convId);
      getSocket()?.send({ type: "conversation.read", conversationId: convId, messageId: lastId });
      if (c && c.unread > 0) void api.call("POST /api/conversations/:id/read", { params: { id: convId }, body: { messageId: lastId } }).catch(() => {});
    };
    const t = setTimeout(mark, 350);
    document.addEventListener("visibilitychange", mark);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [convId, lastId]);

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      toast("Die Nachricht ist weiter oben im Verlauf.");
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.animate([{ backgroundColor: "var(--hover)" }, { backgroundColor: "transparent" }], { duration: 1200, easing: "ease-out" });
  }, []);

  const streamingBots = new Set(messages.filter((m) => m.status === "streaming" && m.author.kind === "bot").map((m) => m.author.id));
  const typing = Object.entries(activity ?? {}).filter(([botId]) => !streamingBots.has(botId));

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={onScroll} className="scroll-area h-full">
        <div ref={contentRef} className="mx-auto flex min-h-full max-w-[780px] flex-col justify-end px-4 pt-6 pb-4 md:px-6">
          <div ref={topRef} />
          {cm?.hasMore || loadingOlder ? (
            <div className="flex justify-center py-3 text-muted">
              <Spinner className="size-4" />
            </div>
          ) : null}
          {!cm?.loaded ? (
            <div className="flex flex-1 items-center justify-center py-20 text-muted">{error ? <span className="text-[13px]">{error}</span> : <Spinner className="size-5" />}</div>
          ) : messages.length === 0 ? (
            <EmptyConversation conversation={conversation} />
          ) : null}

          {items.map((item) => {
            if (item.type === "day") {
              return (
                <div key={item.key} className="sticky top-2 z-[5] my-4 flex justify-center">
                  <span className="rounded-full border border-border bg-bg/90 px-3 py-1 text-[11.5px] font-medium text-muted backdrop-blur">{item.label}</span>
                </div>
              );
            }
            if (item.type === "system") {
              return (
                <div key={item.key} className="my-2 flex justify-center px-6 text-center">
                  <div className="max-w-md text-[12.5px] text-muted">
                    <MessageBody message={item.message} variant="bot" />
                  </div>
                </div>
              );
            }
            const mine = item.authorKind === "user" && item.authorId === meId;
            if (mine || item.authorKind === "user") {
              return (
                <div key={item.key} className="mt-3 flex flex-col gap-1">
                  {item.messages.map((m, i) => (
                    <MessageRow key={m.id} message={m} mine showTime={i === item.messages.length - 1} onJump={jumpTo} animateIn={Date.parse(m.createdAt) > mountedAt.current - 1500} />
                  ))}
                </div>
              );
            }
            return (
              <div key={item.key} className="mt-4 flex gap-3">
                <div className="w-8 shrink-0 pt-0.5">{item.authorId ? <BotAvatar botId={item.authorId} size={32} /> : null}</div>
                <div className="min-w-0 flex-1">
                  <BotName botId={item.authorId} time={item.messages[0]!.createdAt} />
                  <div className="flex flex-col gap-2.5">
                    {item.messages.map((m) => (
                      <MessageRow key={m.id} message={m} mine={false} showTime={false} onJump={jumpTo} animateIn={Date.parse(m.createdAt) > mountedAt.current - 1500} />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}

          <AnimatePresence initial={false}>
            {typing.map(([botId, act]) => (
              <TypingRow key={botId} botId={botId} activity={act} />
            ))}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {!atBottom ? (
          <motion.button
            initial={{ opacity: 0, y: 6, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 6, x: "-50%" }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              stick.current = true;
              scrollToBottom(true);
            }}
            className={cn("absolute bottom-3 left-1/2 inline-flex size-9 items-center justify-center rounded-full border border-border bg-bg text-fg shadow-pop hover:bg-surface")}
            aria-label="Zur neuesten Nachricht"
          >
            <ArrowDown className="size-4" />
          </motion.button>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function EmptyConversation({ conversation }: { conversation: Conversation }) {
  const bot = useApp((s) => (conversation.botId ? s.bots[conversation.botId] : undefined));
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
      {bot ? <BotAvatar botId={bot.id} size={88} /> : null}
      <div className="text-[17px] font-semibold">{bot ? `Hallo, ich bin ${bot.name}.` : conversation.title}</div>
      <p className="max-w-sm text-[13.5px] text-muted">
        {bot ? bot.description || "Schreib mir, wobei ich dir helfen kann." : "Erwähne einen Bot mit @, damit er antwortet."}
      </p>
    </div>
  );
}
