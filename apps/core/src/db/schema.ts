import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Database schema (spec §6). Self-contained: only drizzle imports, so drizzle-kit can load it.
 * JSON column shapes are typed loosely here; services validate/serialize them.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

// ---------- Better Auth (usePlural) ----------

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").default("user"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: ts("ban_expires"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("accounts_user_idx").on(t.userId)],
);

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Passkeys (WebAuthn) of the @better-auth/passkey plugin. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: ts("created_at").defaultNow(),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkeys_user_idx").on(t.userId), index("passkeys_credential_idx").on(t.credentialID)],
);

const userRef = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// ---------- Settings ----------

export const instanceSettings = pgTable("instance_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------- Bots ----------

export const bots = pgTable(
  "bots",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    instructions: text("instructions").notNull().default(""),
    role: text("role").notNull().default(""),
    appearance: jsonb("appearance").notNull(),
    harness: text("harness").notNull(),
    model: text("model").notNull(),
    effort: text("effort"),
    toolGroups: text("tool_groups").array().notNull().default(sql`'{}'::text[]`),
    isolated: boolean("isolated").notNull().default(false),
    createdByBotId: text("created_by_bot_id"),
    status: text("status").notNull().default("idle"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    /** Archived (asleep, never woken); also set for deleted bots. */
    archivedAt: ts("archived_at"),
    /** Deleted (DELETE /api/bots/:id): hidden everywhere. */
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("bots_user_idx").on(t.userId)],
);

// ---------- Conversations ----------

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    botId: text("bot_id"),
    settings: jsonb("settings").notNull(),
    summary: text("summary"),
    summaryUpToMessageId: text("summary_up_to_message_id"),
    lastMessageAt: ts("last_message_at"),
    lastMessagePreview: text("last_message_preview"),
    createdAt: createdAt(),
    /** Archived by the person (still listed; clients filter). */
    archivedAt: ts("archived_at"),
    /** Pinned to the top of the chat list. */
    pinnedAt: ts("pinned_at"),
    /** Deleted: hidden everywhere. */
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("conversations_user_idx").on(t.userId), index("conversations_bot_idx").on(t.botId)],
);

export const conversationMembers = pgTable(
  "conversation_members",
  {
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    memberKind: text("member_kind").notNull(),
    memberId: text("member_id").notNull(),
    lastReadMessageId: text("last_read_message_id"),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.memberKind, t.memberId] }), index("members_member_idx").on(t.memberId)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    taskId: text("task_id"),
    authorKind: text("author_kind").notNull(),
    authorId: text("author_id"),
    replyToId: text("reply_to_id"),
    parts: jsonb("parts").notNull(),
    status: text("status").notNull().default("done"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conv_idx").on(t.conversationId, t.id), index("messages_task_idx").on(t.taskId)],
);

export const reactions = pgTable(
  "reactions",
  {
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    actorKind: text("actor_kind").notNull(),
    actorId: text("actor_id").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.actorKind, t.actorId, t.emoji] })],
);

export const attachments = pgTable("attachments", {
  id: text("id").primaryKey(),
  userId: userRef(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  path: text("path").notNull(),
  createdAt: createdAt(),
});

// ---------- Tasks & sessions ----------

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    parentMessageId: text("parent_message_id"),
    cardMessageId: text("card_message_id"),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    harness: text("harness").notNull(),
    model: text("model").notNull(),
    effort: text("effort"),
    status: text("status").notNull(),
    result: text("result"),
    lastOutput: text("last_output"),
    startedAt: ts("started_at"),
    endedAt: ts("ended_at"),
    budgetSeconds: integer("budget_seconds").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("tasks_user_idx").on(t.userId, t.status), index("tasks_bot_idx").on(t.botId)],
);

export const harnessSessions = pgTable(
  "harness_sessions",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id").notNull(),
    conversationId: text("conversation_id"),
    taskId: text("task_id"),
    /** conversationId for main sessions, taskId for tasks. */
    sessionKey: text("session_key").notNull(),
    harness: text("harness").notNull(),
    nativeSessionId: text("native_session_id"),
    lastSyncedMessageId: text("last_synced_message_id"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("harness_sessions_key_idx").on(t.botId, t.sessionKey, t.harness)],
);

// ---------- Approvals & policy ----------

export const approvals = pgTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id").notNull(),
    taskId: text("task_id"),
    conversationId: text("conversation_id"),
    sessionKey: text("session_key"),
    source: text("source").notNull(),
    tool: text("tool").notNull(),
    input: jsonb("input"),
    inputHash: text("input_hash"),
    summary: text("summary").notNull(),
    diff: jsonb("diff"),
    risk: text("risk").notNull(),
    status: text("status").notNull(),
    runId: text("run_id"),
    requestId: text("request_id"),
    messageId: text("message_id"),
    decidedBy: text("decided_by"),
    decidedAt: ts("decided_at"),
    consumedAt: ts("consumed_at"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("approvals_user_idx").on(t.userId, t.status)],
);

export const policyRules = pgTable("policy_rules", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  botId: text("bot_id"),
  toolPattern: text("tool_pattern").notNull(),
  decision: text("decision").notNull(),
  createdFrom: text("created_from").notNull(),
  createdAt: createdAt(),
});

// ---------- Memory, skills, routines ----------

export const memories = pgTable(
  "memories",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id"),
    content: text("content").notNull(),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("memories_user_idx").on(t.userId, t.botId)],
);

export const skills = pgTable(
  "skills",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id"),
    name: text("name").notNull(),
    description: text("description").notNull(),
    body: text("body").notNull(),
    /** Extra files next to SKILL.md: relative path → text. */
    files: jsonb("files").notNull().default({}),
    /** "github:owner/repo/path@ref" for imported skills. */
    source: text("source"),
    pluginId: text("plugin_id"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("skills_user_idx").on(t.userId)],
);

export const routines = pgTable(
  "routines",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id").notNull(),
    name: text("name").notNull(),
    cron: text("cron").notNull(),
    prompt: text("prompt").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: ts("last_run_at"),
    nextRunAt: ts("next_run_at"),
    createdAt: createdAt(),
  },
  (t) => [index("routines_due_idx").on(t.enabled, t.nextRunAt)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    runAt: ts("run_at").notNull(),
    payload: jsonb("payload").notNull().default({}),
    lockedUntil: ts("locked_until"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [index("jobs_due_idx").on(t.runAt)],
);

// ---------- Boxes & screens ----------

export const boxes = pgTable(
  "boxes",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id"),
    containerId: text("container_id"),
    status: text("status").notNull().default("offline"),
    tokenHash: text("token_hash"),
    version: text("version"),
    info: jsonb("info"),
    lastSeenAt: ts("last_seen_at"),
    createdAt: createdAt(),
  },
  (t) => [index("boxes_user_idx").on(t.userId), uniqueIndex("boxes_token_idx").on(t.tokenHash)],
);

export const screens = pgTable(
  "screens",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    boxId: text("box_id").notNull(),
    botId: text("bot_id").notNull(),
    display: integer("display").notNull(),
    kind: text("kind").notNull(),
    vncPort: integer("vnc_port"),
    cdpPort: integer("cdp_port"),
    /** Lease state: holder, queue, conflicts, paused holder, last activity. */
    state: jsonb("state").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("screens_bot_idx").on(t.botId)],
);

// ---------- Push, audit, tokens, usage ----------

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: text("id").primaryKey(),
  userId: userRef(),
  kind: text("kind").notNull(),
  token: text("token"),
  endpoint: text("endpoint"),
  keys: jsonb("keys"),
  createdAt: createdAt(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    botId: text("bot_id"),
    taskId: text("task_id"),
    kind: text("kind").notNull(),
    tool: text("tool").notNull(),
    input: jsonb("input"),
    outcome: text("outcome").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_user_idx").on(t.userId, t.createdAt)],
);

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: userRef(),
    botId: text("bot_id"),
    sessionKey: text("session_key").notNull(),
    conversationId: text("conversation_id"),
    taskId: text("task_id"),
    mode: text("mode").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("mcp_tokens_exp_idx").on(t.expiresAt)],
);

export const undoTokens = pgTable("undo_tokens", {
  id: text("id").primaryKey(),
  userId: userRef(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull(),
  messageId: text("message_id"),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

export const usage = pgTable(
  "usage",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id"),
    taskId: text("task_id"),
    runId: text("run_id"),
    harness: text("harness"),
    model: text("model"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: doublePrecision("cost_usd"),
    limits: jsonb("limits"),
    createdAt: createdAt(),
  },
  (t) => [index("usage_user_idx").on(t.userId, t.createdAt)],
);

// ---------- Extensions (MCP servers, plugins, suggestions) ----------

export const extensions = pgTable(
  "extensions",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    catalogId: text("catalog_id"),
    pluginId: text("plugin_id"),
    source: text("source").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    icon: text("icon"),
    /** McpServerConfig (packages/shared/extensions.ts) incl. user-chosen tool policies. */
    config: jsonb("config").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** null = all bots */
    botIds: text("bot_ids").array(),
    /** Cached tools/list result of the default account: [{ name, title, description, inputSchema, annotations }] */
    tools: jsonb("tools").notNull().default([]),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("extensions_user_idx").on(t.userId)],
);

export const extensionAccounts = pgTable(
  "extension_accounts",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    extensionId: text("extension_id").notNull(),
    label: text("label").notNull(),
    status: text("status").notNull().default("ok"),
    error: text("error"),
    isDefault: boolean("is_default").notNull().default(false),
    /** AES-GCM encrypted JSON: OAuth tokens / client info / api key. Never sent to clients. */
    secret: text("secret"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("extension_accounts_ext_idx").on(t.extensionId)],
);

/** Pending OAuth logins (state → verifier, account). */
export const oauthFlows = pgTable("oauth_flows", {
  id: text("id").primaryKey(),
  userId: userRef(),
  extensionId: text("extension_id").notNull(),
  accountId: text("account_id").notNull(),
  /** Encrypted JSON: code verifier, client info, discovery state. */
  secret: text("secret").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

export const plugins = pgTable("plugins", {
  id: text("id").primaryKey(),
  userId: userRef(),
  catalogId: text("catalog_id"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  version: text("version"),
  origin: text("origin").notNull(),
  createdAt: createdAt(),
});

export const extensionSuggestions = pgTable(
  "extension_suggestions",
  {
    id: text("id").primaryKey(),
    userId: userRef(),
    botId: text("bot_id").notNull(),
    kind: text("kind").notNull(),
    catalogId: text("catalog_id").notNull(),
    name: text("name").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [index("extension_suggestions_user_idx").on(t.userId, t.status)],
);

export const authSchema = { users, sessions, accounts, verifications, passkeys };
