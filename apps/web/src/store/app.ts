"use client";

import type {
  Approval,
  Bootstrap,
  Bot,
  Conversation,
  HarnessAuthState,
  Message,
  MessagePart,
  PublicInstance,
  Screen,
  ServerEvent,
  Task,
  User,
  UserSettings,
} from "@bibubots/shared";
import { create } from "zustand";
import { plainPreview } from "@/lib/utils";

export type Activity = "thinking" | "working";

export interface ConvMessages {
  /** Chat message ids (taskId === null), sorted by createdAt. */
  ids: string[];
  hasMore: boolean;
  loaded: boolean;
}

export interface LoginState {
  loginId: string;
  harness: string;
  url?: string;
  code?: string;
  text: string;
  needsInput: boolean;
  done?: { ok: boolean; detail?: string };
}

export type SocketStatus = "connecting" | "open" | "closed";

export type PanelTab = "profile" | "screen" | "tasks" | "memory" | "routines" | "skills" | "group";

export interface AppState {
  status: "loading" | "ready" | "error";
  user: User | null;
  settings: UserSettings | null;
  instance: PublicInstance | null;
  harnessAuth: Record<string, HarnessAuthState>;
  bots: Record<string, Bot>;
  conversations: Record<string, Conversation>;
  approvals: Record<string, Approval>;
  tasks: Record<string, Task>;
  screens: Record<string, Screen>;
  messages: Record<string, Message>;
  convMessages: Record<string, ConvMessages>;
  taskMessages: Record<string, string[]>;
  /** Optimistic message ids → state. */
  outbox: Record<string, "sending" | "failed">;
  activity: Record<string, Record<string, Activity>>;
  logins: Record<string, LoginState>;
  socket: SocketStatus;
  activeConversationId: string | null;

  // UI
  drafts: Record<string, string>;
  replyTo: Record<string, string | null>;
  panelOpen: boolean;
  /** Overlay panel on narrow screens (not persisted). */
  sheetOpen: boolean;
  panelTab: PanelTab;
  /** In group chats: which member bot the panel shows (null = group settings). */
  panelBotId: string | null;
  taskDrawerId: string | null;
  /** Messages whose worklog (tool, thinking and notice steps) is open in the drawer, in order. */
  worklogMessageIds: string[] | null;
  createBotOpen: boolean;
  createGroupOpen: boolean;

  // actions
  hydrate(b: Bootstrap): void;
  applyEvent(e: ServerEvent): void;
  setSocket(s: SocketStatus): void;
  setActiveConversation(id: string | null): void;
  upsertBot(b: Bot): void;
  removeBot(id: string): void;
  upsertConversation(c: Conversation): void;
  removeConversation(id: string): void;
  upsertApproval(a: Approval): void;
  upsertTask(t: Task): void;
  upsertScreen(s: Screen): void;
  upsertMessages(list: Message[], opts?: { conversationId?: string; hasMore?: boolean; older?: boolean; replace?: boolean }): void;
  upsertMessage(m: Message): void;
  removeMessage(id: string): void;
  setTaskMessages(taskId: string, list: Message[]): void;
  addOptimistic(m: Message): void;
  resolveOptimistic(localId: string, real: Message | null): void;
  setSettings(s: UserSettings): void;
  setDraft(conversationId: string, text: string): void;
  setReplyTo(conversationId: string, messageId: string | null): void;
  setPanel(p: Partial<Pick<AppState, "panelOpen" | "sheetOpen" | "panelTab" | "panelBotId">>): void;
  openTask(id: string | null): void;
  openWorklog(messageIds: string | string[] | null): void;
  setCreateBotOpen(v: boolean): void;
  setCreateGroupOpen(v: boolean): void;
  markRead(conversationId: string): void;
  setLogin(l: LoginState): void;
  clearLogin(loginId: string): void;
  reset(): void;
}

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

export function previewOf(m: Message): string {
  for (const p of m.parts) {
    if (p.type === "text" && p.text.trim()) return plainPreview(p.text);
  }
  for (const p of m.parts) {
    if (p.type === "attachment") return `📎 ${p.name}`;
    if (p.type === "task") return "Auftrag gestartet";
    if (p.type === "approval") return "Freigabe nötig";
    if (p.type === "notice") return p.text;
    if (p.type === "tool") return p.title;
  }
  return "";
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

    applyEvent(e) {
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
    },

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
      get().removeMessage(localId);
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
