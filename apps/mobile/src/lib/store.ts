import type {
  Approval,
  Bootstrap,
  Bot,
  Conversation,
  Message,
  Routine,
  ServerEvent,
  Task,
  User,
  UserSettings,
} from '@bibubots/shared';
import type { SocketState } from '@bibubots/api-client';
import { clearActivity, setActivity, touchActivity } from './activity';
import { getApp as get, initial, setApp as set, type AppState, type Toast } from './app-state';
import { previewOf } from './store-derived';

export * from './activity';
export * from './app-state';
export * from './store-derived';

export function resetApp() {
  set({ ...initial }, true);
}

const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x])) as Record<string, T>;

export function hydrate(b: Bootstrap) {
  const prev = get();
  // Keep approvals we already know (history), replace pending ones with the server's truth.
  const approvals: Record<string, Approval> = {};
  for (const a of Object.values(prev.approvals)) if (a.status !== 'pending') approvals[a.id] = a;
  for (const a of b.pendingApprovals) approvals[a.id] = a;
  set({
    ready: true,
    user: b.user,
    settings: b.settings,
    instance: b.instance,
    bots: byId(b.bots),
    conversations: byId(b.conversations),
    approvals,
    harnessAuth: b.harnessAuth,
  });
}

const cmp = (a: Message, b: Message) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function upsertInto(list: Message[] | undefined, msg: Message): Message[] {
  const arr = list ? [...list] : [];
  const i = arr.findIndex((m) => m.id === msg.id);
  if (i >= 0) {
    arr[i] = msg;
    return arr;
  }
  const last = arr[arr.length - 1];
  if (!last || cmp(last, msg) <= 0) arr.push(msg);
  else {
    arr.push(msg);
    arr.sort(cmp);
  }
  return arr;
}

function mergeList(existing: Message[] | undefined, incoming: Message[]): Message[] {
  const map = new Map<string, Message>();
  for (const m of existing ?? []) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort(cmp);
}

export function setHistory(conversationId: string, msgs: Message[], hasMore: boolean, replace: boolean) {
  const s = get();
  set({
    messages: { ...s.messages, [conversationId]: replace ? mergeList(undefined, msgs).concat(newerThan(s.messages[conversationId], msgs)) : mergeList(s.messages[conversationId], msgs) },
    history: { ...s.history, [conversationId]: { loaded: true, hasMore } },
  });
}

/** Messages that arrived live after the fetched page (keep them when replacing). */
function newerThan(existing: Message[] | undefined, page: Message[]): Message[] {
  if (!existing?.length) return [];
  const newest = page[page.length - 1];
  const ids = new Set(page.map((m) => m.id));
  return existing.filter((m) => !ids.has(m.id) && (!newest || cmp(m, newest) > 0));
}

export function setTaskMessages(taskId: string, msgs: Message[]) {
  const s = get();
  set({ taskMessages: { ...s.taskMessages, [taskId]: mergeList(s.taskMessages[taskId], msgs) } });
}

export function upsertMessage(msg: Message) {
  const s = get();
  if (msg.taskId) {
    set({ taskMessages: { ...s.taskMessages, [msg.taskId]: upsertInto(s.taskMessages[msg.taskId], msg) } });
    return;
  }
  const conv = s.conversations[msg.conversationId];
  const patch: Partial<AppState> = { messages: { ...s.messages, [msg.conversationId]: upsertInto(s.messages[msg.conversationId], msg) } };
  if (conv && (!conv.lastMessageAt || conv.lastMessageAt <= msg.createdAt)) {
    const preview = previewOf(msg, s.bots);
    patch.conversations = {
      ...s.conversations,
      [conv.id]: { ...conv, lastMessageAt: msg.createdAt, lastMessagePreview: preview ?? conv.lastMessagePreview },
    };
  }
  set(patch);
}

export function removeMessage(conversationId: string, messageId: string) {
  const s = get();
  const list = s.messages[conversationId];
  const patch: Partial<AppState> = {};
  if (list) patch.messages = { ...s.messages, [conversationId]: list.filter((m) => m.id !== messageId) };
  for (const [taskId, tl] of Object.entries(s.taskMessages)) {
    if (tl.some((m) => m.id === messageId)) patch.taskMessages = { ...s.taskMessages, [taskId]: tl.filter((m) => m.id !== messageId) };
  }
  set(patch);
}

function mapMessage(conversationId: string, messageId: string, fn: (m: Message) => Message) {
  const s = get();
  const list = s.messages[conversationId];
  const i = list?.findIndex((m) => m.id === messageId) ?? -1;
  if (list && i >= 0) {
    const next = [...list];
    next[i] = fn(list[i]!);
    set({ messages: { ...s.messages, [conversationId]: next } });
    return;
  }
  for (const [taskId, tl] of Object.entries(s.taskMessages)) {
    const j = tl.findIndex((m) => m.id === messageId);
    if (j >= 0) {
      const next = [...tl];
      next[j] = fn(tl[j]!);
      set({ taskMessages: { ...s.taskMessages, [taskId]: next } });
      return;
    }
  }
}

export function upsertConversation(c: Conversation) {
  set({ conversations: { ...get().conversations, [c.id]: c } });
}
export function upsertBot(b: Bot) {
  set({ bots: { ...get().bots, [b.id]: b } });
}
export function upsertTask(t: Task) {
  set({ tasks: { ...get().tasks, [t.id]: t } });
}
export function upsertApproval(a: Approval) {
  set({ approvals: { ...get().approvals, [a.id]: a } });
}
export function upsertRoutine(r: Routine) {
  set({ routines: { ...get().routines, [r.id]: r } });
}
export function setUser(user: User) {
  set({ user });
}
export function setSettings(settings: UserSettings) {
  set({ settings });
}
export function setDraft(conversationId: string, text: string) {
  set({ drafts: { ...get().drafts, [conversationId]: text } });
}
export function setFocused(conversationId: string | null) {
  set({ focused: conversationId });
}
export function markReadLocal(conversationId: string) {
  const c = get().conversations[conversationId];
  if (c && c.unread) upsertConversation({ ...c, unread: 0 });
}

let toastSeq = 0;
export function showToast(level: Toast['level'], text: string) {
  set({ toast: { id: ++toastSeq, level, text } });
}

export function startLogin(loginId: string, harness: string) {
  set({ logins: { ...get().logins, [loginId]: { loginId, harness, text: 'Anmeldung wird gestartet …', needsInput: false, done: false } } });
}

export function applyEvent(ev: ServerEvent) {
  const s = get();
  switch (ev.type) {
    case 'hello':
      return;
    case 'message.created':
    case 'message.updated':
      upsertMessage(ev.message);
      // A finished bubble does not end the turn (the bot may send more): only "bot.activity" idle,
      // always sent when a run ends, or the stale timeout clears it, so the status doesn't blink.
      if (ev.message.author.kind === 'bot' && ev.message.author.id && get().activity[ev.message.conversationId]?.[ev.message.author.id]) {
        touchActivity(ev.message.conversationId, ev.message.author.id);
      }
      return;
    case 'message.delta':
      mapMessage(ev.conversationId, ev.messageId, (m) => {
        if (m.author.kind === 'bot' && m.author.id) touchActivity(ev.conversationId, m.author.id);
        const parts = [...m.parts];
        const existing = parts[ev.partIndex];
        if (existing && existing.type === ev.partType) parts[ev.partIndex] = { ...existing, text: existing.text + ev.text };
        else {
          while (parts.length < ev.partIndex) parts.push({ type: 'text', text: '' });
          parts[ev.partIndex] = { type: ev.partType, text: ev.text };
        }
        return { ...m, parts, status: 'streaming' };
      });
      return;
    case 'message.deleted':
      removeMessage(ev.conversationId, ev.messageId);
      return;
    case 'reactions.changed':
      mapMessage(ev.conversationId, ev.messageId, (m) => ({ ...m, reactions: ev.reactions }));
      return;
    case 'conversation.updated': {
      const prev = s.conversations[ev.conversation.id];
      // Keep a locally zeroed unread count while the chat is open.
      const unread = s.focused === ev.conversation.id ? 0 : ev.conversation.unread;
      upsertConversation({ ...ev.conversation, unread, lastMessagePreview: ev.conversation.lastMessagePreview ?? prev?.lastMessagePreview ?? null });
      return;
    }
    case 'conversation.deleted': {
      const { [ev.conversationId]: _c, ...conversations } = s.conversations;
      const { [ev.conversationId]: _m, ...messages } = s.messages;
      set({ conversations, messages });
      return;
    }
    case 'bot.updated':
      upsertBot(ev.bot);
      return;
    case 'user.updated':
      set({ user: ev.user });
      return;
    case 'bot.deleted': {
      const { [ev.botId]: _b, ...bots } = s.bots;
      set({ bots });
      return;
    }
    case 'task.updated':
      upsertTask(ev.task);
      return;
    case 'approval.updated':
      upsertApproval(ev.approval);
      return;
    case 'routine.updated':
      upsertRoutine(ev.routine);
      return;
    case 'screen.updated':
      set({ screens: { ...s.screens, [ev.screen.id]: ev.screen } });
      return;
    case 'screen.deleted': {
      const { [ev.screenId]: _s, ...screens } = s.screens;
      set({ screens });
      return;
    }
    case 'harness.auth': {
      const map = new Map(s.harnessAuth.map((h) => [h.harness, h]));
      for (const st of ev.states) map.set(st.harness, st);
      set({ harnessAuth: [...map.values()] });
      return;
    }
    case 'harness.login.prompt': {
      const prev = s.logins[ev.loginId];
      set({
        logins: {
          ...s.logins,
          [ev.loginId]: {
            loginId: ev.loginId,
            harness: ev.harness,
            text: ev.text,
            url: ev.url ?? prev?.url,
            code: ev.code ?? prev?.code,
            needsInput: ev.needsInput,
            done: false,
          },
        },
      });
      return;
    }
    case 'harness.login.done': {
      const prev = s.logins[ev.loginId];
      set({
        logins: {
          ...s.logins,
          [ev.loginId]: { loginId: ev.loginId, harness: ev.harness, text: prev?.text ?? '', url: prev?.url, code: prev?.code, needsInput: false, done: true, ok: ev.ok, detail: ev.detail },
        },
      });
      return;
    }
    case 'bot.activity': {
      if (ev.activity === 'idle') clearActivity(ev.conversationId, ev.botId);
      else {
        setActivity(ev.conversationId, ev.botId, ev.activity);
      }
      return;
    }
    case 'toast':
      showToast(ev.level, ev.text);
      return;
  }
}

export function setSocketState(socket: SocketState) {
  set({ socket });
}

