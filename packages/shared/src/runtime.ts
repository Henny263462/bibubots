/** Small runtime constants shared by core and box-agent. */

/** Paths inside a box. */
export const BOX_HOME = "/home/bibu";
export const botDir = (botId: string) => `${BOX_HOME}/bots/${botId}`;
export const taskDir = (botId: string, taskId: string) => `${BOX_HOME}/bots/${botId}/tasks/${taskId}`;
export const SHARED_DIR = `${BOX_HOME}/shared`;
export const CLAUDE_CONFIG_DIR = `${BOX_HOME}/.harness/claude`;
export const CODEX_HOME = `${BOX_HOME}/.harness/codex`;

/** Marker a bot can answer with to stay silent in a group. */
export const SILENT = "[[silent]]";

/**
 * Marker a bot writes between chat bubbles ("Mach ich!" [[split]] "Hier ist das Ergebnis …").
 * Core ends the current bot message there and continues in a new one; the marker is never shown.
 */
export const SPLIT = "[[split]]";

/** MCP server name as seen by harnesses (tools appear as mcp__bibu__<tool> in Claude). */
export const MCP_SERVER_NAME = "bibu";

/** Built-in harness definitions; ACP entries are examples that admins can enable. */
export const DEFAULT_HARNESSES = [
  { id: "claude", kind: "claude", label: "Claude Code", nativeToolSearch: true, supportsSteer: true, enabled: true },
  { id: "codex", kind: "codex", label: "Codex", nativeToolSearch: true, supportsSteer: true, enabled: true },
  { id: "gemini", kind: "acp", label: "Gemini CLI", command: ["gemini", "--acp"], nativeToolSearch: false, enabled: false },
  { id: "opencode", kind: "acp", label: "OpenCode", command: ["opencode", "acp"], nativeToolSearch: false, enabled: false },
  { id: "grok", kind: "acp", label: "Grok Build", command: ["grok", "agent", "stdio"], nativeToolSearch: false, enabled: false },
  { id: "cursor", kind: "acp", label: "Cursor CLI", command: ["cursor-agent", "acp"], nativeToolSearch: false, enabled: false },
  { id: "qwen", kind: "acp", label: "Qwen Code", command: ["qwen", "--acp"], nativeToolSearch: false, enabled: false },
] as const;
