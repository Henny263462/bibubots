/** App state shape and the zustand store itself; actions live in store.ts, activity.ts and store-derived.ts. */
import type { Approval, Bot, Conversation, HarnessAuthState, Message, PublicInstance, Routine, Screen, Task, User, UserSettings } from '@bibubots/shared';
import type { SocketState } from '@bibubots/api-client';
import { create } from 'zustand';

export type Activity = 'thinking' | 'working';

/** A bot's live activity in one chat; `at` = last update (ms). Entries without updates for {@link ACTIVITY_STALE_MS} are dropped. */
export interface ActivityEntry {
  state: Activity;
  at: number;
}

export interface LoginState {
  loginId: string;
  harness: string;
  text: string;
  url?: string;
  code?: string;
  needsInput: boolean;
  done: boolean;
  ok?: boolean;
  detail?: string;
}

export interface Toast {
  id: number;
  level: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export interface AppState {
  ready: boolean;
  user: User | null;
  settings: UserSettings | null;
  instance: PublicInstance | null;
  bots: Record<string, Bot>;
  conversations: Record<string, Conversation>;
  /** Chat messages per conversation, ascending by time. Task transcript messages live in `taskMessages`. */
  messages: Record<string, Message[]>;
  history: Record<string, { loaded: boolean; hasMore: boolean }>;
  taskMessages: Record<string, Message[]>;
  tasks: Record<string, Task>;
  approvals: Record<string, Approval>;
  routines: Record<string, Routine>;
  screens: Record<string, Screen>;
  harnessAuth: HarnessAuthState[];
  logins: Record<string, LoginState>;
  /** conversationId → botId → activity (with last update time; stale entries are swept). */
  activity: Record<string, Record<string, ActivityEntry>>;
  socket: SocketState;
  toast: Toast | null;
  drafts: Record<string, string>;
  focused: string | null;
}

export const initial: AppState = {
  ready: false,
  user: null,
  settings: null,
  instance: null,
  bots: {},
  conversations: {},
  messages: {},
  history: {},
  taskMessages: {},
  tasks: {},
  approvals: {},
  routines: {},
  screens: {},
  harnessAuth: [],
  logins: {},
  activity: {},
  socket: 'closed',
  toast: null,
  drafts: {},
  focused: null,
};

export const useApp = create<AppState>(() => ({ ...initial }));
export const setApp = useApp.setState;
export const getApp = useApp.getState;

