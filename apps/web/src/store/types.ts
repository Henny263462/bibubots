import type {
  Approval,
  Bootstrap,
  Bot,
  Conversation,
  HarnessAuthState,
  Message,
  PublicInstance,
  Screen,
  ServerEvent,
  Task,
  User,
  UserSettings,
} from "@bibubots/shared";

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
  /** Server id → id of the optimistic message it replaced; keeps React keys stable (no remount). */
  renderKeys: Record<string, string>;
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
  /** Open settings dialog tab; null = closed. */
  settingsTab: SettingsTab | null;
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
  openSettings(tab: SettingsTab | null): void;
  setCreateGroupOpen(v: boolean): void;
  markRead(conversationId: string): void;
  setLogin(l: LoginState): void;
  clearLogin(loginId: string): void;
  reset(): void;
}

export type SettingsTab = "general" | "notifications" | "passkeys" | "harnesses" | "usage" | "storage" | "rules" | "kill";
