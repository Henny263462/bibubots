import { closeSync, readFileSync } from "node:fs";
import path from "node:path";
import { BOX_HOME as DEFAULT_BOX_HOME } from "@bibubots/shared";

/** Version reported to core in `hello`. */
export const AGENT_VERSION = "0.1.0";

export const IS_LINUX = process.platform === "linux";
export const IS_WINDOWS = process.platform === "win32";

export interface AgentConfig {
  coreWsUrl: string;
  boxId: string;
  boxToken: string;
  /** Box home on this machine (default /home/bibu). */
  boxHome: string;
  /** Path to the chromium binary for screens. */
  chromiumBin: string;
  /** Optional explicit claude executable for the Agent SDK. */
  claudeExecutable?: string;
  /** Codex sandbox mode for threads. The container is the boundary, so default is full access. */
  codexSandbox: "read-only" | "workspace-write" | "danger-full-access";
  /** Harness auth methods: only pass API keys through when explicitly configured. */
  claudeAuthMethod: "subscription" | "api_key";
  codexAuthMethod: "subscription" | "api_key";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const sandbox = env.CODEX_SANDBOX;
  return {
    coreWsUrl: env.CORE_WS_URL ?? "ws://localhost:4000/box/ws",
    boxId: env.BOX_ID ?? "box_dev",
    boxToken: env.BOX_TOKEN || tokenFromFd(env) || "",
    boxHome: path.resolve(env.BOX_HOME ?? DEFAULT_BOX_HOME),
    chromiumBin: env.CHROMIUM_BIN ?? "chromium",
    claudeExecutable: env.CLAUDE_CODE_EXECUTABLE || undefined,
    codexSandbox:
      sandbox === "read-only" || sandbox === "workspace-write" || sandbox === "danger-full-access" ? sandbox : "danger-full-access",
    claudeAuthMethod: env.CLAUDE_AUTH_METHOD === "api_key" ? "api_key" : "subscription",
    codexAuthMethod: env.CODEX_AUTH_METHOD === "api_key" ? "api_key" : "subscription",
  };
}

let fdToken: string | undefined;

/**
 * BOX_TOKEN handed over on a pipe by the box entrypoint (box/entrypoint.sh), so it never appears
 * in /proc/<pid>/environ where harness processes (same uid) could read it. Read once, then closed.
 */
function tokenFromFd(env: NodeJS.ProcessEnv): string | undefined {
  if (fdToken !== undefined) return fdToken;
  const raw = env.BOX_TOKEN_FD;
  const fd = Number(raw);
  if (!raw || !Number.isInteger(fd) || fd < 3) return undefined;
  try {
    fdToken = readFileSync(fd, "utf8").trim();
    closeSync(fd);
  } catch {
    fdToken = "";
  }
  return fdToken;
}

let current: AgentConfig = loadConfig();

export function config(): AgentConfig {
  return current;
}

/** For tests. */
export function setConfig(c: Partial<AgentConfig>): void {
  current = { ...current, ...c };
}

/**
 * Map a box path from core (always POSIX, rooted at /home/bibu) to this machine.
 * Inside the container this is the identity. In local development BOX_HOME may differ
 * (e.g. on Windows), then `/home/bibu/...` is re-rooted under BOX_HOME.
 */
export function boxPath(p: string, boxHome = current.boxHome): string {
  const norm = p.replace(/\\/g, "/");
  if (norm === DEFAULT_BOX_HOME || norm.startsWith(`${DEFAULT_BOX_HOME}/`)) {
    return path.join(boxHome, norm.slice(DEFAULT_BOX_HOME.length));
  }
  if (path.isAbsolute(p)) return path.normalize(p);
  return path.join(boxHome, p);
}

export const claudeConfigDir = () => path.join(current.boxHome, ".harness", "claude");
export const codexHome = () => path.join(current.boxHome, ".harness", "codex");
export const stateDir = () => path.join(current.boxHome, ".bibu");
export const botDirLocal = (botId: string) => path.join(current.boxHome, "bots", botId);

/** Env keys that must never reach a harness or child process. */
const SECRET_KEYS = ["BOX_TOKEN", "BOX_TOKEN_FD", "CORE_WS_URL"];

/**
 * Base environment for harness child processes: no box secrets, API keys only when the
 * corresponding auth method is configured, DISPLAY only when a display is given.
 */
export function harnessEnv(opts: { display?: number; extra?: Record<string, string | undefined> } = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) out[k] = v;
  for (const k of SECRET_KEYS) delete out[k];
  if (current.claudeAuthMethod !== "api_key") {
    delete out.ANTHROPIC_API_KEY;
    delete out.ANTHROPIC_AUTH_TOKEN;
  }
  if (current.codexAuthMethod !== "api_key") {
    delete out.OPENAI_API_KEY;
    delete out.CODEX_API_KEY;
  }
  if (opts.display !== undefined) out.DISPLAY = `:${opts.display}`;
  else delete out.DISPLAY;
  out.HOME = out.HOME ?? current.boxHome;
  for (const [k, v] of Object.entries(opts.extra ?? {})) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
