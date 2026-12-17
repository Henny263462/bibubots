import type { ExtensionsTab } from "@/components/extensions/extensions-dialog";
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

/** Live views in the right panel. Settings live in dialogs (bot, group, app settings). */
export type PanelTab = "screen" | "tasks";

export type BotSettingsTab = "general" | "behavior" | "appearance" | "model" | "advanced" | "memory" | "routines" | "skills";
export type GroupSettingsTab = "general" | "members";
export type BoxTab = "desktop" | "files" | "terminal";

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
  /** In group chats: which member bot the live panel shows (null = the first member). */
  panelBotId: string | null;
  taskDrawerId: string | null;
  /** Messages whose worklog (tool, thinking and notice steps) is open in the drawer, in order. */
  worklogMessageIds: string[] | null;
  createBotOpen: boolean;
  /** Open settings dialog tab; null = closed. */
  settingsTab: SettingsTab | null;
  /** Where the Box section should jump to (set by `openBox`; `key` changes on every request). */
  boxTarget: { tab: BoxTab; path?: string; key: number } | null;
  /** Open bot settings dialog; `fromGroupId` shows a way back to that group's dialog. */
  botSettings: { botId: string; tab: BotSettingsTab; fromGroupId?: string } | null;
  /** Open group settings dialog (conversation id + section). */
  groupSettings: { conversationId: string; tab: GroupSettingsTab } | null;
  /** Open extensions dialog tab; null = closed. */
  extensionsTab: ExtensionsTab | null;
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
  setUser(u: User): void;
  setDraft(conversationId: string, text: string): void;
  setReplyTo(conversationId: string, messageId: string | null): void;
  setPanel(p: Partial<Pick<AppState, "panelOpen" | "sheetOpen" | "panelTab" | "panelBotId">>): void;
  openTask(id: string | null): void;
  openWorklog(messageIds: string | string[] | null): void;
  setCreateBotOpen(v: boolean): void;
  openSettings(tab: SettingsTab | null): void;
  openBox(target?: { tab?: BoxTab; path?: string }): void;
  openBotSettings(botId: string | null, tab?: BotSettingsTab, opts?: { fromGroupId?: string }): void;
  openGroupSettings(conversationId: string | null, tab?: GroupSettingsTab): void;
  openExtensions(tab?: ExtensionsTab | null): void;
  setCreateGroupOpen(v: boolean): void;
  markRead(conversationId: string): void;
  setLogin(l: LoginState): void;
  clearLogin(loginId: string): void;
  reset(): void;
}

export type SettingsTab = "profile" | "general" | "notifications" | "passkeys" | "harnesses" | "usage" | "storage" | "rules" | "kill" | "box" | "admin";
