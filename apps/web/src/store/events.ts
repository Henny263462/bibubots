"use client";

import type { Message, ServerEvent } from "@bibubots/shared";
import type { StoreApi } from "zustand";
import { plainPreview } from "@/lib/utils";
import type { AppState } from "./types";

type Set = StoreApi<AppState>["setState"];
type Get = () => AppState;
type PlaceMessage = (s: AppState, m: Message, messages: Record<string, Message>) => Pick<AppState, "convMessages" | "taskMessages">;

export function previewOf(m: Message): string {
  for (const p of m.parts) {
    if (p.type === "text" && p.text.trim()) return plainPreview(p.text);
  }
  for (const p of m.parts) {
    if (p.type === "attachment") return `📎 ${p.name}`;
    if (p.type === "task") return "Auftrag gestartet";
    if (p.type === "approval") return "Freigabe nötig";
    if (p.type === "suggestion") return `Vorschlag: ${p.name}`;
    if (p.type === "notice") return p.text;
    if (p.type === "tool") return p.title;
  }
  return "";
}

// ---------- Activity freshness ----------
// "bot.activity" can get lost (reconnects, crashed runs). Every entry remembers when it was last
// confirmed; entries without any sign of life for ACTIVITY_STALE_MS are dropped.
const ACTIVITY_STALE_MS = 90_000;
const activitySeen = new Map<string, number>();
const seenKey = (conversationId: string, botId: string) => `${conversationId}\u0000${botId}`;
let pruneTimer: ReturnType<typeof setInterval> | null = null;

function withoutActivity(activity: AppState["activity"], conversationId: string, botId: string): AppState["activity"] | null {
  const conv = activity[conversationId];
  if (!conv || !(botId in conv)) return null;
  activitySeen.delete(seenKey(conversationId, botId));
  const next = { ...conv };
  delete next[botId];
  return { ...activity, [conversationId]: next };
}

export function clearActivitySeen() {
  activitySeen.clear();
}

/** The store's `applyEvent`: folds a realtime server event into the state. */
export function createApplyEvent(set: Set, get: Get, placeMessage: PlaceMessage) {
  /** Drops activity entries that went quiet for too long. */
  const pruneActivity = () => {
    const now = Date.now();
    const st = get();
    let activity = st.activity;
    let any = false;
    for (const [convId, conv] of Object.entries(st.activity)) {
      for (const botId of Object.keys(conv)) {
        any = true;
        const seen = activitySeen.get(seenKey(convId, botId)) ?? 0;
        if (now - seen < ACTIVITY_STALE_MS) continue;
        // Still streaming a message here: the bot is alive, just quiet (long tool call).
        const ids = st.convMessages[convId]?.ids ?? [];
        const streaming = ids.slice(-30).some((id) => {
          const m = st.messages[id];
          return m?.status === "streaming" && m.author.kind === "bot" && m.author.id === botId;
        });
        if (streaming) continue;
        activity = withoutActivity(activity, convId, botId) ?? activity;
      }
    }
    if (activity !== st.activity) set({ activity });
    if (!any && pruneTimer) {
      clearInterval(pruneTimer);
      pruneTimer = null;
    }
  };
  const touchActivity = (conversationId: string, botId: string) => {
    activitySeen.set(seenKey(conversationId, botId), Date.now());
    if (!pruneTimer && typeof window !== "undefined") pruneTimer = setInterval(pruneActivity, 10_000);
  };

  return function applyEvent(e: ServerEvent) {
    const s = get();
    switch (e.type) {
      case "hello":
        return;
      case "message.created":
      case "message.updated": {
        s.upsertMessage(e.message);
        if (e.type === "message.created" && !e.message.taskId) {
          const c = s.conversations[e.message.conversationId];
          if (c) {
            const mine = e.message.author.kind === "user";
            const active = s.activeConversationId === c.id && typeof document !== "undefined" && document.visibilityState === "visible";
            s.upsertConversation({
              ...c,
              lastMessageAt: e.message.createdAt,
              lastMessagePreview: previewOf(e.message) || c.lastMessagePreview,
              unread: mine || active ? c.unread : c.unread + 1,
            });
          }
        }
        if (e.message.author.kind === "bot" && e.message.author.id && !e.message.taskId) {
          const { conversationId } = e.message;
          const botId = e.message.author.id;
          // A finished bubble does not end the turn (the bot may send more): only "bot.activity" idle
          // (always sent when a run ends) or the stale timeout clear it, so the status doesn't flicker.
          if (get().activity[conversationId]?.[botId]) touchActivity(conversationId, botId);
        }
        if (e.type === "message.updated" && e.message.status !== "streaming" && e.message.author.kind === "bot" && !e.message.taskId) {
          const c = s.conversations[e.message.conversationId];
          const preview = previewOf(e.message);
          if (c && preview && c.lastMessageAt && Date.parse(e.message.createdAt) >= Date.parse(c.lastMessageAt)) {
            s.upsertConversation({ ...c, lastMessagePreview: preview });
          }
        }
        return;
      }
      case "message.delta": {
        const deltaBot = s.messages[e.messageId]?.author.id ?? s.conversations[e.conversationId]?.botId;
        if (deltaBot && s.activity[e.conversationId]?.[deltaBot]) touchActivity(e.conversationId, deltaBot);
        set((st) => {
          let m = st.messages[e.messageId];
          if (!m) {
            const c = st.conversations[e.conversationId];
            m = {
              id: e.messageId,
              conversationId: e.conversationId,
              taskId: null,
              author: { kind: "bot", id: c?.botId ?? null },
              replyToId: null,
              parts: [],
              reactions: [],
              status: "streaming",
              createdAt: new Date().toISOString(),
            };
          }
          const parts = m.parts.slice();
          while (parts.length <= e.partIndex) parts.push({ type: e.partType, text: "" });
          const p = parts[e.partIndex]!;
          if (p.type === "text" || p.type === "thinking") parts[e.partIndex] = { ...p, text: p.text + e.text };
          else parts[e.partIndex] = { type: e.partType, text: e.text };
          const next = { ...m, parts, status: "streaming" as const };
          const messages = { ...st.messages, [next.id]: next };
          return { messages, ...placeMessage(st, next, messages) };
        });
        return;
      }
      case "message.deleted":
        s.removeMessage(e.messageId);
        return;
      case "reactions.changed": {
        const m = s.messages[e.messageId];
        if (m) set((st) => ({ messages: { ...st.messages, [m.id]: { ...m, reactions: e.reactions } } }));
        return;
      }
      case "conversation.updated":
        s.upsertConversation(e.conversation);
        return;
      case "conversation.deleted":
        s.removeConversation(e.conversationId);
        return;
      case "bot.updated":
        s.upsertBot(e.bot);
        return;
      case "user.updated":
        if (s.user?.id === e.user.id) s.setUser(e.user);
        return;
      case "bot.deleted":
        s.removeBot(e.botId);
        return;
      case "task.updated":
        s.upsertTask(e.task);
        return;
      case "approval.updated":
        s.upsertApproval(e.approval);
        return;
      case "routine.updated":
        // routines live in react-query; the realtime hook invalidates them.
        return;
      case "screen.updated":
        s.upsertScreen(e.screen);
        return;
      case "screen.deleted":
        set((st) => {
          if (!st.screens[e.screenId]) return st;
          const screens = { ...st.screens };
          delete screens[e.screenId];
          return { screens };
        });
        return;
      case "harness.auth":
        set((st) => ({ harnessAuth: { ...st.harnessAuth, ...Object.fromEntries(e.states.map((h) => [h.harness, h])) } }));
        return;
      case "harness.login.prompt": {
        const prev = s.logins[e.loginId];
        s.setLogin({
          loginId: e.loginId,
          harness: e.harness,
          text: e.text,
          needsInput: e.needsInput,
          url: e.url ?? prev?.url,
          code: e.code ?? prev?.code,
        });
        return;
      }
      case "harness.login.done": {
        const prev = s.logins[e.loginId];
        s.setLogin({
          loginId: e.loginId,
          harness: e.harness,
          text: prev?.text ?? "",
          needsInput: false,
          url: prev?.url,
          code: prev?.code,
          done: { ok: e.ok, detail: e.detail },
        });
        return;
      }
      case "bot.activity":
        if (e.activity === "idle") activitySeen.delete(seenKey(e.conversationId, e.botId));
        else touchActivity(e.conversationId, e.botId);
        set((st) => {
          const conv = { ...(st.activity[e.conversationId] ?? {}) };
          if (e.activity === "idle") delete conv[e.botId];
          else conv[e.botId] = e.activity;
          return { activity: { ...st.activity, [e.conversationId]: conv } };
        });
        return;
      case "toast":
        // handled by the realtime hook (sonner)
        return;
    }
  };
}
