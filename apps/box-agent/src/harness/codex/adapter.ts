import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { BotEvent, Effort, HarnessAuthState, HarnessDef, ModelInfo } from "@bibubots/shared";
import { MCP_SERVER_NAME } from "@bibubots/shared";
import { AGENT_VERSION, boxPath, codexHome, config, harnessEnv } from "../../config.js";
import { errMsg, log } from "../../log.js";
import { AsyncQueue } from "../../util/async-queue.js";
import { execFile, which } from "../../util/proc.js";
import { joinInstructions, skillDirName } from "../skills.js";
import type { HarnessAdapter, HarnessTurn, RunContext } from "../types.js";
import { JsonRpcError, JsonRpcPeer } from "./jsonrpc.js";
import { CodexTurnMapper, commandApprovalInfo, fileChangeApprovalInfo } from "./mapping.js";
import {
  CodexDecision,
  CodexMethods as M,
  CodexNotifications as N,
  CodexServerRequests as R,
  type CodexApprovalPolicy,
  type CodexEffort,
  type CodexModel,
  type CodexThreadParams,
  type CodexThreadResponse,
  type CodexTurn,
  type CodexUserInput,
} from "./protocol.js";

function codexEnv(display?: number): Record<string, string> {
  return harnessEnv({ display, extra: { CODEX_HOME: codexHome(), BROWSER: "true" } });
}

async function codexBin(): Promise<string | null> {
  return process.env.CODEX_BIN ?? (await which("codex"));
}

/** Listener for one active turn on a thread. */
interface ThreadListener {
  onNotification(method: string, params: Record<string, unknown>): void;
  onServerRequest(method: string, params: Record<string, unknown>): Promise<unknown>;
  onExit(error: string): void;
}

/**
 * One long-lived `codex app-server` process per box, shared by all threads.
 * Notifications and server requests are routed by `threadId` to the active turn.
 */
class CodexServer {
  private child: ChildProcessWithoutNullStreams | null = null;
  private peer: JsonRpcPeer | null = null;
  private starting: Promise<JsonRpcPeer> | null = null;
  readonly listeners = new Map<string, ThreadListener>();
  /** Threads this app-server process has loaded (started or resumed). */
  readonly loaded = new Set<string>();

  async get(): Promise<JsonRpcPeer> {
    if (this.peer && !this.peer.isClosed) return this.peer;
    this.starting ??= this.spawn().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async spawn(): Promise<JsonRpcPeer> {
    const bin = await codexBin();
    if (!bin) throw new Error("codex ist nicht installiert");
    await mkdir(codexHome(), { recursive: true });
    log.info("starting codex app-server");
    const child = spawn(bin, ["app-server"], {
      env: codexEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32" && !/\.exe$/i.test(bin),
    });
    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d: string) => log.debug("codex stderr", { data: d.slice(0, 500) }));
    const peer = new JsonRpcPeer(
      child.stdout,
      child.stdin,
      (method, params) => this.routeRequest(method, (params ?? {}) as Record<string, unknown>),
      (method, params) => this.routeNotification(method, (params ?? {}) as Record<string, unknown>),
    );
    child.on("exit", (code, signal) => {
      log.warn("codex app-server exited", { code, signal });
      peer.close(new Error("codex app-server beendet"));
      if (this.peer === peer) this.peer = null;
      for (const l of this.listeners.values()) l.onExit(`codex app-server beendet (${code ?? signal})`);
      this.listeners.clear();
      this.loaded.clear();
    });
    child.on("error", (e) => {
      log.error("codex app-server error", { error: errMsg(e) });
      peer.close(e);
    });
    await peer.request(M.initialize, { clientInfo: { name: "bibubots", title: "BibuBots", version: AGENT_VERSION } }, 30_000);
    peer.notify(M.initialized, {});
    this.peer = peer;
    return peer;
  }

  private routeNotification(method: string, params: Record<string, unknown>): void {
    const threadId = typeof params.threadId === "string" ? params.threadId : undefined;
    if (threadId) {
      this.listeners.get(threadId)?.onNotification(method, params);
      return;
    }
    if (method === N.rateLimitsUpdated) for (const l of this.listeners.values()) l.onNotification(method, params);
  }

  private async routeRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    const threadId = typeof params.threadId === "string" ? params.threadId : undefined;
    const l = threadId ? this.listeners.get(threadId) : undefined;
    if (l) return l.onServerRequest(method, params);
    if (method === R.commandApproval || method === R.fileChangeApproval) return { decision: CodexDecision.decline };
    throw new JsonRpcError(-32601, `unsupported request ${method}`);
  }

  /**
   * Unload a thread this process still holds, so the next resume applies the new config (MCP token,
   * tool list, system prompt). Best effort: if it stays loaded, the resume keeps the old settings.
   */
  async unload(peer: JsonRpcPeer, threadId: string): Promise<void> {
    if (!this.loaded.has(threadId)) return;
    this.loaded.delete(threadId);
    try {
      await peer.request(M.threadUnsubscribe, { threadId }, 10_000);
      for (let i = 0; i < 15; i++) {
        const res = await peer.request<unknown>(M.threadLoadedList, {}, 5_000);
        if (!JSON.stringify(res ?? null).includes(threadId)) return;
        await new Promise((r) => setTimeout(r, 150));
      }
      log.warn("codex thread still loaded after unsubscribe", { threadId });
    } catch (e) {
      log.debug("codex unsubscribe failed", { threadId, error: errMsg(e) });
    }
  }

  async stop(): Promise<void> {
    this.child?.kill();
  }
}

const server = new CodexServer();

function approvalPolicy(permission: RunContext["params"]["permission"]): CodexApprovalPolicy {
  // "untrusted": Codex auto-runs known read-only commands and asks for everything else.
  return permission === "full" ? "never" : "untrusted";
}

function codexEffort(e: Effort | undefined): CodexEffort | undefined {
  return e;
}

export class CodexAdapter implements HarnessAdapter {
  readonly kind = "codex" as const;

  startTurn(ctx: RunContext): HarnessTurn {
    const p = ctx.params;
    const events = new AsyncQueue<BotEvent>();
    const mapper = new CodexTurnMapper();
    let threadId: string | null = null;
    let turnId: string | null = null;
    let finished = false;
    let interruptRequested = false;

    const finish = (end?: Extract<BotEvent, { type: "turn.end" }>) => {
      if (finished) return;
      finished = true;
      if (end) events.push(end);
      if (threadId) server.listeners.delete(threadId);
      events.close();
    };

    const listener: ThreadListener = {
      onNotification: (method, params) => {
        if (finished) return;
        if (method === N.turnStarted && turnId === null) turnId = (params.turn as CodexTurn | undefined)?.id ?? null;
        // Ignore stale events of other turns on the same thread.
        const evTurn = typeof params.turnId === "string" ? params.turnId : (params.turn as CodexTurn | undefined)?.id;
        if (turnId && evTurn && evTurn !== turnId) return;
        const { events: evs, end } = mapper.map(method, params);
        for (const e of evs) events.push(e);
        if (end) finish(end);
      },
      onServerRequest: async (method, params) => {
        if (finished) return method === R.commandApproval || method === R.fileChangeApproval ? { decision: CodexDecision.cancel } : {};
        switch (method) {
          case R.commandApproval: {
            const info = commandApprovalInfo(params, mapper.item(String(params.itemId)));
            const d = await ctx.requestApproval({ tool: "harness:shell", input: info.input, summary: info.summary, risk: info.risk });
            return { decision: d.decision === "allow" ? CodexDecision.accept : CodexDecision.decline };
          }
          case R.fileChangeApproval: {
            const info = fileChangeApprovalInfo(params, mapper.item(String(params.itemId)));
            const d = await ctx.requestApproval({ tool: "harness:apply_patch", input: info.input, summary: info.summary, risk: info.risk });
            return { decision: d.decision === "allow" ? CodexDecision.accept : CodexDecision.decline };
          }
          case R.permissionsApproval:
            // TODO(codex-protocol): grant nothing extra; sandbox is the container.
            return { permissions: {}, scope: "turn" };
          case R.mcpElicitation:
            // Our own gateway does its own approvals; other servers' elicitations are declined.
            return params.serverName === MCP_SERVER_NAME ? { action: "accept", content: {} } : { action: "decline", content: null };
          default:
            throw new JsonRpcError(-32601, `unsupported request ${method}`);
        }
      },
      onExit: (error) => {
        if (finished) return;
        events.push({ type: "error", message: error, retryable: true });
        finish({ type: "turn.end", reason: interruptRequested ? "interrupted" : "error" });
      },
    };

    const run = async () => {
      try {
        const peer = await server.get();
        const threadParams: CodexThreadParams = {
          cwd: p.localCwd,
          approvalPolicy: approvalPolicy(p.permission),
          sandbox: config().codexSandbox,
          developerInstructions: joinInstructions(p.systemPrompt, p.contextPack),
          serviceName: "bibubots",
          config: {
            [`mcp_servers.${MCP_SERVER_NAME}`]: {
              url: p.mcp.url,
              http_headers: { Authorization: `Bearer ${p.mcp.token}` },
              // Core's gateway runs its own policy checks.
              default_tools_approval_mode: "approve",
              startup_timeout_sec: 20,
            },
            // Instructions come via developerInstructions; ignore generated AGENTS.md files.
            project_doc_max_bytes: 0,
          },
          ...(p.model && p.model !== "default" ? { model: p.model } : {}),
        };
        let resp: CodexThreadResponse;
        if (p.resumeSessionId) {
          await server.unload(peer, p.resumeSessionId);
          try {
            resp = await peer.request<CodexThreadResponse>(M.threadResume, { ...threadParams, threadId: p.resumeSessionId, excludeTurns: true }, 60_000);
          } catch (e) {
            log.warn("codex resume failed, starting new thread", { error: errMsg(e) });
            events.push({ type: "error", message: `Sitzung konnte nicht fortgesetzt werden, neue Sitzung: ${errMsg(e)}`, retryable: false });
            resp = await peer.request<CodexThreadResponse>(M.threadStart, threadParams, 60_000);
          }
        } else {
          resp = await peer.request<CodexThreadResponse>(M.threadStart, threadParams, 60_000);
        }
        threadId = resp.thread.id;
        server.loaded.add(threadId);
        events.push({ type: "session", nativeSessionId: threadId });
        server.listeners.set(threadId, listener);
        if (ctx.signal.aborted || interruptRequested) {
          finish({ type: "turn.end", reason: "interrupted" });
          return;
        }
        const input: CodexUserInput[] = [{ type: "text", text: promptText(p.prompt.text, p.prompt.files) }];
        for (const img of p.prompt.images) input.push({ type: "localImage", path: boxPath(img) });
        for (const s of p.skills) {
          // Make skills explicitly available when referenced as $name in the prompt.
          if (p.prompt.text.includes(`$${skillDirName(s.name)}`)) {
            input.push({ type: "skill", name: skillDirName(s.name), path: path.join(p.localCwd, ".agents", "skills", skillDirName(s.name), "SKILL.md") });
          }
        }
        const effort = codexEffort(p.effort);
        const turnResp = await peer.request<{ turn: CodexTurn }>(M.turnStart, {
          threadId,
          input,
          cwd: p.localCwd,
          ...(p.model && p.model !== "default" ? { model: p.model } : {}),
          ...(effort ? { effort } : {}),
          summary: "auto",
        });
        turnId ??= turnResp.turn.id;
        mapper.turnId = turnId;
        if (interruptRequested) await peer.request(M.turnInterrupt, { threadId, turnId }).catch(() => undefined);
      } catch (e) {
        events.push({ type: "error", message: errMsg(e), retryable: false });
        finish({ type: "turn.end", reason: interruptRequested ? "interrupted" : "error" });
      }
    };
    void run();

    ctx.signal.addEventListener(
      "abort",
      () => {
        if (!finished) finish({ type: "turn.end", reason: "interrupted" });
      },
      { once: true },
    );

    return {
      events,
      steer: async (text) => {
        if (finished || !threadId || !turnId) return false;
        const peer = await server.get();
        try {
          await peer.request(M.turnSteer, { threadId, input: [{ type: "text", text }], expectedTurnId: turnId }, 15_000);
          return true;
        } catch (e) {
          log.info("codex steer rejected", { error: errMsg(e) });
          return false;
        }
      },
      interrupt: async () => {
        interruptRequested = true;
        if (finished || !threadId || !turnId) return;
        const peer = await server.get();
        await peer.request(M.turnInterrupt, { threadId, turnId }, 15_000);
      },
    };
  }

  async authStatus(def: HarnessDef): Promise<HarnessAuthState> {
    const bin = await codexBin();
    if (!bin) return { harness: def.id, status: "error", detail: "codex ist nicht installiert" };
    try {
      // codex refuses to run when CODEX_HOME does not exist yet (fresh box).
      await mkdir(codexHome(), { recursive: true });
      const res = await execFile(bin, ["login", "status"], { env: codexEnv(), timeoutMs: 30_000 });
      return parseCodexLoginStatus(def.id, `${res.stdout}\n${res.stderr}`, res.code);
    } catch (e) {
      return { harness: def.id, status: "error", detail: errMsg(e) };
    }
  }

  async listModels(def: HarnessDef): Promise<ModelInfo[]> {
    try {
      const peer = await server.get();
      const res = await peer.request<{ data: CodexModel[] }>(M.modelList, { limit: 50, includeHidden: false }, 20_000);
      const models = res.data.filter((m) => !m.hidden);
      if (models.length) return models.map((m) => codexModelToInfo(def.id, m));
    } catch (e) {
      log.info("codex model list fallback", { error: errMsg(e) });
    }
    return CODEX_FALLBACK_MODELS.map((m) => ({ ...m, harness: def.id }));
  }

  async loginCommand(): Promise<{ file: string; args: string[]; env: Record<string, string> } | null> {
    const bin = await codexBin();
    if (!bin) return null;
    await mkdir(codexHome(), { recursive: true });
    return { file: bin, args: ["login", "--device-auth"], env: codexEnv() };
  }

  async logout(): Promise<boolean> {
    const bin = await codexBin();
    if (!bin) return false;
    const res = await execFile(bin, ["logout"], { env: codexEnv(), timeoutMs: 30_000 });
    return res.code === 0;
  }

  /** Restart the shared app-server when idle (e.g. after login/logout so it picks up new credentials). */
  async restartServerIfIdle(): Promise<void> {
    if (server.listeners.size === 0) await server.stop();
  }

  async shutdown(): Promise<void> {
    await server.stop();
  }
}

function promptText(text: string, files: string[]): string {
  return files.length ? `${text}\n\nAngehängte Dateien:\n${files.map((f) => `- ${f}`).join("\n")}` : text;
}

const EFFORTS = new Set<Effort>(["low", "medium", "high", "xhigh", "max"]);

function codexModelToInfo(harness: string, m: CodexModel): ModelInfo {
  return {
    harness,
    id: m.model || m.id,
    label: m.displayName || m.model,
    efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort as Effort).filter((e) => EFFORTS.has(e)),
    isDefault: m.isDefault,
  };
}

export const CODEX_FALLBACK_MODELS: Array<Omit<ModelInfo, "harness">> = [
  { id: "default", label: "Standard (empfohlen)", efforts: ["low", "medium", "high", "xhigh"], isDefault: true },
];

/** Parse `codex login status` output. Exported for tests. */
export function parseCodexLoginStatus(harness: string, output: string, code: number | null): HarnessAuthState {
  const text = output.trim();
  if (/not logged in/i.test(text)) return { harness, status: "logged_out", method: "none" };
  if (/logged in/i.test(text)) {
    const method = /api key/i.test(text) ? "api_key" : "subscription";
    return { harness, status: "ready", method, detail: text.split("\n")[0]?.slice(0, 200) };
  }
  if (code === 0) return { harness, status: "ready" };
  return { harness, status: "unknown", detail: text.slice(0, 200) };
}
