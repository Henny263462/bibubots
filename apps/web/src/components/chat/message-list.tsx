"use client";

import type { Conversation, Message } from "@bibubots/shared";
import { ArrowDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { cn, errorMessage, formatDayLabel, startOfDay } from "@/lib/utils";
import { useApp } from "@/store/app";
import { getSocket, loadLatestMessages } from "@/store/realtime";
import { botLayout, MessageBody, MessageRow, StackFooter } from "./message-item";
import { useLinger, useWorkingBots, WorkStatus } from "./work-status";
import { stepParts } from "./worklog";

type Item =
  | { type: "day"; key: string; label: string }
  | { type: "group"; key: string; authorKind: "user" | "bot"; authorId: string | null; messages: Message[] }
  | { type: "system"; key: string; message: Message };

/** Consecutive messages from the same author within this window stack into one bubble group. */
const GROUP_GAP = 2 * 60_000;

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

// Stable objects so memoized rows don't re-render just because the list did.
const POS = {
  solo: { first: true, last: true },
  first: { first: true, last: false },
  middle: { first: false, last: false },
  last: { first: false, last: true },
} as const;

function stackPos(i: number, n: number) {
  return n === 1 ? POS.solo : i === 0 ? POS.first : i === n - 1 ? POS.last : POS.middle;
}

function BotName({ botId }: { botId: string | null }) {
  const name = useApp((s) => (botId ? (s.bots[botId]?.name ?? "Bot") : "Bot"));
  return <div className="mb-0.5 truncate pl-10 text-[12px] leading-4 font-medium text-muted">{name}</div>;
}

export function MessageList({ conversation }: { conversation: Conversation }) {
  const convId = conversation.id;
  const cm = useApp((s) => s.convMessages[convId]);
  const ids = cm?.ids;
  const messages = useApp(useShallow((s) => (ids ?? []).map((id) => s.messages[id]).filter((m): m is Message => !!m)));
  const showSteps = useApp((s) => s.settings?.showToolSteps ?? false);
  const renderKeys = useApp((s) => s.renderKeys);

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
  /** Fetches one older page (shared by infinite scroll and reply jumps). Resolves false at the start. */
  const inflight = useRef<Promise<boolean> | null>(null);
  const fetchOlder = useCallback((): Promise<boolean> => {
    if (inflight.current) return inflight.current;
    const st = useApp.getState();
    const cur = st.convMessages[convId];
    const el = scrollRef.current;
    const before = cur?.ids.find((id) => !id.startsWith("local_"));
    if (!cur?.hasMore || !el || !before) return Promise.resolve(false);
    const p = (async () => {
      setLoadingOlder(true);
      try {
        const res = await api.call("GET /api/conversations/:id/messages", { params: { id: convId }, query: { before, limit: 50 } });
        restore.current = { height: el.scrollHeight, top: el.scrollTop };
        useApp.getState().upsertMessages(res.messages, { conversationId: convId, hasMore: res.hasMore, older: true });
        if (!res.messages.length) restore.current = null;
        return res.hasMore && res.messages.length > 0;
      } finally {
        setLoadingOlder(false);
        inflight.current = null;
      }
    })();
    inflight.current = p;
    return p;
  }, [convId]);

  const loadOlder = useCallback(async () => {
    try {
      await fetchOlder();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }, [fetchOlder]);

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

  // Reply quotes: scroll to the original (loading older pages if needed) and briefly highlight it.
  const jumping = useRef(false);
  const jumpTo = useCallback(
    async (id: string) => {
      const highlight = (el: HTMLElement) => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const bubbles = [...el.querySelectorAll<HTMLElement>("[data-bubble]")];
        for (const t of bubbles.length ? bubbles : [el]) {
          t.animate(
            [{ boxShadow: "0 0 0 2px color-mix(in srgb, var(--fg) 45%, transparent)" }, { boxShadow: "0 0 0 2px transparent" }],
            { duration: 1600, easing: "ease-out" },
          );
        }
      };
      const found = document.getElementById(`msg-${id}`);
      if (found) return highlight(found);
      if (jumping.current) return;
      jumping.current = true;
      const t = toast.loading("Suche die Nachricht …");
      try {
        for (let page = 0; page < 30; page++) {
          if (useApp.getState().convMessages[convId]?.ids.includes(id)) break;
          if (!(await fetchOlder())) break;
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const el = document.getElementById(`msg-${id}`);
        toast.dismiss(t);
        if (el) highlight(el);
        else toast("Die Nachricht wurde nicht gefunden.");
      } catch (err) {
        toast.dismiss(t);
        toast.error(errorMessage(err));
      } finally {
        jumping.current = false;
      }
    },
    [convId, fetchOlder],
  );

  // Short gaps between two bubbles of one turn must not blink the status line.
  const working = useLinger(useWorkingBots(convId).botIds.length > 0, 1200);

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={onScroll} className="scroll-area h-full">
        <div ref={contentRef} className="relative mx-auto flex min-h-full max-w-[780px] flex-col justify-end px-4 pt-6 pb-12 md:px-6">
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
                <div key={item.key} role="separator" aria-label={item.label} className="my-5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-[11.5px] font-medium text-muted">{item.label}</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              );
            }
            if (item.type === "system") {
              return (
                <div key={item.key} className="my-2 flex justify-center px-6 text-center">
                  <div className="max-w-md text-[12.5px] text-muted">
                    <MessageBody message={item.message} variant="plain" />
                  </div>
                </div>
              );
            }
            const n = item.messages.length;
            if (item.authorKind === "user") {
              return (
                <div key={renderKeys[item.key] ?? item.key} className="mt-3.5 flex flex-col gap-0.5">
                  {item.messages.map((m, i) => (
                    <MessageRow key={renderKeys[m.id] ?? m.id} message={m} mine pos={stackPos(i, n)} onJump={jumpTo} animateIn={Date.parse(m.createdAt) > mountedAt.current - 1500} />
                  ))}
                  <StackFooter side="right" last={item.messages[n - 1]!} />
                </div>
              );
            }
            const groupKey = item.messages.map((m) => m.id).join(",");
            const groupIds = item.messages.map((m) => m.id);
            const groupSteps = item.messages.reduce((sum, m) => sum + stepParts(m.parts).length, 0);
            // The avatar sits next to the last row that shows something (a running turn or a
            // step-only message shows nothing; its steps still count for the stack's worklog).
            let avatarAt = -1;
            for (let i = n - 1; i >= 0; i--) {
              if (botLayout(item.messages[i]!, showSteps).visible) {
                avatarAt = i;
                break;
              }
            }
            const lastMsg = item.messages[n - 1]!;
            // Nothing visible yet and still running: WorkStatus shows it.
            if (avatarAt === -1 && lastMsg.status === "streaming") return null;
            return (
              <div key={item.key} className="group/stack mt-3.5 flex flex-col gap-0.5">
                {conversation.kind === "group" ? <BotName botId={item.authorId} /> : null}
                {item.messages.map((m, i) => (
                  <MessageRow
                    key={m.id}
                    message={m}
                    mine={false}
                    pos={stackPos(i, n)}
                    showAvatar={i === avatarAt}
                    groupKey={groupKey}
                    groupSteps={groupSteps}
                    onJump={jumpTo}
                    animateIn={Date.parse(m.createdAt) > mountedAt.current - 1500}
                  />
                ))}
                <StackFooter
                  side="left"
                  last={avatarAt === -1 ? lastMsg : item.messages[avatarAt]!}
                  ids={groupIds}
                  steps={groupSteps}
                  running={item.messages.some((m) => m.status === "streaming")}
                  avatarBotId={avatarAt === -1 ? item.authorId : null}
                />
              </div>
            );
          })}

          {/* Fixed slot in the bottom padding: the status line never moves the chat. */}
          <div className="pointer-events-none absolute inset-x-4 bottom-2.5 md:inset-x-6">
            <AnimatePresence initial={false}>{working ? <WorkStatus key="work" conversationId={convId} /> : null}</AnimatePresence>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {!atBottom ? (
          <motion.button
            initial={{ opacity: 0, y: 6, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 6, x: "-50%" }}
            transition={{ type: "spring", stiffness: 700, damping: 38 }}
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
