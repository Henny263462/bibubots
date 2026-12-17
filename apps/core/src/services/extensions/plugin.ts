import type { CustomMcpInput } from "@bibubots/shared";
import { HttpError } from "../../util.js";
import { fetchSkill, originOf, rawFile, repoTree, skillDirs, type FetchedSkill, type RepoRef } from "./github.js";

/**
 * Plugins from GitHub in the common formats – all are "skills + MCP servers" at the core:
 * - Agent Plugins 1.0: plugin.json in the plugin root
 * - Claude Code: .claude-plugin/plugin.json (+ .mcp.json), marketplaces in .claude-plugin/marketplace.json
 * - Codex: .codex-plugin/plugin.json (+ .mcp.json), marketplaces in .agents/plugins/marketplace.json
 * Hooks, agents and commands are ignored (they only work in one harness).
 */

export interface FetchedPlugin {
  name: string;
  description: string;
  version: string | null;
  origin: string;
  skills: FetchedSkill[];
  servers: CustomMcpInput[];
  /** Servers that could not be taken over (German, for the result toast). */
  skipped: string[];
}

export type Detected =
  | { kind: "skill"; skills: FetchedSkill[] }
  | { kind: "plugin"; plugin: FetchedPlugin }
  | { kind: "marketplace"; entries: { name: string; path: string }[] };

const MANIFESTS = ["plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json"];
const MARKETPLACES = [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"];

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);
const join = (base: string, rel: string) =>
  [base, rel.replace(/^\.\//, "").replace(/\/$/, "")].filter(Boolean).join("/").replace(/\/+/g, "/");

async function readJson(r: RepoRef, path: string): Promise<Json> {
  try {
    return JSON.parse(await rawFile(r, path)) as Json;
  } catch {
    throw new HttpError(422, `${path} ist kein gültiges JSON.`);
  }
}

/** Map one .mcp.json entry to our custom server input. */
function toServer(name: string, raw: Json, skipped: string[]): CustomMcpInput | null {
  const text = JSON.stringify(raw);
  if (text.includes("${CLAUDE_PLUGIN_ROOT}") || text.includes("${PLUGIN_ROOT}")) {
    skipped.push(`${name}: braucht Dateien aus dem Plugin`);
    return null;
  }
  const url = str(raw.url);
  if (url) {
    const headers = (raw.headers ?? {}) as Record<string, string>;
    const secretHeader = Object.entries(headers).find(([, v]) => String(v).includes("${"));
    return {
      name,
      transport: "http",
      url,
      args: [],
      env: {},
      auth: secretHeader ? "apiKey" : "none",
      ...(secretHeader ? { apiKeyName: secretHeader[0] } : {}),
    };
  }
  const command = str(raw.command);
  if (!command) {
    skipped.push(`${name}: unbekanntes Format`);
    return null;
  }
  const env = (raw.env ?? {}) as Record<string, string>;
  const plain = Object.fromEntries(Object.entries(env).filter(([, v]) => !String(v).includes("${")));
  const secretVar = Object.keys(env).find((k) => String(env[k]).includes("${"));
  return {
    name,
    transport: "stdio",
    command,
    args: Array.isArray(raw.args) ? raw.args.map(String) : [],
    env: plain,
    auth: secretVar ? "apiKey" : "none",
    ...(secretVar ? { apiKeyName: secretVar } : {}),
  };
}

async function loadPlugin(r: RepoRef, root: string, manifestPath: string): Promise<FetchedPlugin> {
  const m = await readJson(r, manifestPath);
  const skipped: string[] = [];
  const name = str(m.name) ?? (root.split("/").pop() || r.name);
  // Skills: manifest "skills" (string | string[]) or the default skills/ folder.
  const skillRoots = Array.isArray(m.skills) ? m.skills.map(String) : str(m.skills) ? [str(m.skills)!] : ["skills"];
  const skills: FetchedSkill[] = [];
  for (const sr of skillRoots) {
    for (const dir of await skillDirs(r, join(root, sr))) skills.push(await fetchSkill(r, dir));
  }
  // MCP servers: inline object, a path to a JSON file, or .mcp.json in the root.
  let servers: Json = {};
  const ms = m.mcpServers;
  if (ms && typeof ms === "object") servers = ms as Json;
  else {
    const tree = await repoTree(r);
    const file = str(ms) ? join(root, str(ms)!) : join(root, ".mcp.json");
    if (tree.some((f) => f.path === file)) {
      const j = await readJson(r, file);
      servers = (j.mcpServers ?? j) as Json;
    }
  }
  const list = Object.entries(servers)
    .map(([n, v]) => toServer(n, (v ?? {}) as Json, skipped))
    .filter((s): s is CustomMcpInput => s !== null);
  return {
    name,
    description: str(m.description) ?? "",
    version: str(m.version),
    origin: originOf({ ...r, path: root }),
    skills,
    servers: list,
    skipped,
  };
}

/** Figure out what lives at owner/repo/path: a plugin, a marketplace, one skill or a folder of skills. */
export async function detect(r: RepoRef): Promise<Detected> {
  const tree = await repoTree(r);
  const has = (p: string) => tree.some((f) => f.path === p);
  for (const m of MANIFESTS) {
    const p = join(r.path, m);
    if (has(p)) return { kind: "plugin", plugin: await loadPlugin(r, r.path, p) };
  }
  for (const m of MARKETPLACES) {
    const p = join(r.path, m);
    if (!has(p)) continue;
    const j = await readJson(r, p);
    const entries = (Array.isArray(j.plugins) ? j.plugins : [])
      .map((e) => e as Json)
      .map((e) => ({ name: str(e.name) ?? "?", path: typeof e.source === "string" ? join(r.path, e.source) : "" }))
      .filter((e) => e.path);
    return { kind: "marketplace", entries };
  }
  if (has(join(r.path, "SKILL.md"))) return { kind: "skill", skills: [await fetchSkill(r, r.path)] };
  const dirs = await skillDirs(r, r.path);
  if (dirs.length) {
    const skills = [];
    for (const d of dirs.slice(0, 30)) skills.push(await fetchSkill(r, d));
    return { kind: "skill", skills };
  }
  throw new HttpError(404, "Dort wurde weder ein Plugin noch ein Skill (SKILL.md) gefunden.");
}
