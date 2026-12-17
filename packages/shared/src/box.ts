import { z } from "zod";
import { Effort, HarnessAuthState, HarnessDef, ModelInfo } from "./entities";
import { BotEvent } from "./events";
import { BoxSpaceEvents, BoxSpaceRpc } from "./box-space";
import { StorageBoxEvents, StorageBoxRpc } from "./storage";

/**
 * Protocol between core and box-agent over one WebSocket (`/box/ws`).
 * The box-agent connects outbound to core and authenticates with its BOX_TOKEN.
 *
 * Two kinds of frames:
 * - RPC: `{ kind: "req", reqId, method, params }` → `{ kind: "res", reqId, ok, result | error }`.
 *   Either side may call the other (see BoxRpc / CoreRpc).
 * - Push events: `{ kind: "evt", event: BoxEvent }` (box → core only).
 */

export const McpConfig = z.object({
  /** Streamable HTTP endpoint of the core MCP gateway, reachable from inside the box. */
  url: z.string(),
  /** Short-lived bearer token bound to user + bot + session/task. */
  token: z.string(),
  /** native: expose all tools (harness has its own tool search). meta: expose only tools_search/tools_call + core tools. */
  mode: z.enum(["native", "meta"]),
});
export type McpConfig = z.infer<typeof McpConfig>;

export const SkillFile = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  /** Extra files next to SKILL.md (relative path → text). */
  files: z.record(z.string(), z.string()).default({}),
});
/** Input type: `files` may be omitted. */
export type SkillFile = z.input<typeof SkillFile>;

export const PromptInput = z.object({
  text: z.string(),
  /** Absolute paths inside the box (attachments are copied in by core before the turn). */
  images: z.array(z.string()).default([]),
  files: z.array(z.string()).default([]),
});
export type PromptInput = z.infer<typeof PromptInput>;

export const TurnStartParams = z.object({
  runId: z.string(),
  botId: z.string(),
  /** Conversation id for main sessions, task id for tasks. Keys the native session. */
  sessionKey: z.string(),
  harness: HarnessDef,
  model: z.string(),
  effort: Effort.optional(),
  /** Absolute working directory in the box, created if missing. */
  cwd: z.string(),
  /** Bot instructions + BibuBots runtime rules; appended to the harness system prompt. */
  systemPrompt: z.string(),
  /** Extra context for a fresh session after a harness switch (context pack). */
  contextPack: z.string().optional(),
  prompt: PromptInput,
  /** Resume this native session if set. */
  resumeSessionId: z.string().optional(),
  mcp: McpConfig,
  skills: z.array(SkillFile).default([]),
  /** Display number of the bot's screen, exported as DISPLAY for the harness. */
  display: z.number().int().optional(),
  /** Permission posture inside the box. Native harness approvals are always routed to core. */
  permission: z.enum(["ask", "auto_read", "full"]).default("ask"),
  budgetSeconds: z.number().int().optional(),
});
export type TurnStartParams = z.infer<typeof TurnStartParams>;

export const ScreenEnsureParams = z.object({
  botId: z.string(),
  kind: z.enum(["main", "extra"]),
  /** For extra screens: copy the Chromium profile of this display first. */
  copyProfileFromDisplay: z.number().int().optional(),
});
export const ScreenInfo = z.object({
  display: z.number().int(),
  /** websockify port inside the box network for noVNC. */
  vncPort: z.number().int(),
  /** Chromium remote debugging port (box-local). */
  cdpPort: z.number().int(),
});
export type ScreenInfo = z.infer<typeof ScreenInfo>;

export const ToolContent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image"), data: z.string(), mimeType: z.string() }),
]);
export type ToolContent = z.infer<typeof ToolContent>;

export const ToolResult = z.object({ isError: z.boolean().default(false), content: z.array(ToolContent) });
export type ToolResult = z.infer<typeof ToolResult>;

/** Methods core calls on the box-agent. */
export const BoxRpc = {
  "turn.start": { params: TurnStartParams, result: z.object({ accepted: z.boolean() }) },
  "turn.interrupt": { params: z.object({ runId: z.string() }), result: z.object({ ok: z.boolean() }) },
  "turn.steer": { params: z.object({ runId: z.string(), text: z.string() }), result: z.object({ accepted: z.boolean() }) },
  "approval.answer": {
    params: z.object({ runId: z.string(), requestId: z.string(), decision: z.enum(["allow", "deny"]), message: z.string().optional() }),
    result: z.object({ ok: z.boolean() }),
  },
  "harness.status": { params: z.object({ harnesses: z.array(HarnessDef) }), result: z.object({ states: z.array(HarnessAuthState) }) },
  "harness.models": { params: z.object({ harness: HarnessDef }), result: z.object({ models: z.array(ModelInfo) }) },
  "harness.login.start": {
    params: z.object({ loginId: z.string(), harness: HarnessDef }),
    result: z.object({ started: z.boolean() }),
  },
  /** Raw text to the login PTY's stdin (e.g. the one-time code). Never logged or stored. */
  "harness.login.input": { params: z.object({ loginId: z.string(), text: z.string() }), result: z.object({ ok: z.boolean() }) },
  "harness.login.cancel": { params: z.object({ loginId: z.string() }), result: z.object({ ok: z.boolean() }) },
  "harness.logout": { params: z.object({ harness: HarnessDef }), result: z.object({ ok: z.boolean() }) },
  "screen.ensure": { params: ScreenEnsureParams, result: ScreenInfo },
  "screen.destroy": { params: z.object({ display: z.number().int() }), result: z.object({ ok: z.boolean() }) },
  /** Execute a box-side tool (browser_*, screen_* computer use) for a bot on a display. */
  "tool.exec": {
    params: z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()), botId: z.string(), display: z.number().int(), tabKey: z.string().optional() }),
    result: ToolResult,
  },
  "files.list": {
    params: z.object({ path: z.string() }),
    result: z.object({ entries: z.array(z.object({ name: z.string(), dir: z.boolean(), size: z.number() })) }),
  },
  "files.read": { params: z.object({ path: z.string() }), result: z.object({ base64: z.string() }) },
  "files.write": { params: z.object({ path: z.string(), base64: z.string() }), result: z.object({ ok: z.boolean() }) },
  "skills.sync": { params: z.object({ botId: z.string(), cwd: z.string(), skills: z.array(SkillFile) }), result: z.object({ ok: z.boolean() }) },
  // ---- box page: files browser, desktop, terminals (box-space.ts)
  ...BoxSpaceRpc,
  // ---- harness installs + storage management (storage.ts)
  ...StorageBoxRpc,
} as const;
export type BoxRpcMethod = keyof typeof BoxRpc;
export type BoxRpcParams<M extends BoxRpcMethod> = z.input<(typeof BoxRpc)[M]["params"]>;
export type BoxRpcResult<M extends BoxRpcMethod> = z.infer<(typeof BoxRpc)[M]["result"]>;

/** Methods the box-agent calls on core. */
export const CoreRpc = {
  hello: {
    params: z.object({
      boxId: z.string(),
      version: z.string(),
      harnesses: z.array(z.object({ id: z.string(), installed: z.boolean(), version: z.string().optional() })),
    }),
    result: z.object({ userId: z.string(), botId: z.string().nullable(), mcpUrl: z.string() }),
  },
} as const;
export type CoreRpcMethod = keyof typeof CoreRpc;

/** Events the box-agent pushes to core. */
export const BoxEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("run.event"), runId: z.string(), event: BotEvent }),
  z.object({
    type: z.literal("login.prompt"),
    loginId: z.string(),
    /** URL to open in the user's browser, if detected. */
    url: z.string().optional(),
    /** Device/user code to show, if detected (codex device auth). */
    code: z.string().optional(),
    /** Sanitized PTY output for display. */
    text: z.string(),
    needsInput: z.boolean(),
  }),
  z.object({ type: z.literal("login.done"), loginId: z.string(), ok: z.boolean(), detail: z.string().optional() }),
  z.object({ type: z.literal("screen.activity"), display: z.number().int() }),
  // ---- box page: terminal output/exit (box-space.ts)
  ...BoxSpaceEvents,
  // ---- harness install progress (storage.ts)
  ...StorageBoxEvents,
]);
export type BoxEvent = z.infer<typeof BoxEvent>;

export const BoxFrame = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("req"), reqId: z.string(), method: z.string(), params: z.unknown() }),
  z.object({
    kind: z.literal("res"),
    reqId: z.string(),
    ok: z.boolean(),
    result: z.unknown().optional(),
    error: z.string().optional(),
  }),
  z.object({ kind: z.literal("evt"), event: BoxEvent }),
  z.object({ kind: z.literal("ping") }),
  z.object({ kind: z.literal("pong") }),
]);
export type BoxFrame = z.infer<typeof BoxFrame>;
