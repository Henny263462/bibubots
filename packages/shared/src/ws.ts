import { z } from "zod";
import {
  Approval,
  Bot,
  Conversation,
  HarnessAuthState,
  Message,
  Reaction,
  Routine,
  Screen,
  User,
  Task,
} from "./entities";
import { StorageServerEvents } from "./storage";

/**
 * Realtime protocol between core and clients (web, desktop, mobile) over `/api/ws`.
 * Auth: session cookie (web) or `?token=<bearer>` (mobile/desktop).
 * Every event is scoped to the authenticated user; core never sends other users' data.
 * Mutations go through REST (see api.ts); the socket is for live updates.
 */
export const ServerEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), userId: z.string(), serverTime: z.string() }),
  z.object({ type: z.literal("message.created"), message: Message }),
  /** Append streamed text to a message part. Clients create the part if it does not exist yet. */
  z.object({
    type: z.literal("message.delta"),
    conversationId: z.string(),
    messageId: z.string(),
    partIndex: z.number().int(),
    partType: z.enum(["text", "thinking"]),
    text: z.string(),
  }),
  z.object({ type: z.literal("message.updated"), message: Message }),
  z.object({ type: z.literal("message.deleted"), conversationId: z.string(), messageId: z.string() }),
  z.object({ type: z.literal("reactions.changed"), conversationId: z.string(), messageId: z.string(), reactions: z.array(Reaction) }),
  z.object({ type: z.literal("conversation.updated"), conversation: Conversation }),
  z.object({ type: z.literal("conversation.deleted"), conversationId: z.string() }),
  z.object({ type: z.literal("bot.updated"), bot: Bot }),
  /** Own profile changed (name), e.g. from another device. */
  z.object({ type: z.literal("user.updated"), user: User }),
  z.object({ type: z.literal("bot.deleted"), botId: z.string() }),
  z.object({ type: z.literal("task.updated"), task: Task }),
  z.object({ type: z.literal("approval.updated"), approval: Approval }),
  z.object({ type: z.literal("routine.updated"), routine: Routine }),
  z.object({ type: z.literal("screen.updated"), screen: Screen }),
  z.object({ type: z.literal("screen.deleted"), screenId: z.string(), botId: z.string() }),
  z.object({ type: z.literal("harness.auth"), states: z.array(HarnessAuthState) }),
  z.object({
    type: z.literal("harness.login.prompt"),
    loginId: z.string(),
    harness: z.string(),
    url: z.string().optional(),
    code: z.string().optional(),
    text: z.string(),
    needsInput: z.boolean(),
  }),
  z.object({ type: z.literal("harness.login.done"), loginId: z.string(), harness: z.string(), ok: z.boolean(), detail: z.string().optional() }),
  /** Bot is typing/working in a conversation (ephemeral). */
  z.object({ type: z.literal("bot.activity"), conversationId: z.string(), botId: z.string(), activity: z.enum(["thinking", "working", "idle"]) }),
  z.object({ type: z.literal("toast"), level: z.enum(["info", "success", "warning", "error"]), text: z.string() }),
  // ---- harness install progress (storage.ts)
  ...StorageServerEvents,
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

export const ClientEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("conversation.read"), conversationId: z.string(), messageId: z.string() }),
  z.object({ type: z.literal("conversation.focus"), conversationId: z.string().nullable() }),
]);
export type ClientEvent = z.infer<typeof ClientEvent>;
