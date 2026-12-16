import { z } from "zod";
import { Risk } from "./entities";

/**
 * Neutral events every harness adapter (claude, codex, acp) produces for one turn.
 * The box-agent emits them; core turns them into messages and forwards them to clients.
 * Shapes are kept close to ACP `session/update` so the ACP adapter is a thin mapping.
 */
export const BotEvent = z.discriminatedUnion("type", [
  /** Streaming assistant text. `messageKey` groups deltas belonging to one visible message. */
  z.object({ type: z.literal("text.delta"), messageKey: z.string(), text: z.string() }),
  z.object({ type: z.literal("text.done"), messageKey: z.string(), text: z.string() }),
  z.object({ type: z.literal("thinking.delta"), messageKey: z.string(), text: z.string() }),
  z.object({
    type: z.literal("tool.start"),
    callId: z.string(),
    /** Native tool name, e.g. "Bash", "mcp__bibu__task_start", "shell". */
    tool: z.string(),
    /** Short German title for the UI, e.g. "Liest Datei notes.md". */
    title: z.string(),
    input: z.unknown().optional(),
  }),
  z.object({ type: z.literal("tool.update"), callId: z.string(), output: z.string() }),
  z.object({
    type: z.literal("tool.end"),
    callId: z.string(),
    status: z.enum(["done", "error", "denied"]),
    output: z.string().optional(),
  }),
  z.object({
    type: z.literal("plan"),
    entries: z.array(z.object({ content: z.string(), status: z.enum(["pending", "in_progress", "completed"]) })),
  }),
  z.object({
    type: z.literal("file.change"),
    path: z.string(),
    change: z.enum(["create", "edit", "delete"]),
  }),
  /** The harness wants permission for a native tool (Bash, edit, …). Core answers via box `approval.answer`. */
  z.object({
    type: z.literal("approval.request"),
    requestId: z.string(),
    tool: z.string(),
    input: z.unknown(),
    summary: z.string(),
    risk: Risk,
  }),
  z.object({
    type: z.literal("usage"),
    inputTokens: z.number().optional(),
    outputTokens: z.number().optional(),
    costUsd: z.number().optional(),
    /** Plan limit hints if the harness reports them, e.g. "5h: 72%". */
    limits: z.array(z.object({ label: z.string(), usedPercent: z.number(), resetsAt: z.string().optional() })).optional(),
  }),
  /** Native session id became known (for resume). */
  z.object({ type: z.literal("session"), nativeSessionId: z.string() }),
  z.object({
    type: z.literal("turn.end"),
    reason: z.enum(["completed", "interrupted", "error", "limit"]),
    /** Final assistant text of the turn, if any. */
    finalText: z.string().optional(),
  }),
  z.object({ type: z.literal("error"), message: z.string(), retryable: z.boolean().default(false) }),
]);
export type BotEvent = z.infer<typeof BotEvent>;
