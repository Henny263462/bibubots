import { SILENT, SPLIT, type HarnessDef, type MessagePart } from "@bibubots/shared";
import type { Core } from "../../core.js";
import type { Deferred } from "../../util.js";
import type { ConversationRow, MessageRow } from "../serialize.js";

export type RunKind = "main" | "task" | "oneshot";

export interface RunResult {
  reason: "completed" | "interrupted" | "error" | "limit";
  text: string;
  messageId: string | null;
  error: string | null;
}

export interface Run {
  runId: string;
  kind: RunKind;
  userId: string;
  botId: string | null;
  boxId: string;
  harness: HarnessDef;
  model: string;
  conversationId: string | null;
  taskId: string | null;
  sessionKey: string;
  /** Highest message id included as input (main sessions). */
  syncedUpTo: string | null;
  /**
   * Current bubble. Task/oneshot runs: the streamed answer. Main runs: the "working" message that
   * collects steps (tools, thinking, notes) until `send_message` turns it into a chat message.
   */
  bubble: Bubble;
  bubbles: Bubble[];
  /** Main runs: bubbles posted as chat messages (send_message or fallback), in order. */
  sent: Bubble[];
  toolCalls: Map<string, { bubble: Bubble; index: number }>;
  /** Possible partial [[split]] at the end of a text delta, per message key. */
  splitCarry: Map<string, string>;
  /** Raw streamed text per message key (to reconcile text.done; main runs: fallback answer). */
  rawText: Map<string, string>;
  /** Main runs: length of the raw text per message key already shown as a worklog note. */
  notes: Map<string, number>;
  /** Message that woke the bot; quoted by the first message when `force` or no longer the latest. */
  replyTrigger: { id: string; force: boolean } | null;
  finalText: string | null;
  error: string | null;
  interrupted: boolean;
  ended: boolean;
  lastEventAt: number;
  chain: Promise<void>;
  done: Deferred<RunResult>;
  watchdog: ReturnType<typeof setInterval> | null;
}

/** One bot chat message produced by a run. */
export interface Bubble {
  message: MessageRow | null;
  parts: MessagePart[];
  textKeys: Map<string, number>;
  thinkingKeys: Map<string, number>;
  /** Text parts withheld while they may still become a marker ([[silent]], [[reply:#ref]]). */
  held: Set<number>;
  replyToId: string | null;
  sealed: boolean;
  /** Visible text after closing ("" if deleted/empty). */
  visible: string;
  persistTimer: ReturnType<typeof setTimeout> | null;
}

export const newBubble = (): Bubble => ({
  message: null,
  parts: [],
  textKeys: new Map(),
  thinkingKeys: new Map(),
  held: new Set(),
  replyToId: null,
  sealed: false,
  visible: "",
  persistTimer: null,
});

export interface MainSession {
  key: string;
  userId: string;
  botId: string;
  conversationId: string;
  pendingWake: boolean;
  systemInputs: string[];
  runId: string | null;
  starting: boolean;
  offlineNotified: boolean;
}

/** What the run helpers need from the Orchestrator. */
export interface RunHost {
  readonly core: Core;
  readonly runs: Map<string, Run>;
  enqueue(run: Run, fn: () => Promise<void>): void;
  onNewMessage(conv: ConversationRow, msg: MessageRow, mentions?: string[]): Promise<string[]>;
}

export const MAIN_IDLE_TIMEOUT_MS = 20 * 60_000;
export const TOOL_OUTPUT_MAX = 4000;
export const REPLY_PREFIX = "[[reply:";
export const REPLY_RE = /^\s*\[\[reply:\s*#?([A-Za-z0-9_]{3,40})\s*\]\]\s*/;
/** Key prefix for free assistant text that main runs keep as a worklog note (thinking part). */
export const NOTE_KEY = "note:";

export function stripSilent(text: string): string {
  return text.split(SILENT).join("").trim();
}

/** Remove control markers ([[silent]], [[split]]) from bot text. */
export function stripMarkers(text: string): string {
  return stripSilent(text.split(SPLIT).join(""));
}

/** Tools that talk in the chat instead of doing work; main runs keep them out of the worklog. */
const CHAT_TOOLS = new Set(["send_message", "send_ui", "update_ui", "chat_react"]);

/** True for `send_message` / `chat_react` in any harness naming (mcp__bibu__x, bibu.x, tools_call{name:x}, ACP titles). */
export function isChatTool(tool: string, input: unknown, title?: string): boolean {
  const base = tool.split(/__|\.|\/|:/).pop() ?? tool;
  if (CHAT_TOOLS.has(base)) return true;
  if (base === "tools_call") {
    const name = (input as { name?: unknown } | null)?.name;
    return typeof name === "string" && CHAT_TOOLS.has(name);
  }
  return Boolean(title && /^(?:mcp__\w+__|\w+[./])?(send_message|chat_react)\b/.test(title.trim()));
}
