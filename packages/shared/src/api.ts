import { z } from "zod";
import { UiValue } from "./ui";
import {
  Approval,
  ApprovalAnswer,
  Bot,
  BotAppearance,
  BotTemplate,
  Conversation,
  Effort,
  HarnessAuthState,
  HarnessDef,
  InstanceSettings,
  Memory,
  Message,
  ModelInfo,
  PolicyRule,
  Reaction,
  Role,
  Routine,
  Screen,
  Skill,
  Task,
  ToolGroup,
  User,
  UserSettings,
  WakeMode,
} from "./entities";
import { BoxSpaceApi } from "./box-space";
import { StorageApi } from "./storage";
import { ExtensionsApi } from "./extensions";

/**
 * REST contract. Keys are "METHOD /path/:param". core implements exactly these routes;
 * packages/api-client calls them type-safely.
 * - `query` is sent as URL search params, `body` as JSON.
 * - Auth: Better Auth under /api/auth/* (email+password, bearer plugin). Not listed here.
 * - Non-JSON endpoints (listed at the bottom as comments) are handled separately.
 */
export interface RouteDef {
  query?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  output: z.ZodTypeAny;
}
const r = <T extends RouteDef>(d: T) => d;

const Ok = z.object({ ok: z.literal(true) });

export const BotInput = z.object({
  name: z.string().min(1).max(40),
  role: z.string().max(60).default(""),
  description: z.string().max(500).default(""),
  instructions: z.string().max(20000).default(""),
  appearance: BotAppearance.partial().optional(),
  harness: z.string().optional(),
  model: z.string().optional(),
  effort: Effort.optional(),
  toolGroups: z.array(ToolGroup).optional(),
  isolated: z.boolean().optional(),
  templateId: z.string().optional(),
});
export type BotInput = z.infer<typeof BotInput>;

export const PublicInstance = z.object({
  harnesses: z.array(HarnessDef),
  defaultHarness: z.string(),
  limits: InstanceSettings.shape.limits,
  boxMode: InstanceSettings.shape.boxMode,
  version: z.string(),
});
export type PublicInstance = z.infer<typeof PublicInstance>;

export const Bootstrap = z.object({
  user: User,
  settings: UserSettings,
  bots: z.array(Bot),
  conversations: z.array(Conversation),
  pendingApprovals: z.array(Approval),
  harnessAuth: z.array(HarnessAuthState),
  instance: PublicInstance,
});
export type Bootstrap = z.infer<typeof Bootstrap>;

export const AttachmentInfo = z.object({ id: z.string(), name: z.string(), mime: z.string(), size: z.number() });
export type AttachmentInfo = z.infer<typeof AttachmentInfo>;

export const BoxStatus = z.object({
  userId: z.string(),
  userName: z.string(),
  botId: z.string().nullable(),
  boxId: z.string(),
  /** External box runtime only: one-time token to start a box-agent by hand. */
  devToken: z.string().nullable().default(null),
  status: z.enum(["starting", "online", "offline", "error"]),
  lastSeenAt: z.string().nullable(),
  screens: z.number().int(),
  runningTasks: z.number().int(),
});

/**
 * Payload of web push and Expo push notifications (Expo: `data` + `categoryId`).
 * Approvals use category "approval" with actions allow/deny; Android channel = category.
 */
export const PushPayload = z.object({
  title: z.string(),
  body: z.string(),
  category: z.enum(["approval", "message", "task", "routine"]),
  data: z.object({
    botId: z.string().optional(),
    conversationId: z.string().optional(),
    approvalId: z.string().optional(),
    taskId: z.string().optional(),
  }),
});
export type PushPayload = z.infer<typeof PushPayload>;

export const API = {
  "GET /api/health": r({ output: z.object({ ok: z.boolean(), version: z.string(), needsSetup: z.boolean() }) }),
  "GET /api/bootstrap": r({ output: Bootstrap }),
  "PATCH /api/me": r({ body: z.object({ name: z.string().trim().min(1).max(80) }), output: User }),
  "GET /api/me/password": r({ output: z.object({ set: z.boolean() }) }),
  "POST /api/me/password": r({ body: z.object({ current: z.string().max(200).optional(), next: z.string().min(10).max(200) }), output: Ok }),
  "PATCH /api/me/settings": r({ body: UserSettings.partial(), output: UserSettings }),
  "POST /api/me/kill-switch": r({ body: z.object({ on: z.boolean() }), output: UserSettings }),

  // Bots
  "GET /api/bots": r({ output: z.array(Bot) }),
  "GET /api/bot-templates": r({ output: z.array(BotTemplate) }),
  "POST /api/bots": r({ body: BotInput, output: z.object({ bot: Bot, conversation: Conversation }) }),
  /** Ask the default harness to turn a free-text description into a bot draft. */
  "POST /api/bots/draft": r({ body: z.object({ description: z.string().min(3) }), output: BotInput }),
  "GET /api/bots/:id": r({ output: Bot }),
  "PATCH /api/bots/:id": r({
    /** `effort: null` clears it (harness default). `archived` sets/clears archivedAt. */
    body: BotInput.partial().extend({ effort: Effort.nullable().optional(), archived: z.boolean().optional() }),
    output: Bot,
  }),
  "DELETE /api/bots/:id": r({ output: Ok }),
  "GET /api/bots/:id/screens": r({ output: z.array(Screen) }),
  "GET /api/bots/:id/files": r({
    query: z.object({ path: z.string().default("") }),
    output: z.object({ entries: z.array(z.object({ name: z.string(), dir: z.boolean(), size: z.number() })) }),
  }),

  // Conversations & messages
  "GET /api/conversations": r({ output: z.array(Conversation) }),
  "POST /api/conversations": r({
    body: z.object({ title: z.string().min(1).max(80), botIds: z.array(z.string()).min(1).max(12), wakeMode: WakeMode.default("mention") }),
    output: Conversation,
  }),
  "PATCH /api/conversations/:id": r({
    body: z.object({
      title: z.string().min(1).max(80).optional(),
      settings: z.object({ wakeMode: WakeMode.optional(), muted: z.boolean().optional() }).optional(),
      botIds: z.array(z.string()).optional(),
      archived: z.boolean().optional(),
      pinned: z.boolean().optional(),
    }),
    output: Conversation,
  }),
  "DELETE /api/conversations/:id": r({ output: Ok }),
  "GET /api/conversations/:id/messages": r({
    query: z.object({ before: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).default(50), taskId: z.string().optional() }),
    output: z.object({ messages: z.array(Message), hasMore: z.boolean() }),
  }),
  "POST /api/conversations/:id/messages": r({
    body: z.object({
      text: z.string().max(100000).default(""),
      attachmentIds: z.array(z.string()).default([]),
      replyToId: z.string().optional(),
      /** Bot ids mentioned with @ (groups). */
      mentions: z.array(z.string()).default([]),
    }),
    output: Message,
  }),
  "POST /api/conversations/:id/stop": r({ output: Ok }),
  "POST /api/conversations/:id/read": r({ body: z.object({ messageId: z.string() }), output: Ok }),
  "POST /api/messages/:id/reactions": r({ body: z.object({ emoji: z.string() }), output: z.array(Reaction) }),
  "DELETE /api/messages/:id": r({ output: Ok }),
  /** Tap on a button / form submit / item action of an interactive card; posted as the person's reply. */
  "POST /api/messages/:id/ui-action": r({ body: z.object({ action: z.string().min(1).max(64), values: z.record(z.string(), UiValue).optional() }), output: Message }),

  // Tasks
  "GET /api/tasks": r({ query: z.object({ botId: z.string().optional(), status: z.enum(["active", "all"]).default("active") }), output: z.array(Task) }),
  "GET /api/tasks/:id": r({ output: z.object({ task: Task, messages: z.array(Message) }) }),
  "POST /api/tasks/:id/cancel": r({ output: Task }),
  "POST /api/tasks/:id/message": r({ body: z.object({ text: z.string().min(1) }), output: Ok }),

  // Approvals & policy
  "GET /api/approvals": r({ query: z.object({ status: z.enum(["pending", "all"]).default("pending") }), output: z.array(Approval) }),
  "GET /api/approvals/:id": r({ output: Approval }),
  "POST /api/approvals/:id/answer": r({ body: z.object({ answer: ApprovalAnswer }), output: Approval }),
  "GET /api/policy-rules": r({ output: z.array(PolicyRule) }),
  "POST /api/policy-rules": r({ body: PolicyRule.pick({ botId: true, toolPattern: true, decision: true }), output: PolicyRule }),
  "DELETE /api/policy-rules/:id": r({ output: Ok }),

  // Memory, skills, routines
  "GET /api/memories": r({ query: z.object({ botId: z.string().optional(), q: z.string().optional() }), output: z.array(Memory) }),
  "POST /api/memories": r({ body: z.object({ botId: z.string().nullable(), content: z.string().min(1), tags: z.array(z.string()).default([]) }), output: Memory }),
  "PATCH /api/memories/:id": r({ body: z.object({ content: z.string().optional(), tags: z.array(z.string()).optional() }), output: Memory }),
  "DELETE /api/memories/:id": r({ output: Ok }),
  "GET /api/skills": r({ query: z.object({ botId: z.string().optional() }), output: z.array(Skill) }),
  "POST /api/skills": r({ body: Skill.pick({ botId: true, name: true, description: true, body: true }), output: Skill }),
  "PATCH /api/skills/:id": r({ body: Skill.pick({ description: true, body: true, enabled: true }).partial(), output: Skill }),
  "DELETE /api/skills/:id": r({ output: Ok }),
  "GET /api/routines": r({ query: z.object({ botId: z.string().optional() }), output: z.array(Routine) }),
  "POST /api/routines": r({ body: Routine.pick({ botId: true, name: true, cron: true, prompt: true, enabled: true }), output: Routine }),
  "PATCH /api/routines/:id": r({ body: Routine.pick({ name: true, cron: true, prompt: true, enabled: true }).partial(), output: Routine }),
  "DELETE /api/routines/:id": r({ output: Ok }),
  "POST /api/routines/:id/run": r({ output: Ok }),

  // Screens
  "POST /api/screens/:id/takeover": r({ output: Screen }),
  "POST /api/screens/:id/release": r({ output: Screen }),

  // Harnesses
  "GET /api/harness": r({ output: z.object({ harnesses: z.array(HarnessDef), auth: z.array(HarnessAuthState) }) }),
  "GET /api/harness/:id/models": r({ output: z.array(ModelInfo) }),
  "POST /api/harness/:id/login": r({ output: z.object({ loginId: z.string() }) }),
  "POST /api/harness/login/:loginId/input": r({ body: z.object({ text: z.string().max(4096) }), output: Ok }),
  "POST /api/harness/login/:loginId/cancel": r({ output: Ok }),
  "POST /api/harness/:id/logout": r({ output: Ok }),

  // Misc
  "POST /api/undo/:token": r({ output: Ok }),
  "GET /api/push/vapid-key": r({ output: z.object({ publicKey: z.string() }) }),
  "POST /api/push/subscribe": r({
    body: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("expo"), token: z.string() }),
      z.object({ kind: z.literal("web"), endpoint: z.string(), keys: z.object({ p256dh: z.string(), auth: z.string() }) }),
    ]),
    output: Ok,
  }),

  // Admin (role admin only)
  "GET /api/admin/users": r({ output: z.array(User) }),
  "POST /api/admin/users": r({
    body: z.object({ email: z.string().email(), name: z.string().min(1), password: z.string().min(10), role: Role.default("user") }),
    output: User,
  }),
  "PATCH /api/admin/users/:id": r({ body: z.object({ name: z.string().optional(), role: Role.optional(), password: z.string().min(10).optional() }), output: User }),
  "DELETE /api/admin/users/:id": r({ output: Ok }),
  "GET /api/admin/settings": r({ output: InstanceSettings }),
  "PATCH /api/admin/settings": r({ body: InstanceSettings.partial(), output: InstanceSettings }),
  "GET /api/admin/status": r({ output: z.object({ version: z.string(), boxes: z.array(BoxStatus), runningTasks: z.number().int() }) }),

  // Box page: files, desktop, terminals of the person's own box (box-space.ts)
  ...BoxSpaceApi,

  // Harness installs, storage management, usage (storage.ts)
  ...StorageApi,

  // Extensions: MCP servers, skills, plugins (extensions.ts)
  ...ExtensionsApi,
} as const satisfies Record<string, RouteDef>;

export type ApiRoutes = typeof API;
export type RouteKey = keyof ApiRoutes;

type PathParams<P extends string> = P extends `${string}:${infer Param}/${infer Rest}`
  ? { [K in Param | keyof PathParams<`/${Rest}`>]: string }
  : P extends `${string}:${infer Param}`
    ? { [K in Param]: string }
    : Record<never, never>;

export type RouteParams<K extends RouteKey> = PathParams<K extends `${string} ${infer P}` ? P : never>;
export type RouteQuery<K extends RouteKey> = ApiRoutes[K] extends { query: z.ZodTypeAny } ? z.input<ApiRoutes[K]["query"]> : undefined;
export type RouteBody<K extends RouteKey> = ApiRoutes[K] extends { body: z.ZodTypeAny } ? z.input<ApiRoutes[K]["body"]> : undefined;
export type RouteOutput<K extends RouteKey> = z.infer<ApiRoutes[K]["output"]>;

/*
 * Non-JSON endpoints (not in API):
 * - POST /api/attachments            multipart/form-data field "file" → AttachmentInfo
 * - GET  /api/attachments/:id        file download (auth required; cookie, bearer or ?token=)
 * - GET  /api/ws                     client WebSocket (ws.ts)
 * - GET  /api/screens/:id/vnc        WebSocket proxy to the box websockify (noVNC), owner only
 * - ALL  /api/auth/*                 Better Auth
 * - ALL  /mcp                        MCP gateway (Streamable HTTP, bearer = session MCP token)
 * - GET  /box/ws                     box-agent WebSocket (box.ts), bearer = BOX_TOKEN
 */
