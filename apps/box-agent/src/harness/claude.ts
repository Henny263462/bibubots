import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  query,
  type CanUseTool,
  type ModelInfo as SdkModelInfo,
  type Options,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKRateLimitInfo,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { BotEvent, Effort, HarnessAuthState, HarnessDef, ModelInfo } from "@bibubots/shared";
import { MCP_SERVER_NAME } from "@bibubots/shared";
import { boxPath, claudeConfigDir, config, harnessEnv } from "../config.js";
import { errMsg, log } from "../log.js";
import { AsyncQueue } from "../util/async-queue.js";
import { execFile, which } from "../util/proc.js";
import { approvalSummary, clipOutput, toolRisk, toolTitle } from "./titles.js";
import { joinInstructions } from "./skills.js";
import type { HarnessAdapter, HarnessTurn, RunContext } from "./types.js";

const require = createRequire(import.meta.url);

/** Tools that make no sense in a headless, per-turn session. */
const DISALLOWED_TOOLS = [
  "AskUserQuestion",
  "CronCreate",
  "CronDelete",
  "CronList",
  "ScheduleWakeup",
  "PushNotification",
  "RemoteTrigger",
  "EnterWorktree",
  "ExitWorktree",
];

const READ_TOOLS = new Set(["Read", "Glob", "Grep", "LS", "WebFetch", "WebSearch", "TodoWrite", "ToolSearch", "BashOutput", "Skill"]);

const IMAGE_MIME: Record<string, "image/png" | "image/jpeg" | "image/gif" | "image/webp"> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

/** Path of the claude binary bundled with the Agent SDK (platform package), if present. */
export function bundledClaudeBinary(): string | null {
  const name = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`;
  try {
    const pkg = require.resolve(`${name}/package.json`);
    return path.join(path.dirname(pkg), process.platform === "win32" ? "claude.exe" : "claude");
  } catch {
    return null;
  }
}

/** The `claude` CLI for auth commands: explicit env, PATH, or the SDK's bundled binary. */
export async function claudeCli(): Promise<string | null> {
  return config().claudeExecutable ?? (await which("claude")) ?? bundledClaudeBinary();
}

function claudeEnv(display?: number): Record<string, string> {
  return harnessEnv({
    display,
    extra: {
      CLAUDE_CONFIG_DIR: claudeConfigDir(),
      DISABLE_AUTOUPDATER: "1",
      CLAUDE_AGENT_SDK_CLIENT_APP: "bibubots-box-agent/0.1.0",
      // No browser inside the box for login flows.
      BROWSER: "true",
    },
  });
}

function userMessage(content: SDKUserMessage["message"]["content"], priority?: SDKUserMessage["priority"]): SDKUserMessage {
  return { type: "user", message: { role: "user", content }, parent_tool_use_id: null, ...(priority ? { priority } : {}) };
}

async function buildPromptContent(prompt: RunContext["params"]["prompt"]): Promise<SDKUserMessage["message"]["content"]> {
  const blocks: Array<Record<string, unknown>> = [];
  let text = prompt.text;
  if (prompt.files.length) text += `\n\nAngehängte Dateien:\n${prompt.files.map((f) => `- ${f}`).join("\n")}`;
  for (const img of prompt.images) {
    const mime = IMAGE_MIME[path.extname(img).toLowerCase()];
    try {
      if (!mime) throw new Error("unsupported image type");
      const data = (await readFile(boxPath(img))).toString("base64");
      blocks.push({ type: "image", source: { type: "base64", media_type: mime, data } });
    } catch {
      text += `\n(Bild: ${img})`;
    }
  }
  if (!blocks.length) return text;
  blocks.push({ type: "text", text });
  return blocks as unknown as SDKUserMessage["message"]["content"];
}

function rateLimitLabel(t: SDKRateLimitInfo["rateLimitType"]): string {
  switch (t) {
    case "five_hour":
      return "5h";
    case "seven_day":
      return "Woche";
    case "seven_day_opus":
      return "Woche (Opus)";
    case "seven_day_sonnet":
      return "Woche (Sonnet)";
    case "overage":
    case "seven_day_overage_included":
      return "Zusatz";
    default:
      return "Limit";
  }
}

export function rateLimitToUsage(info: SDKRateLimitInfo): Extract<BotEvent, { type: "usage" }> | null {
  if (info.utilization === undefined && info.status !== "rejected") return null;
  const used = info.utilization === undefined ? 100 : info.utilization <= 1 ? info.utilization * 100 : info.utilization;
  const resetsAt = info.resetsAt ? new Date(info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt).toISOString() : undefined;
  return { type: "usage", limits: [{ label: rateLimitLabel(info.rateLimitType), usedPercent: Math.round(used), ...(resetsAt ? { resetsAt } : {}) }] };
}

/**
 * Maps SDK messages of one turn to BotEvents. Stateful (tracks message ids and tool calls). Exported for tests.
 */
export class ClaudeEventMapper {
  private currentMessageId = "";
  private sessionSent = false;
  readonly deniedToolUses = new Set<string>();
  private toolNames = new Map<string, string>();
  lastAssistantError: string | undefined;

  map(msg: SDKMessage): BotEvent[] {
    const out: BotEvent[] = [];
    if (!this.sessionSent && "session_id" in msg && typeof msg.session_id === "string" && msg.session_id) {
      this.sessionSent = true;
      out.push({ type: "session", nativeSessionId: msg.session_id });
    }
    switch (msg.type) {
      case "stream_event": {
        if (msg.parent_tool_use_id) break;
        const ev = msg.event;
        if (ev.type === "message_start") this.currentMessageId = ev.message.id;
        else if (ev.type === "content_block_delta") {
          if (ev.delta.type === "text_delta") out.push({ type: "text.delta", messageKey: this.currentMessageId || msg.uuid, text: ev.delta.text });
          else if (ev.delta.type === "thinking_delta")
            out.push({ type: "thinking.delta", messageKey: this.currentMessageId || msg.uuid, text: ev.delta.thinking });
        }
        break;
      }
      case "assistant": {
        if (msg.error) this.lastAssistantError = msg.error;
        if (msg.parent_tool_use_id) break;
        // The CLI reports account problems as a synthetic English assistant text
        // ("Not logged in · Please run /login"). Show a German hint instead.
        const hint = msg.error ? CLAUDE_ERROR_HINTS[msg.error] : undefined;
        if (hint) {
          out.push({ type: "error", message: hint, retryable: false });
          break;
        }
        const text = msg.message.content
          .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
          .map((b) => b.text)
          .join("");
        if (text) out.push({ type: "text.done", messageKey: msg.message.id, text });
        for (const block of msg.message.content) {
          if (block.type === "tool_use" || block.type === "server_tool_use" || block.type === "mcp_tool_use") {
            const name = block.type === "mcp_tool_use" ? `mcp__${block.server_name}__${block.name}` : block.name;
            this.toolNames.set(block.id, name);
            out.push({ type: "tool.start", callId: block.id, tool: name, title: toolTitle(name, block.input), input: block.input });
          }
        }
        break;
      }
      case "user": {
        if (msg.parent_tool_use_id) break;
        const content = msg.message.content;
        if (typeof content === "string") break;
        for (const block of content) {
          if (block.type !== "tool_result") continue;
          const output =
            typeof block.content === "string"
              ? block.content
              : (block.content ?? [])
                  .map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
                  .join("\n");
          const status = this.deniedToolUses.has(block.tool_use_id) ? "denied" : block.is_error ? "error" : "done";
          out.push({ type: "tool.end", callId: block.tool_use_id, status, output: clipOutput(output) });
          // Edits are visible as file changes.
          const name = this.toolNames.get(block.tool_use_id);
          const res = msg.tool_use_result as { filePath?: string; type?: string } | undefined;
          if (status === "done" && res?.filePath && (name === "Write" || name === "Edit" || name === "MultiEdit")) {
            out.push({ type: "file.change", path: res.filePath, change: res.type === "create" ? "create" : "edit" });
          }
        }
        break;
      }
      case "rate_limit_event": {
        const u = rateLimitToUsage(msg.rate_limit_info);
        if (u) out.push(u);
        break;
      }
      case "result": {
        const u = msg.usage;
        out.push({
          type: "usage",
          inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          outputTokens: u.output_tokens ?? 0,
          costUsd: msg.total_cost_usd,
        });
        break;
      }
      default:
        break;
    }
    return out;
  }

  endFromResult(msg: Extract<SDKMessage, { type: "result" }>, interrupted: boolean): Extract<BotEvent, { type: "turn.end" }> {
    // Account errors already produced a German hint; the CLI's English result text is dropped.
    const hinted = this.lastAssistantError !== undefined && CLAUDE_ERROR_HINTS[this.lastAssistantError] !== undefined;
    if (hinted && !interrupted) return { type: "turn.end", reason: "error" };
    if (msg.subtype === "success" && !msg.is_error) return { type: "turn.end", reason: "completed", finalText: msg.result };
    if (interrupted) return { type: "turn.end", reason: "interrupted" };
    if (msg.subtype === "error_max_turns" || msg.subtype === "error_max_budget_usd") return { type: "turn.end", reason: "limit" };
    if (this.lastAssistantError === "rate_limit" || msg.terminal_reason === "five_hour_line_reached" || msg.terminal_reason === "blocking_limit")
      return { type: "turn.end", reason: "limit" };
    return { type: "turn.end", reason: "error", ...(msg.subtype === "success" ? { finalText: msg.result } : {}) };
  }
}

const CLAUDE_ERROR_HINTS: Partial<Record<string, string>> = {
  authentication_failed: "Claude ist nicht angemeldet. Bitte unter Einstellungen → Harnesses „Verbinden“ wählen.",
  oauth_org_not_allowed: "Dieses Claude-Konto darf hier nicht genutzt werden (Organisation nicht erlaubt).",
  account_on_hold: "Das Claude-Konto ist gesperrt oder pausiert. Bitte bei Anthropic prüfen.",
  verification_required: "Claude verlangt eine Bestätigung des Kontos. Bitte neu verbinden.",
  billing_error: "Claude meldet ein Abrechnungsproblem. Bitte Abo oder Guthaben prüfen.",
  cloud_credential_error: "Die Zugangsdaten für Claude sind ungültig. Bitte neu verbinden.",
  model_not_found: "Das gewählte Modell gibt es nicht (mehr). Bitte im Bot-Profil ein anderes wählen.",
};

export class ClaudeAdapter implements HarnessAdapter {
  readonly kind = "claude" as const;

  startTurn(ctx: RunContext): HarnessTurn {
    const p = ctx.params;
    const events = new AsyncQueue<BotEvent>();
    const input = new AsyncQueue<SDKUserMessage>();
    const mapper = new ClaudeEventMapper();
    const abortController = new AbortController();
    ctx.signal.addEventListener("abort", () => abortController.abort(), { once: true });
    let q: Query | null = null;
    let interrupted = false;
    let finished = false;

    const canUseTool: CanUseTool = async (toolName, toolInput, opts): Promise<PermissionResult> => {
      if (toolName === "AskUserQuestion") return { behavior: "deny", message: "Stelle Rückfragen direkt als Chat-Antwort." };
      const risk = toolRisk(toolName, toolInput);
      if (p.permission === "auto_read" && READ_TOOLS.has(toolName)) return { behavior: "allow" };
      const decision = await ctx.requestApproval({
        tool: `harness:${toolName}`,
        input: toolInput,
        summary: approvalSummary(toolName, toolInput),
        risk,
      });
      if (opts.signal.aborted) return { behavior: "deny", message: "Abgebrochen." };
      if (decision.decision === "allow") return { behavior: "allow" };
      mapper.deniedToolUses.add(opts.toolUseID);
      return { behavior: "deny", message: decision.message ?? "Vom Menschen abgelehnt." };
    };

    const options: Options = {
      cwd: p.localCwd,
      env: claudeEnv(p.display),
      abortController,
      includePartialMessages: true,
      systemPrompt: { type: "preset", preset: "claude_code", append: joinInstructions(p.systemPrompt, p.contextPack) },
      mcpServers: {
        [MCP_SERVER_NAME]: { type: "http", url: p.mcp.url, headers: { Authorization: `Bearer ${p.mcp.token}` } },
      },
      // Gateway tools are policy-checked in core; never ask twice.
      allowedTools: [`mcp__${MCP_SERVER_NAME}`],
      disallowedTools: DISALLOWED_TOOLS,
      skills: "all",
      settingSources: ["user", "project"],
      ...(p.permission === "full"
        ? { permissionMode: "bypassPermissions", allowDangerouslySkipPermissions: true }
        : { permissionMode: "default", canUseTool }),
      ...(p.model && p.model !== "default" ? { model: p.model } : {}),
      ...(p.effort ? { effort: p.effort } : {}),
      ...(p.resumeSessionId ? { resume: p.resumeSessionId } : {}),
      ...(config().claudeExecutable ? { pathToClaudeCodeExecutable: config().claudeExecutable } : {}),
      stderr: (data: string) => log.debug("claude stderr", { runId: ctx.runId, data: data.slice(0, 500) }),
    };

    const run = async () => {
      try {
        input.push(userMessage(await buildPromptContent(p.prompt)));
        q = query({ prompt: input, options });
        for await (const msg of q) {
          for (const ev of mapper.map(msg)) events.push(ev);
          if (msg.type === "result") {
            if (msg.subtype !== "success" && msg.errors?.length && !interrupted) {
              events.push({ type: "error", message: msg.errors.join("; "), retryable: false });
            }
            // More queued (steered) user messages → keep going.
            if (msg.queued_turn_count && msg.queued_turn_count > 0 && !interrupted) continue;
            finished = true;
            input.close();
            events.push(mapper.endFromResult(msg, interrupted));
            break;
          }
        }
        if (!finished) events.push({ type: "turn.end", reason: interrupted ? "interrupted" : "error" });
      } catch (e) {
        if (!interrupted) events.push({ type: "error", message: errMsg(e), retryable: false });
        events.push({ type: "turn.end", reason: interrupted ? "interrupted" : "error" });
      } finally {
        finished = true;
        input.close();
        try {
          (q as Query | null)?.close();
        } catch {
          // already closed
        }
        events.close();
      }
    };
    void run();

    return {
      events,
      steer: async (text) => {
        if (finished || input.isClosed) return false;
        return input.push(userMessage(text, "next"));
      },
      interrupt: async () => {
        if (finished) return;
        interrupted = true;
        try {
          await (q as Query | null)?.interrupt();
        } catch {
          abortController.abort();
        }
      },
    };
  }

  async authStatus(def: HarnessDef): Promise<HarnessAuthState> {
    if (config().claudeAuthMethod === "api_key" && process.env.ANTHROPIC_API_KEY) {
      return { harness: def.id, status: "ready", method: "api_key" };
    }
    const cli = await claudeCli();
    if (!cli) return { harness: def.id, status: "error", detail: "claude ist nicht installiert" };
    try {
      const res = await execFile(cli, ["auth", "status"], { env: claudeEnv(), timeoutMs: 30_000 });
      return parseClaudeAuthStatus(def.id, res.stdout, res.code);
    } catch (e) {
      return { harness: def.id, status: "error", detail: errMsg(e) };
    }
  }

  async listModels(def: HarnessDef): Promise<ModelInfo[]> {
    try {
      const models = await withTimeout(sdkSupportedModels(), 30_000);
      if (models.length) return models.map((m) => sdkModelToInfo(def.id, m));
    } catch (e) {
      log.info("claude model list fallback", { error: errMsg(e) });
    }
    return CLAUDE_FALLBACK_MODELS.map((m) => ({ ...m, harness: def.id }));
  }

  async loginCommand(): Promise<{ file: string; args: string[]; env: Record<string, string> } | null> {
    const cli = await claudeCli();
    return cli ? { file: cli, args: ["auth", "login", "--claudeai"], env: claudeEnv() } : null;
  }

  async logout(): Promise<boolean> {
    const cli = await claudeCli();
    if (!cli) return false;
    const res = await execFile(cli, ["auth", "logout"], { env: claudeEnv(), timeoutMs: 30_000 });
    return res.code === 0;
  }
}

async function sdkSupportedModels(): Promise<SdkModelInfo[]> {
  const input = new AsyncQueue<SDKUserMessage>();
  const q = query({
    prompt: input,
    options: {
      env: claudeEnv(),
      settingSources: [],
      ...(config().claudeExecutable ? { pathToClaudeCodeExecutable: config().claudeExecutable } : {}),
    },
  });
  try {
    return await q.supportedModels();
  } finally {
    input.close();
    q.close();
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

const ALL_EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

function sdkModelToInfo(harness: string, m: SdkModelInfo): ModelInfo {
  return {
    harness,
    id: m.value,
    label: m.displayName || m.value,
    efforts: m.supportsEffort ? (m.supportedEffortLevels ?? ALL_EFFORTS) : [],
    isDefault: m.value === "default",
  };
}

export const CLAUDE_FALLBACK_MODELS: Array<Omit<ModelInfo, "harness">> = [
  { id: "default", label: "Standard (empfohlen)", efforts: ALL_EFFORTS, isDefault: true },
  { id: "opus", label: "Opus", efforts: ALL_EFFORTS },
  { id: "sonnet", label: "Sonnet", efforts: ["low", "medium", "high"] },
  { id: "haiku", label: "Haiku", efforts: [] },
];

/** Parse `claude auth status` JSON output. Exported for tests. */
export function parseClaudeAuthStatus(harness: string, stdout: string, code: number | null): HarnessAuthState {
  const start = stdout.indexOf("{");
  try {
    const j = JSON.parse(stdout.slice(start)) as {
      loggedIn?: boolean;
      authMethod?: string;
      email?: string;
      account?: { email?: string };
      orgName?: string;
      subscriptionType?: string;
    };
    if (!j.loggedIn) return { harness, status: "logged_out", method: "none" };
    const method = j.authMethod && /api/i.test(j.authMethod) ? "api_key" : "subscription";
    const account = j.email ?? j.account?.email ?? j.orgName;
    return {
      harness,
      status: "ready",
      method,
      ...(account ? { account } : {}),
      ...(j.subscriptionType ? { detail: j.subscriptionType } : {}),
    };
  } catch {
    if (code === 0) return { harness, status: "ready", method: "subscription" };
    return { harness, status: /not logged in|logged out/i.test(stdout) ? "logged_out" : "unknown", detail: stdout.trim().slice(0, 200) };
  }
}
