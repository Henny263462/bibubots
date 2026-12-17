import { CatalogEntry } from "@bibubots/shared";
import { logger } from "../../util.js";

/**
 * Official MCP Registry (registry.modelcontextprotocol.io, public, no key).
 * Usable here: remote servers (streamable HTTP, at most one secret header) and npm packages
 * that run over stdio in the connector container (at most one secret env var).
 */

const log = logger("registry");
const BASE = "https://registry.modelcontextprotocol.io/v0/servers";

interface KeyValue {
  name: string;
  isRequired?: boolean;
  isSecret?: boolean;
  value?: string;
}
interface RegistryServer {
  name: string;
  title?: string;
  description?: string;
  version?: string;
  websiteUrl?: string;
  repository?: { url?: string };
  icons?: { src: string }[];
  remotes?: { type: string; url: string; headers?: KeyValue[] }[];
  packages?: { registryType: string; identifier: string; version?: string; transport?: { type: string }; environmentVariables?: KeyValue[] }[];
}
interface RegistryResponse {
  servers: { server: RegistryServer; _meta?: Record<string, { isLatest?: boolean; status?: string }> }[];
}

const cache = new Map<string, { at: number; value: CatalogEntry[] }>();

/** Tool prefix from a registry name like "io.github.owner/notion-mcp" → "notion". */
export function prefixFrom(name: string): string {
  const last = name.split("/").pop() ?? name;
  const core = last
    .toLowerCase()
    .replace(/(^|[-_.])(mcp|server)(?=$|[-_.])/g, "")
    .replace(/[^a-z0-9]/g, "");
  const p = (/^[a-z]/.test(core) ? core : `x${core}`).slice(0, 16);
  return p.length >= 2 ? p : "ext";
}

export function toEntry(s: RegistryServer): CatalogEntry | null {
  const base = {
    id: `registry:${s.name}`,
    kind: "mcp" as const,
    source: "registry" as const,
    name: s.title || s.name.split("/").pop() || s.name,
    description: s.description ?? "",
    publisher: s.name.split("/")[0] ?? "",
    icon: s.icons?.[0]?.src ?? null,
    homepage: s.websiteUrl ?? s.repository?.url ?? null,
    verified: false,
    tags: [],
  };
  const prefix = prefixFrom(s.name);
  const remote = s.remotes?.find((r) => r.type === "streamable-http");
  if (remote) {
    const required = (remote.headers ?? []).filter((h) => h.isRequired);
    // Proxies that need their own platform key (e.g. Smithery) are not useful here.
    if (required.some((h) => /smithery/i.test(`${h.value ?? ""}${h.name}`)) || /smithery\.ai/.test(remote.url)) return null;
    if (required.length > 1 || remote.url.includes("{")) return null;
    const secret = required[0];
    return CatalogEntry.parse({
      ...base,
      mcp: {
        transport: "http",
        url: remote.url,
        // Without a required header, try MCP OAuth discovery; servers without auth simply work.
        auth: secret ? "apiKey" : "oauth",
        oauthProvider: "mcp",
        ...(secret ? { apiKeyName: secret.name } : {}),
        prefix,
      },
    });
  }
  const npm = s.packages?.find((p) => p.registryType === "npm" && (p.transport?.type ?? "stdio") === "stdio");
  if (npm) {
    const secrets = (npm.environmentVariables ?? []).filter((e) => e.isRequired);
    if (secrets.length > 1) return null;
    const pkg = npm.version ? `${npm.identifier}@${npm.version}` : npm.identifier;
    return CatalogEntry.parse({
      ...base,
      mcp: {
        transport: "stdio",
        command: "npx",
        args: ["-y", pkg],
        auth: secrets[0] ? "apiKey" : "none",
        ...(secrets[0] ? { apiKeyName: secrets[0].name } : {}),
        prefix,
      },
    });
  }
  return null;
}

export async function searchRegistry(query: string, limit = 30): Promise<CatalogEntry[]> {
  const key = query.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.value;
  try {
    const url = `${BASE}?${new URLSearchParams({ search: key, limit: String(Math.min(100, limit * 2)), version: "latest" })}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as RegistryResponse;
    const seen = new Set<string>();
    const out: CatalogEntry[] = [];
    for (const item of json.servers ?? []) {
      if (seen.has(item.server.name)) continue;
      seen.add(item.server.name);
      const e = toEntry(item.server);
      if (e) out.push(e);
      if (out.length >= limit) break;
    }
    cache.set(key, { at: Date.now(), value: out });
    return out;
  } catch (e) {
    log.warn(`registry search failed: ${String(e)}`);
    return [];
  }
}

/** One registry server by name (for installs). */
export async function registryEntry(name: string): Promise<CatalogEntry | null> {
  const list = await searchRegistry(name, 50);
  return list.find((e) => e.id === `registry:${name}`) ?? null;
}
