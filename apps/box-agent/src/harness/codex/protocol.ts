/**
 * Codex App Server protocol surface used by BibuBots (JSON-RPC 2.0 over stdio of `codex app-server`,
 * newline-delimited, without the "jsonrpc" field).
 *
 * Source: https://developers.openai.com/codex/app-server and openai/codex
 * `codex-rs/app-server-protocol/src/protocol/{common.rs,v2/*.rs}` (checked 2026-12-16).
 * All method/notification names and the payload fields we rely on live in this file, so protocol
 * drift only needs changes here and in mapping.ts.
 *
 * TODO(codex-protocol): verify against the codex version installed in the box image whenever it is bumped:
 *  - `config` overrides on thread/start|resume accept dotted keys like CLI `-c` (we use "mcp_servers.bibu").
 *  - `thread/resume` on an already loaded thread silently drops config overrides and developer
 *    instructions (codex 0.178). We `thread/unsubscribe` first so the thread unloads and the resume
 *    is cold (fresh MCP token + tool list, current system prompt).
 *  - shape of `item/permissions/requestApproval` response (we grant nothing).
 */

export const CodexMethods = {
  initialize: "initialize",
  initialized: "initialized",
  threadStart: "thread/start",
  threadResume: "thread/resume",
  threadUnsubscribe: "thread/unsubscribe",
  threadLoadedList: "thread/loaded/list",
  turnStart: "turn/start",
  turnSteer: "turn/steer",
  turnInterrupt: "turn/interrupt",
  modelList: "model/list",
  accountRead: "account/read",
  rateLimitsRead: "account/rateLimits/read",
} as const;

export const CodexNotifications = {
  threadStarted: "thread/started",
  turnStarted: "turn/started",
  turnCompleted: "turn/completed",
  turnPlanUpdated: "turn/plan/updated",
  itemStarted: "item/started",
  itemCompleted: "item/completed",
  agentMessageDelta: "item/agentMessage/delta",
  reasoningSummaryDelta: "item/reasoning/summaryTextDelta",
  reasoningTextDelta: "item/reasoning/textDelta",
  commandOutputDelta: "item/commandExecution/outputDelta",
  tokenUsageUpdated: "thread/tokenUsage/updated",
  rateLimitsUpdated: "account/rateLimits/updated",
  error: "error",
} as const;

/** Server → client requests. */
export const CodexServerRequests = {
  commandApproval: "item/commandExecution/requestApproval",
  fileChangeApproval: "item/fileChange/requestApproval",
  permissionsApproval: "item/permissions/requestApproval",
  mcpElicitation: "mcpServer/elicitation/request",
  toolUserInput: "item/tool/requestUserInput",
} as const;

export type CodexApprovalPolicy = "untrusted" | "on-request" | "never";
export type CodexSandboxMode = "read-only" | "workspace-write" | "danger-full-access";
export type CodexEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type CodexUserInput =
  | { type: "text"; text: string }
  | { type: "localImage"; path: string }
  | { type: "skill"; name: string; path: string };

export interface CodexThreadParams {
  model?: string;
  cwd?: string;
  approvalPolicy?: CodexApprovalPolicy;
  sandbox?: CodexSandboxMode;
  config?: Record<string, unknown>;
  baseInstructions?: string;
  developerInstructions?: string;
  serviceName?: string;
}

export interface CodexThreadStartParams extends CodexThreadParams {}
export interface CodexThreadResumeParams extends CodexThreadParams {
  threadId: string;
  excludeTurns?: boolean;
}

export interface CodexThreadResponse {
  thread: { id: string; sessionId?: string };
  model?: string;
}

export interface CodexTurnStartParams {
  threadId: string;
  input: CodexUserInput[];
  cwd?: string;
  model?: string;
  effort?: CodexEffort;
  summary?: "auto" | "concise" | "detailed" | "none";
}

export interface CodexTurn {
  id: string;
  status: "completed" | "interrupted" | "failed" | "inProgress";
  error?: CodexTurnError | null;
}

export interface CodexTurnError {
  message: string;
  codexErrorInfo?: unknown;
  additionalDetails?: string | null;
}

export type CodexThreadItem =
  | { type: "userMessage"; id: string }
  | { type: "agentMessage"; id: string; text: string; phase?: string | null }
  | { type: "reasoning"; id: string; summary: string[]; content: string[] }
  | { type: "plan"; id: string; text: string }
  | {
      type: "commandExecution";
      id: string;
      command: string;
      cwd: string;
      status: "inProgress" | "completed" | "failed" | "declined";
      aggregatedOutput?: string | null;
      exitCode?: number | null;
    }
  | {
      type: "fileChange";
      id: string;
      changes: Array<{ path: string; kind: { type: "add" | "delete" | "update"; move_path?: string | null }; diff: string }>;
      status: "inProgress" | "completed" | "failed" | "declined";
    }
  | {
      type: "mcpToolCall";
      id: string;
      server: string;
      tool: string;
      status: "inProgress" | "completed" | "failed";
      arguments: unknown;
      result?: { content?: Array<{ type: string; text?: string }> } | null;
      error?: { message?: string } | null;
    }
  | {
      type: "dynamicToolCall";
      id: string;
      tool: string;
      arguments: unknown;
      status: string;
      success?: boolean | null;
    }
  | { type: "webSearch"; id: string; query: string }
  | { type: "imageView"; id: string; path: string }
  | { type: "contextCompaction"; id: string }
  | { type: string; id: string };

export interface CodexRateLimitWindow {
  usedPercent: number;
  windowDurationMins?: number | null;
  resetsAt?: number | null;
}

export interface CodexRateLimitSnapshot {
  limitId?: string | null;
  limitName?: string | null;
  primary?: CodexRateLimitWindow | null;
  secondary?: CodexRateLimitWindow | null;
}

export interface CodexTokenUsageBreakdown {
  totalTokens: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
}

export interface CodexModel {
  id: string;
  model: string;
  displayName: string;
  hidden: boolean;
  supportedReasoningEfforts: Array<{ reasoningEffort: string; description?: string }>;
  defaultReasoningEffort?: string;
  isDefault: boolean;
}

/** Approval decisions we send back. */
export const CodexDecision = { accept: "accept", decline: "decline", cancel: "cancel" } as const;
