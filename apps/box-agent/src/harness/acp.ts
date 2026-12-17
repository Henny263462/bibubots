import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import type { BotEvent, Effort, HarnessAuthState, HarnessDef, ModelInfo } from "@bibubots/shared";
import { MCP_SERVER_NAME } from "@bibubots/shared";
import { AGENT_VERSION, boxPath, harnessEnv, stateDir } from "../config.js";
import { errMsg, log } from "../log.js";
import { AsyncQueue } from "../util/async-queue.js";
import { which } from "../util/proc.js";
import { AcpEventMapper } from "./acp-mapping.js";
import { ACP_LOGIN_ARGS } from "./install-recipes.js";
import { AGENTS_MD_MARKER, renderAgentsMd } from "./skills.js";
import { toolRisk } from "./titles.js";
import type { HarnessAdapter, HarnessTurn, RunContext } from "./types.js";

const IMAGE_MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

interface AcpProcess {
  child: ChildProcessWithoutNullStreams;
  conn: acp.ClientConnection;
  init: acp.InitializeResponse;
}

type UpdateHandler = (n: acp.SessionNotification) => void;
type PermissionHandler = (r: acp.RequestPermissionRequest) => Promise<acp.RequestPermissionResponse>;

/** Spawn an ACP agent over stdio and run `initialize`. We advertise no fs/terminal capabilities. */
async function spawnAgent(def: HarnessDef, cwd: string, display: number | undefined, onUpdate: UpdateHandler, onPermission: PermissionHandler): Promise<AcpProcess> {
  const [cmd, ...args] = def.command ?? [];
  if (!cmd) throw new Error(`Harness ${def.id} hat keinen Startbefehl`);
  const bin = await which(cmd);
  if (!bin) throw new Error(`${cmd} ist nicht installiert`);
  const child = spawn(bin, args, {
    cwd,
    env: harnessEnv({ display }),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    shell: process.platform === "win32" && !/\.exe$/i.test(bin),
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d: string) => log.debug("acp stderr", { harness: def.id, data: d.slice(0, 500) }));
  const stream = acp.ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
  );
  const app = acp
    .client()
    .onNotification(acp.methods.client.session.update, ({ params }) => onUpdate(params))
    .onRequest(acp.methods.client.session.requestPermission, ({ params }) => onPermission(params));
  const conn = app.connect(stream);
  const exited = new Promise<never>((_, reject) => {
    child.once("exit", (code) => reject(new Error(`${def.label} beendet (Code ${code})`)));
    child.once("error", reject);
  });
  exited.catch(() => conn.close());
  const init = await Promise.race([
    conn.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "bibubots", title: "BibuBots", version: AGENT_VERSION },
    }),
    exited,
  ]);
  return { child, conn, init };
}

function kill(p: AcpProcess | null) {
  if (!p) return;
  try {
    p.conn.close();
  } catch {
    // ignore
  }
  if (p.child.exitCode === null) p.child.kill();
}

function mcpServers(init: acp.InitializeResponse, mcp: RunContext["params"]["mcp"]): acp.McpServer[] {
  if (!init.agentCapabilities?.mcpCapabilities?.http) return [];
  return [{ type: "http", name: MCP_SERVER_NAME, url: mcp.url, headers: [{ name: "Authorization", value: `Bearer ${mcp.token}` }] }];
}

function flatOptions(opt: acp.SessionConfigOption): Array<{ value: string; name: string }> {
  if (opt.type !== "select") return [];
  const out: Array<{ value: string; name: string }> = [];
  for (const o of opt.options as Array<acp.SessionConfigSelectOption | acp.SessionConfigSelectGroup>) {
    if ("group" in o) out.push(...o.options.map((x) => ({ value: x.value, name: x.name })));
    else out.push({ value: o.value, name: o.name });
  }
  return out;
}

async function writeAgentsMd(cwd: string, content: string): Promise<void> {
  const file = path.join(cwd, "AGENTS.md");
  const existing = await readFile(file, "utf8").catch(() => null);
  // Never overwrite a user-written AGENTS.md.
  if (existing !== null && !existing.startsWith(AGENTS_MD_MARKER)) {
    log.warn("AGENTS.md exists and is not generated, leaving it", { cwd });
    return;
  }
  await writeFile(file, content, "utf8");
}

export class AcpAdapter implements HarnessAdapter {
  readonly kind = "acp" as const;

  startTurn(ctx: RunContext): HarnessTurn {
    const p = ctx.params;
    const events = new AsyncQueue<BotEvent>();
    const mapper = new AcpEventMapper(ctx.runId);
    let proc: AcpProcess | null = null;
    let sessionId: string | null = null;
    let loading = false;
    let cancelled = false;
    let finished = false;

    const finish = (evs: BotEvent[]) => {
      if (finished) return;
      finished = true;
      for (const e of evs) events.push(e);
      events.close();
      kill(proc);
    };

    const onUpdate: UpdateHandler = (n) => {
      if (finished || loading || (sessionId && n.sessionId !== sessionId)) return;
      for (const e of mapper.map(n.update)) events.push(e);
    };

    const onPermission: PermissionHandler = async (req) => {
      const pick = (kinds: acp.PermissionOptionKind[]) => req.options.find((o) => kinds.includes(o.kind));
      const allow = pick(["allow_once"]) ?? pick(["allow_always"]);
      const reject = pick(["reject_once"]) ?? pick(["reject_always"]);
      const tc = req.toolCall;
      const tool = tc.name ?? mapper.toolName(tc.toolCallId) ?? tc.kind ?? "tool";
      const risk = toolRisk(tool, tc.rawInput, tc.kind);
      if (cancelled || finished) return { outcome: { outcome: "cancelled" } };
      let ok: boolean;
      if (p.permission === "full") ok = true;
      else if (p.permission === "auto_read" && risk === "read") ok = true;
      else {
        const d = await ctx.requestApproval({ tool: `harness:${tool}`, input: tc.rawInput ?? tc, summary: tc.title || `Nutzt ${tool}`, risk });
        ok = d.decision === "allow";
      }
      if (cancelled) return { outcome: { outcome: "cancelled" } };
      const opt = ok ? allow : reject;
      if (!ok) for (const e of mapper.deny(tc.toolCallId)) events.push(e);
      return opt ? { outcome: { outcome: "selected", optionId: opt.optionId } } : { outcome: { outcome: "cancelled" } };
    };

    const run = async () => {
      try {
        proc = await spawnAgent(p.harness, p.localCwd, p.display, onUpdate, onPermission);
        const { conn, init } = proc;
        const caps = init.agentCapabilities ?? {};
        const servers = mcpServers(init, p.mcp);
        if (!servers.length) events.push({ type: "error", message: "Agent unterstützt keine HTTP-MCP-Server; BibuBots-Werkzeuge fehlen.", retryable: false });
        const instructions = renderAgentsMd(p.systemPrompt, p.contextPack);
        const systemPrompt: acp.SystemPrompt | undefined = caps.sessionCapabilities?.systemPrompt
          ? { mode: "append", content: [{ type: "text" as const, text: instructions.replace(`${AGENTS_MD_MARKER}\n\n`, "") }] }
          : undefined;
        // ACP has no system prompt in older agents: write AGENTS.md into the cwd.
        if (!systemPrompt) await writeAgentsMd(p.localCwd, instructions);

        let configOptions: acp.SessionConfigOption[] | null | undefined;
        if (p.resumeSessionId && (caps.sessionCapabilities?.resume || caps.loadSession)) {
          try {
            if (caps.sessionCapabilities?.resume) {
              const r = await conn.agent.request<acp.ResumeSessionResponse>(acp.methods.agent.session.resume, {
                sessionId: p.resumeSessionId,
                cwd: p.localCwd,
                mcpServers: servers,
                ...(systemPrompt ? { systemPrompt } : {}),
              });
              configOptions = r.configOptions;
            } else {
              loading = true;
              const r = await conn.agent.request<acp.LoadSessionResponse | null>(acp.methods.agent.session.load, {
                sessionId: p.resumeSessionId,
                cwd: p.localCwd,
                mcpServers: servers,
                ...(systemPrompt ? { systemPrompt } : {}),
              });
              loading = false;
              configOptions = r?.configOptions;
            }
            sessionId = p.resumeSessionId;
          } catch (e) {
            loading = false;
            log.warn("acp resume failed, new session", { error: errMsg(e) });
          }
        }
        if (!sessionId) {
          const r = await conn.agent.request<acp.NewSessionResponse>(acp.methods.agent.session.new, {
            cwd: p.localCwd,
            mcpServers: servers,
            ...(systemPrompt ? { systemPrompt } : {}),
          });
          sessionId = r.sessionId;
          configOptions = r.configOptions;
        }
        events.push({ type: "session", nativeSessionId: sessionId });
        await applyConfig(conn, sessionId, configOptions ?? [], p.model, p.effort);

        const prompt: acp.ContentBlock[] = [];
        let text = p.prompt.text;
        if (p.prompt.files.length) text += `\n\nAngehängte Dateien:\n${p.prompt.files.map((f) => `- ${f}`).join("\n")}`;
        for (const img of p.prompt.images) {
          const mime = IMAGE_MIME[path.extname(img).toLowerCase()];
          if (caps.promptCapabilities?.image && mime) {
            try {
              prompt.push({ type: "image", mimeType: mime, data: (await readFile(boxPath(img))).toString("base64") });
              continue;
            } catch {
              // fall through to path mention
            }
          }
          text += `\n(Bild: ${img})`;
        }
        prompt.unshift({ type: "text", text });
        if (cancelled) {
          finish(mapper.end("cancelled"));
          return;
        }
        const res = await conn.agent.request<acp.PromptResponse>(acp.methods.agent.session.prompt, { sessionId, prompt });
        finish(mapper.end(cancelled ? "cancelled" : res.stopReason));
      } catch (e) {
        if (!cancelled) events.push({ type: "error", message: errMsg(e), retryable: false });
        finish(mapper.end(cancelled ? "cancelled" : "error"));
      }
    };
    void run();

    ctx.signal.addEventListener("abort", () => finish(mapper.end("cancelled")), { once: true });

    return {
      events,
      steer: async () => false,
      interrupt: async () => {
        cancelled = true;
        if (finished) return;
        if (proc && sessionId) await proc.conn.agent.notify(acp.methods.agent.session.cancel, { sessionId }).catch(() => undefined);
      },
    };
  }

  async authStatus(def: HarnessDef): Promise<HarnessAuthState> {
    const cmd = def.command?.[0];
    if (!cmd || !(await which(cmd))) return { harness: def.id, status: "error", detail: `${cmd ?? def.id} ist nicht installiert` };
    let proc: AcpProcess | null = null;
    try {
      const cwd = path.join(stateDir(), "acp-probe");
      await mkdir(cwd, { recursive: true });
      proc = await withTimeout(spawnAgent(def, cwd, undefined, () => undefined, async () => ({ outcome: { outcome: "cancelled" } })), 20_000);
      if (!proc.init.agentCapabilities?.auth?.status) return { harness: def.id, status: "unknown", detail: "Agent meldet keinen Anmeldestatus" };
      const res = await withTimeout(proc.conn.agent.request(acp.methods.agent.auth.status, {}), 15_000);
      if (res.state === "authenticated" || res.state === "not_required") return { harness: def.id, status: "ready", method: "subscription" };
      if (res.state === "unauthenticated") return { harness: def.id, status: "logged_out", method: "none", detail: "Bitte im Terminal der Box anmelden" };
      return { harness: def.id, status: "unknown" };
    } catch (e) {
      return { harness: def.id, status: "unknown", detail: errMsg(e) };
    } finally {
      kill(proc);
    }
  }

  async listModels(def: HarnessDef): Promise<ModelInfo[]> {
    let proc: AcpProcess | null = null;
    try {
      const cwd = path.join(stateDir(), "acp-probe");
      await mkdir(cwd, { recursive: true });
      proc = await withTimeout(spawnAgent(def, cwd, undefined, () => undefined, async () => ({ outcome: { outcome: "cancelled" } })), 20_000);
      const r = await withTimeout(proc.conn.agent.request(acp.methods.agent.session.new, { cwd, mcpServers: [] }), 20_000);
      const modelOpt = (r.configOptions ?? []).find((o) => o.category === "model");
      const effortOpt = (r.configOptions ?? []).find((o) => o.category === "thought_level");
      const efforts = effortOpt ? flatOptions(effortOpt).map((o) => o.value).filter((v): v is Effort => ["low", "medium", "high", "xhigh", "max"].includes(v)) : [];
      if (modelOpt) {
        const current = modelOpt.type === "select" ? modelOpt.currentValue : undefined;
        return flatOptions(modelOpt).map((o) => ({ harness: def.id, id: o.value, label: o.name, efforts, isDefault: o.value === current }));
      }
    } catch (e) {
      log.info("acp model list fallback", { harness: def.id, error: errMsg(e) });
    } finally {
      kill(proc);
    }
    return [{ harness: def.id, id: "default", label: "Standard", efforts: [], isDefault: true }];
  }

  async loginCommand(def: HarnessDef): Promise<{ file: string; args: string[]; env: Record<string, string> } | null> {
    // Only agents with a terminal login that prints a URL / device code; others log in via the box terminal.
    const login = ACP_LOGIN_ARGS[def.id];
    const bin = login ? await which(login.bin) : null;
    if (!login || !bin) return null;
    return { file: bin, args: login.args, env: harnessEnv({ extra: login.env }) };
  }

  async logout(): Promise<boolean> {
    return false;
  }
}

async function applyConfig(conn: acp.ClientConnection, sessionId: string, options: acp.SessionConfigOption[], model: string, effort?: Effort): Promise<void> {
  const set = async (category: string, value: string | undefined) => {
    if (!value || value === "default") return;
    const opt = options.find((o) => o.category === category);
    if (!opt || !flatOptions(opt).some((o) => o.value === value)) return;
    try {
      await conn.agent.request(acp.methods.agent.session.setConfigOption, { sessionId, configId: opt.id, value });
    } catch (e) {
      log.warn("acp set config failed", { category, error: errMsg(e) });
    }
  };
  await set("model", model);
  await set("thought_level", effort);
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
