import { z } from "zod";
import { UiPart } from "./ui";

/**
 * Domain entities shared by core, box-agent and all clients.
 * IDs are prefixed strings created by core (e.g. `bot_01J…`).
 */

export const HarnessKind = z.enum(["claude", "codex", "acp"]);
export type HarnessKind = z.infer<typeof HarnessKind>;

/** A harness the instance knows. `id` is stable (e.g. "claude", "codex", "gemini"). */
export const HarnessDef = z.object({
  id: z.string(),
  kind: HarnessKind,
  label: z.string(),
  /** Launch command for ACP agents, e.g. ["gemini", "--acp"]. Ignored for claude/codex. */
  command: z.array(z.string()).optional(),
  /** Whether the harness has native tool search (claude, codex) or needs gateway "meta" mode. */
  nativeToolSearch: z.boolean().default(false),
  /** Whether a running turn accepts extra user input (turn.steer). */
  supportsSteer: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type HarnessDef = z.infer<typeof HarnessDef>;

export const Effort = z.enum(["low", "medium", "high", "xhigh", "max"]);
export type Effort = z.infer<typeof Effort>;

export const ModelRef = z.object({
  harness: z.string(),
  model: z.string(),
  effort: Effort.optional(),
});
export type ModelRef = z.infer<typeof ModelRef>;

export const HarnessAuthState = z.object({
  harness: z.string(),
  status: z.enum(["ready", "logged_out", "unknown", "error", "logging_in"]),
  method: z.enum(["subscription", "api_key", "none"]).optional(),
  account: z.string().optional(),
  detail: z.string().optional(),
  /** Install info from the box: CLI present (+version), how it can be installed, install running. */
  installed: z.boolean().optional(),
  version: z.string().optional(),
  install: z.enum(["builtin", "auto", "manual"]).optional(),
  installing: z.boolean().optional(),
});
export type HarnessAuthState = z.infer<typeof HarnessAuthState>;

export const ModelInfo = z.object({
  harness: z.string(),
  id: z.string(),
  label: z.string(),
  efforts: z.array(Effort).default([]),
  isDefault: z.boolean().optional(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

// ---------- Avatar ----------

export const BodyShape = z.enum(["round", "squircle", "blob", "capsule"]);
export const EyeShape = z.enum(["square", "round", "wide", "sleepy"]);
export const MouthShape = z.enum(["none", "smile", "flat", "o"]);
export const Accessory = z.enum(["none", "glasses", "headset", "cap", "bow", "antenna", "crown"]);
export const Pattern = z.enum(["none", "dots", "stripe"]);
export const AvatarState = z.enum(["idle", "thinking", "working", "waiting", "done", "error", "sleeping"]);
export type AvatarState = z.infer<typeof AvatarState>;

export const BotAppearance = z.object({
  body: BodyShape.default("round"),
  /** Hex color of the body, e.g. "#17131F". */
  color: z.string().default("#17131F"),
  eyes: EyeShape.default("square"),
  mouth: MouthShape.default("none"),
  accessory: Accessory.default("none"),
  pattern: Pattern.default("none"),
  /** Gaze direction in degrees, 0 = right, 90 = up. Default looks up-right like the Bibu logo. */
  gaze: z.number().min(0).max(360).default(35),
});
export type BotAppearance = z.infer<typeof BotAppearance>;

// ---------- Users ----------

export const Role = z.enum(["admin", "user"]);
export type Role = z.infer<typeof Role>;

export const User = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: Role,
  createdAt: z.string(),
});
export type User = z.infer<typeof User>;

// ---------- Bots ----------

export const ToolGroup = z.enum([
  "chat",
  "bots",
  "tasks",
  "memory",
  "routines",
  "skills",
  "browser",
  "screen",
  "web",
  "notify",
  "extensions",
]);
export type ToolGroup = z.infer<typeof ToolGroup>;

export const BotStatus = z.enum(["idle", "thinking", "working", "waiting", "error", "sleeping"]);
export type BotStatus = z.infer<typeof BotStatus>;

export const Bot = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1).max(40),
  description: z.string().max(500).default(""),
  instructions: z.string().max(20000).default(""),
  role: z.string().max(60).default(""),
  appearance: BotAppearance,
  harness: z.string(),
  model: z.string(),
  effort: Effort.optional(),
  toolGroups: z.array(ToolGroup),
  isolated: z.boolean().default(false),
  createdByBotId: z.string().nullable().default(null),
  status: BotStatus.default("idle"),
  createdAt: z.string(),
  archivedAt: z.string().nullable().default(null),
});
export type Bot = z.infer<typeof Bot>;

export const BotTemplate = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  description: z.string(),
  instructions: z.string(),
  appearance: BotAppearance,
  toolGroups: z.array(ToolGroup),
});
export type BotTemplate = z.infer<typeof BotTemplate>;

// ---------- Conversations & messages ----------

export const ConversationKind = z.enum(["direct", "group"]);
export const WakeMode = z.enum(["mention", "all"]);

export const MemberRef = z.object({ kind: z.enum(["user", "bot"]), id: z.string() });
export type MemberRef = z.infer<typeof MemberRef>;

export const Conversation = z.object({
  id: z.string(),
  userId: z.string(),
  kind: ConversationKind,
  title: z.string(),
  /** For direct chats: the bot. */
  botId: z.string().nullable(),
  members: z.array(MemberRef),
  settings: z.object({ wakeMode: WakeMode.default("mention"), muted: z.boolean().default(false) }),
  lastMessageAt: z.string().nullable(),
  lastMessagePreview: z.string().nullable(),
  unread: z.number().int().default(0),
  archived: z.boolean().default(false),
  /** Pinned to the top of the chat list (newest pin first); null = not pinned. */
  pinnedAt: z.string().nullable().default(null),
  createdAt: z.string(),
});
export type Conversation = z.infer<typeof Conversation>;

export const ToolStepStatus = z.enum(["running", "done", "error", "denied"]);

export const MessagePart = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("thinking"), text: z.string() }),
  z.object({
    type: z.literal("attachment"),
    attachmentId: z.string(),
    name: z.string(),
    mime: z.string(),
    size: z.number(),
  }),
  z.object({
    type: z.literal("tool"),
    callId: z.string(),
    tool: z.string(),
    title: z.string(),
    input: z.unknown().optional(),
    output: z.string().optional(),
    status: ToolStepStatus,
    /** ISO times set by core when the step starts / ends (for durations in the worklog). */
    startedAt: z.string().optional(),
    endedAt: z.string().optional(),
  }),
  z.object({ type: z.literal("task"), taskId: z.string() }),
  /** Interactive card built from the shared UI library (packages/shared/src/ui.ts). */
  UiPart,
  z.object({ type: z.literal("approval"), approvalId: z.string() }),
  /** A bot suggests installing a skill / MCP / plugin (card with "Ansehen" in the chat). */
  z.object({ type: z.literal("suggestion"), suggestionId: z.string(), catalogId: z.string(), kind: z.enum(["mcp", "skill", "plugin"]), name: z.string(), reason: z.string() }),
  z.object({
    type: z.literal("notice"),
    /** e.g. "bot.created", "routine.created", "profile.updated" */
    kind: z.string(),
    text: z.string(),
    /** Optional undo token; POST /api/undo/:token reverts. */
    undoToken: z.string().optional(),
  }),
]);
export type MessagePart = z.infer<typeof MessagePart>;

export const Reaction = z.object({
  emoji: z.string(),
  actor: MemberRef,
});
export type Reaction = z.infer<typeof Reaction>;

export const Message = z.object({
  id: z.string(),
  conversationId: z.string(),
  taskId: z.string().nullable(),
  author: z.object({ kind: z.enum(["user", "bot", "system"]), id: z.string().nullable() }),
  replyToId: z.string().nullable(),
  parts: z.array(MessagePart),
  reactions: z.array(Reaction),
  status: z.enum(["streaming", "done", "error"]),
  createdAt: z.string(),
});
export type Message = z.infer<typeof Message>;

// ---------- Tasks ----------

export const TaskStatus = z.enum(["queued", "running", "waiting", "done", "error", "cancelled"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const Task = z.object({
  id: z.string(),
  userId: z.string(),
  botId: z.string(),
  conversationId: z.string(),
  title: z.string(),
  prompt: z.string(),
  harness: z.string(),
  model: z.string(),
  effort: Effort.optional(),
  status: TaskStatus,
  result: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  budgetSeconds: z.number().int(),
  createdAt: z.string(),
});
export type Task = z.infer<typeof Task>;

// ---------- Approvals & policy ----------

export const Risk = z.enum(["read", "write", "external", "destructive", "payment", "privilege"]);
export type Risk = z.infer<typeof Risk>;

export const Decision = z.enum(["allow", "ask", "deny"]);
export type Decision = z.infer<typeof Decision>;

export const ApprovalStatus = z.enum(["pending", "allowed", "denied", "expired"]);

export const Approval = z.object({
  id: z.string(),
  userId: z.string(),
  botId: z.string(),
  taskId: z.string().nullable(),
  conversationId: z.string().nullable(),
  source: z.enum(["harness", "tool"]),
  tool: z.string(),
  input: z.unknown(),
  /** Plain German one-liner: what will happen, to what target. */
  summary: z.string(),
  /** Optional before/after for instruction changes etc. */
  diff: z.object({ before: z.string(), after: z.string() }).optional(),
  risk: Risk,
  status: ApprovalStatus,
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type Approval = z.infer<typeof Approval>;

export const ApprovalAnswer = z.enum(["allow_once", "deny", "allow_always"]);
export type ApprovalAnswer = z.infer<typeof ApprovalAnswer>;

export const PolicyRule = z.object({
  id: z.string(),
  userId: z.string().nullable(),
  botId: z.string().nullable(),
  /** Glob over tool names, e.g. "mail_*", "harness:Bash", "*". */
  toolPattern: z.string(),
  decision: Decision,
  createdFrom: z.enum(["default", "user", "approval"]),
});
export type PolicyRule = z.infer<typeof PolicyRule>;

// ---------- Memory, skills, routines ----------

export const Memory = z.object({
  id: z.string(),
  botId: z.string().nullable(),
  content: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Memory = z.infer<typeof Memory>;

export const Skill = z.object({
  id: z.string(),
  botId: z.string().nullable(),
  name: z.string().regex(/^[a-z0-9-]{1,64}$/),
  description: z.string().max(1024),
  body: z.string(),
  /** Extra files next to SKILL.md (relative path → text), e.g. scripts or references of an imported skill. */
  files: z.record(z.string(), z.string()).default({}),
  /** Where it was imported from ("github:owner/repo/path@ref"), null for skills written here. */
  source: z.string().nullable().default(null),
  /** Plugin it came with (removed together). */
  pluginId: z.string().nullable().default(null),
  enabled: z.boolean().default(true),
  createdAt: z.string(),
});
export type Skill = z.infer<typeof Skill>;

export const Routine = z.object({
  id: z.string(),
  botId: z.string(),
  name: z.string(),
  cron: z.string(),
  prompt: z.string(),
  enabled: z.boolean(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Routine = z.infer<typeof Routine>;

// ---------- Screens ----------

export const ScreenHolder = z.object({
  kind: z.enum(["none", "session", "task", "human"]),
  id: z.string().nullable(),
  since: z.string().nullable(),
  reason: z.string().nullable(),
});
export type ScreenHolder = z.infer<typeof ScreenHolder>;

export const Screen = z.object({
  id: z.string(),
  botId: z.string(),
  kind: z.enum(["main", "extra"]),
  display: z.number().int(),
  holder: ScreenHolder,
  queue: z.array(z.object({ kind: z.enum(["session", "task"]), id: z.string(), reason: z.string() })),
  /** Path for the noVNC websocket proxy, relative to the API origin. */
  vncPath: z.string(),
});
export type Screen = z.infer<typeof Screen>;

// ---------- Settings ----------

export const InstanceSettings = z.object({
  boxMode: z.enum(["per_user", "per_bot"]).default("per_user"),
  limits: z
    .object({
      maxBotsPerUser: z.number().int().default(20),
      maxTasksPerUser: z.number().int().default(3),
      maxScreensPerUser: z.number().int().default(3),
      taskBudgetSeconds: z.number().int().default(3600),
      groupBotMessagesPerMinute: z.number().int().default(6),
      groupMaxConsecutiveBotMessages: z.number().int().default(8),
      /** Soft quota of each box home in GB (warning at 90 %, no enforcement); 0 = none. */
      boxDiskQuotaGb: z.number().int().default(0),
    })
    .default({
      maxBotsPerUser: 20,
      maxTasksPerUser: 3,
      maxScreensPerUser: 3,
      taskBudgetSeconds: 3600,
      groupBotMessagesPerMinute: 6,
      groupMaxConsecutiveBotMessages: 8,
      boxDiskQuotaGb: 0,
    }),
  firecrawl: z
    .object({
      mode: z.enum(["self_hosted", "cloud", "off"]).default("self_hosted"),
      url: z.string().default(""),
      /** Write-only from clients; core returns "set" or "" instead of the key. */
      apiKey: z.string().default(""),
    })
    .default({ mode: "self_hosted", url: "", apiKey: "" }),
  /** OAuth client for the official Google Workspace MCP servers (Google Cloud → OAuth client "for an AI-powered agent"). */
  google: z
    .object({
      clientId: z.string().default(""),
      /** Write-only from clients; core returns "set" or "". */
      clientSecret: z.string().default(""),
    })
    .default({ clientId: "", clientSecret: "" }),
  harnesses: z.array(HarnessDef).default([]),
  defaultHarness: z.string().default("claude"),
  killSwitch: z.boolean().default(false),
});
export type InstanceSettings = z.infer<typeof InstanceSettings>;

export const UserSettings = z.object({
  theme: z.enum(["light", "dark", "system"]).default("system"),
  killSwitch: z.boolean().default(false),
  /**
   * false (default, like Grok Bot): tool and thinking steps are hidden in the chat; a short status line
   * shows what the bot is doing, and the full worklog opens via context menu / long press.
   * true: tool and thinking steps are shown inline.
   */
  showToolSteps: z.boolean().default(false),
  /** What the person tells the bots about themselves (role, company, preferences). Goes into every prompt. */
  about: z.string().max(2000).default(""),
  notifications: z
    .object({ approvals: z.boolean().default(true), taskDone: z.boolean().default(true), botMessages: z.boolean().default(true) })
    .default({ approvals: true, taskDone: true, botMessages: true }),
});
export type UserSettings = z.infer<typeof UserSettings>;
