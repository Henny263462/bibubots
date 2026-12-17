"use client";

import type { Activity, AppState, PanelTab, SocketStatus } from "./types";
import type { Approval, Message, MessagePart } from "@bibubots/shared";
import { create } from "zustand";
import { clearActivitySeen, createApplyEvent } from "./events";

export type { Activity, AppState, ConvMessages, LoginState, PanelTab, SettingsTab, SocketStatus } from "./types";
export { previewOf } from "./events";

const DRAFTS_KEY = "bibu-drafts";
const PANEL_KEY = "bibu-panel";

function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

let draftTimer: ReturnType<typeof setTimeout> | null = null;
function persistDrafts(drafts: Record<string, string>) {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      const clean = Object.fromEntries(Object.entries(drafts).filter(([, v]) => v.trim().length > 0));
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(clean));
    } catch {}
  }, 300);
}


const byIdMap = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x])) as Record<string, T>;

function sortIds(ids: string[], messages: Record<string, Message>) {
  return [...ids].sort((a, b) => {
    const ma = messages[a];
    const mb = messages[b];
    const ta = ma ? Date.parse(ma.createdAt) : 0;
    const tb = mb ? Date.parse(mb.createdAt) : 0;
    return ta - tb || (a < b ? -1 : a > b ? 1 : 0);
  });
}

function insertSorted(ids: string[], id: string, messages: Record<string, Message>) {
  if (ids.includes(id)) return ids;
  const m = messages[id];
  const t = m ? Date.parse(m.createdAt) : Date.now();
  let i = ids.length;
  while (i > 0) {
    const prev = messages[ids[i - 1]!];
    if (!prev || Date.parse(prev.createdAt) <= t) break;
    i--;
  }
  const next = ids.slice();
  next.splice(i, 0, id);
  return next;
}

/** The optimistic message (still sending) that `m` — a user message new to the client — confirms. */
function pendingCopyOf(s: AppState, m: Message): string | null {
  if (m.author.kind !== "user" || m.taskId) return null;
  const ids = s.convMessages[m.conversationId]?.ids ?? [];
  const sig = signature(m);
  return ids.find((id) => s.outbox[id] === "sending" && s.messages[id] && signature(s.messages[id]!) === sig) ?? null;
}

function signature(m: Message) {
  return JSON.stringify(m.parts.map((p) => (p.type === "text" ? p.text.trim() : p.type === "attachment" ? p.attachmentId : p.type)).sort());
}

/** Replace an optimistic message by the server's copy: same list slot, same render key. */
function swapOptimistic(s: AppState, localId: string, real: Message): Partial<AppState> {
  const messages = { ...s.messages, [real.id]: real };
  delete messages[localId];
  const outbox = { ...s.outbox };
  delete outbox[localId];
  const cur = s.convMessages[real.conversationId];
  const convMessages = cur
    ? { ...s.convMessages, [real.conversationId]: { ...cur, ids: sortIds(cur.ids.map((id) => (id === localId ? real.id : id)), messages) } }
    : s.convMessages;
  return { messages, outbox, convMessages, renderKeys: { ...s.renderKeys, [real.id]: s.renderKeys[localId] ?? localId } };
}

const initial = () => ({
  status: "loading" as const,
  user: null,
  settings: null,
  instance: null,
  harnessAuth: {},
  bots: {},
  conversations: {},
  approvals: {},
  tasks: {},
  screens: {},
  messages: {},
  convMessages: {},
  taskMessages: {},
  outbox: {},
  renderKeys: {},
  activity: {},
  logins: {},
  socket: "connecting" as SocketStatus,
  activeConversationId: null,
  drafts: load<Record<string, string>>(DRAFTS_KEY, {}),
  replyTo: {},
  panelOpen: load<boolean>(PANEL_KEY, true),
  sheetOpen: false,
  panelTab: "profile" as PanelTab,
  panelBotId: null,
  taskDrawerId: null,
  worklogMessageIds: null,
  createBotOpen: false,
  settingsTab: null,
  createGroupOpen: false,
});

export const useApp = create<AppState>()((set, get) => {
  /** Insert/update a message into the right lists (chat or task transcript). */
  const placeMessage = (s: AppState, m: Message, messages: Record<string, Message>) => {
    let convMessages = s.convMessages;
    let taskMessages = s.taskMessages;
    if (m.taskId) {
      const cur = taskMessages[m.taskId];
      if (cur) taskMessages = { ...taskMessages, [m.taskId]: insertSorted(cur, m.id, messages) };
    } else {
      const cur = convMessages[m.conversationId];
      if (cur) convMessages = { ...convMessages, [m.conversationId]: { ...cur, ids: insertSorted(cur.ids, m.id, messages) } };
    }
    return { convMessages, taskMessages };
  };

  const applyEvent = createApplyEvent(set, get, placeMessage);

  return {
    ...initial(),

    hydrate(b) {
      set((s) => {
        const approvals: Record<string, Approval> = {};
        // keep decided approvals we already know; replace pending with server truth
        for (const a of Object.values(s.approvals)) if (a.status !== "pending") approvals[a.id] = a;
        for (const a of b.pendingApprovals) approvals[a.id] = a;
        return {
          status: "ready",
          user: b.user,
          settings: b.settings,
          instance: b.instance,
          harnessAuth: Object.fromEntries(b.harnessAuth.map((h) => [h.harness, h])),
          bots: byIdMap(b.bots),
          conversations: byIdMap(b.conversations),
          approvals,
        };
      });
    },

    applyEvent,

    setSocket(socket) {
      set({ socket });
    },

    setActiveConversation(id) {
      set({ activeConversationId: id });
    },

    upsertBot(b) {
      set((s) => ({ bots: { ...s.bots, [b.id]: b } }));
    },
    removeBot(id) {
      set((s) => {
        const bots = { ...s.bots };
        delete bots[id];
        return { bots };
      });
    },
    upsertConversation(c) {
      set((s) => ({ conversations: { ...s.conversations, [c.id]: c } }));
    },
    removeConversation(id) {
      set((s) => {
        const conversations = { ...s.conversations };
        delete conversations[id];
        return { conversations };
      });
    },
    upsertApproval(a) {
      set((s) => ({ approvals: { ...s.approvals, [a.id]: a } }));
    },
    upsertTask(t) {
      set((s) => ({ tasks: { ...s.tasks, [t.id]: t } }));
    },
    upsertScreen(sc) {
      set((s) => ({ screens: { ...s.screens, [sc.id]: sc } }));
    },

    upsertMessages(list, opts = {}) {
      set((s) => {
        const messages = { ...s.messages };
        for (const m of list) messages[m.id] = m;
        const convMessages = { ...s.convMessages };
        const taskMessages = { ...s.taskMessages };
        if (opts.conversationId) {
          const cur = convMessages[opts.conversationId];
          const incoming = list.filter((m) => !m.taskId).map((m) => m.id);
          // keep optimistic + already-known ids that are newer when replacing
          const base = opts.replace || !cur ? [] : cur.ids;
          const keep = opts.replace && cur ? cur.ids.filter((id) => s.outbox[id]) : [];
          const ids = sortIds(Array.from(new Set([...base, ...keep, ...incoming])), messages);
          convMessages[opts.conversationId] = {
            ids,
            loaded: true,
            hasMore: opts.older || !cur || opts.replace ? (opts.hasMore ?? false) : cur.hasMore,
          };
        } else {
          for (const m of list) {
            const placed = placeMessage({ ...s, convMessages, taskMessages } as AppState, m, messages);
            Object.assign(convMessages, placed.convMessages);
            Object.assign(taskMessages, placed.taskMessages);
          }
        }
        return { messages, convMessages, taskMessages };
      });
    },

    upsertMessage(m) {
      set((s) => {
        // My own message echoed by the server (often before the POST returns): take the place of
        // its optimistic copy instead of showing it twice.
        const local = !s.messages[m.id] ? pendingCopyOf(s, m) : null;
        if (local) return swapOptimistic(s, local, m);
        const messages = { ...s.messages, [m.id]: m };
        return { messages, ...placeMessage(s, m, messages) };
      });
    },

    removeMessage(id) {
      set((s) => {
        const m = s.messages[id];
        if (!m) return {};
        const messages = { ...s.messages };
        delete messages[id];
        const convMessages = { ...s.convMessages };
        const cur = convMessages[m.conversationId];
        if (cur) convMessages[m.conversationId] = { ...cur, ids: cur.ids.filter((x) => x !== id) };
        const taskMessages = { ...s.taskMessages };
        if (m.taskId && taskMessages[m.taskId]) taskMessages[m.taskId] = taskMessages[m.taskId]!.filter((x) => x !== id);
        const outbox = { ...s.outbox };
        delete outbox[id];
        return { messages, convMessages, taskMessages, outbox };
      });
    },

    setTaskMessages(taskId, list) {
      set((s) => {
        const messages = { ...s.messages };
        for (const m of list) messages[m.id] = m;
        const known = s.taskMessages[taskId] ?? [];
        const ids = sortIds(Array.from(new Set([...known, ...list.map((m) => m.id)])), messages);
        return { messages, taskMessages: { ...s.taskMessages, [taskId]: ids } };
      });
    },

    addOptimistic(m) {
      set((s) => {
        const messages = { ...s.messages, [m.id]: m };
        const cur = s.convMessages[m.conversationId] ?? { ids: [], hasMore: false, loaded: false };
        return {
          messages,
          outbox: { ...s.outbox, [m.id]: "sending" },
          convMessages: { ...s.convMessages, [m.conversationId]: { ...cur, ids: [...cur.ids, m.id] } },
        };
      });
    },

    resolveOptimistic(localId, real) {
      if (!real) {
        set((s) => ({ outbox: { ...s.outbox, [localId]: "failed" } }));
        return;
      }
      set((s) => (s.messages[localId] && !s.messages[real.id] ? swapOptimistic(s, localId, real) : {}));
      if (get().messages[localId]) get().removeMessage(localId);
      get().upsertMessage(real);
    },

    setSettings(settings) {
      set({ settings });
    },

    setDraft(conversationId, text) {
      const drafts = { ...get().drafts, [conversationId]: text };
      set({ drafts });
      persistDrafts(drafts);
    },

    setReplyTo(conversationId, messageId) {
      set((s) => ({ replyTo: { ...s.replyTo, [conversationId]: messageId } }));
    },

    setPanel(p) {
      set(p);
      if (p.panelOpen !== undefined) {
        try {
          localStorage.setItem(PANEL_KEY, JSON.stringify(p.panelOpen));
        } catch {}
      }
    },

    openTask(id) {
      set({ taskDrawerId: id });
    },
    openWorklog(ids) {
      set({ worklogMessageIds: ids === null ? null : Array.isArray(ids) ? ids : [ids] });
    },
    openSettings(tab) {
      set({ settingsTab: tab });
    },
    setCreateBotOpen(v) {
      set({ createBotOpen: v });
    },
    setCreateGroupOpen(v) {
      set({ createGroupOpen: v });
    },

    markRead(conversationId) {
      const c = get().conversations[conversationId];
      if (c && c.unread > 0) get().upsertConversation({ ...c, unread: 0 });
    },

    setLogin(l) {
      set((s) => ({ logins: { ...s.logins, [l.loginId]: l } }));
    },
    clearLogin(loginId) {
      set((s) => {
        const logins = { ...s.logins };
        delete logins[loginId];
        return { logins };
      });
    },

    reset() {
      clearActivitySeen();
      set({ ...initial(), status: "loading" });
    },
  };
});

// ---------- Selectors & helpers ----------

export const selectPendingApprovals = (s: AppState) => Object.values(s.approvals).filter((a) => a.status === "pending");

export function botAvatarState(s: AppState, botId: string): import("@bibubots/shared").AvatarState {
  const bot = s.bots[botId];
  if (!bot) return "idle";
  for (const a of Object.values(s.approvals)) if (a.botId === botId && a.status === "pending") return "waiting";
  let act: Activity | null = null;
  for (const conv of Object.values(s.activity)) {
    const v = conv[botId];
    if (v === "working") return "working";
    if (v === "thinking") act = "thinking";
  }
  if (act) return act;
  return bot.status;
}

export function partsText(parts: MessagePart[]) {
  return parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n\n");
}

export const PANEL_INLINE_QUERY = "(min-width: 1180px)";

/** Open/toggle the right panel: inline on wide screens, as an overlay sheet otherwise. */
export function showPanel(opts: { tab?: PanelTab; botId?: string | null; toggle?: boolean } = {}) {
  const s = useApp.getState();
  const inline = typeof window !== "undefined" && window.matchMedia(PANEL_INLINE_QUERY).matches;
  const key = inline ? "panelOpen" : "sheetOpen";
  const next = opts.toggle ? !s[key] : true;
  s.setPanel({
    [key]: next,
    ...(opts.tab ? { panelTab: opts.tab } : {}),
    ...(opts.botId !== undefined ? { panelBotId: opts.botId } : {}),
  });
}
