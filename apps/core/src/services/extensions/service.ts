import {
  McpServerConfig,
  type CustomMcpInput,
  type Extension,
  type ExtensionStatus,
  type InstallInput,
  type InstallResult,
  type Plugin,
  type ToolPolicy,
} from "@bibubots/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Core } from "../../core.js";
import { extensionAccounts, extensions, plugins, skills } from "../../db/schema.js";
import { newId } from "../../ids.js";
import { HttpError, logger, notFound } from "../../util.js";
import { toSkill } from "../serialize.js";
import { Accounts } from "./accounts.js";
import { BotTools } from "./bot-tools.js";
import { searchCatalog } from "./catalog.js";
import type { ConnectorPort } from "./connector-port.js";
import { SecretBox } from "./crypto.js";
import { curatedById } from "./curated.js";
import { parseRepo } from "./github.js";
import { defaultPolicy, riskOf, type CachedTool } from "./mcp-client.js";
import { detect } from "./plugin.js";
import { prefixFrom, registryEntry } from "./registry.js";
import { Suggestions } from "./suggestions.js";

const log = logger("extensions");

export type ExtRow = typeof extensions.$inferSelect;
export type AccRow = typeof extensionAccounts.$inferSelect;

interface NewServer {
  name: string;
  description: string;
  icon: string | null;
  catalogId: string | null;
  source: "curated" | "registry" | "github" | "custom";
  config: McpServerConfig;
  pluginId?: string | null;
}

/** Installed MCP servers, plugins and suggestions of each person. */
export class ExtensionService {
  readonly secrets: SecretBox;
  readonly accounts: Accounts;
  readonly tools: BotTools;
  readonly suggestions: Suggestions;
  connector: ConnectorPort | null = null;

  constructor(readonly core: Core) {
    this.secrets = new SecretBox(core.config.authSecret);
    this.accounts = new Accounts(this);
    this.tools = new BotTools(this);
    this.suggestions = new Suggestions(this);
  }

  // ------------------------------------------------------------------ read

  async rows(userId: string): Promise<ExtRow[]> {
    return this.core.db.select().from(extensions).where(eq(extensions.userId, userId)).orderBy(asc(extensions.createdAt));
  }

  async row(userId: string, id: string): Promise<ExtRow> {
    const [r] = await this.core.db.select().from(extensions).where(and(eq(extensions.id, id), eq(extensions.userId, userId)));
    if (!r) throw notFound("Erweiterung");
    return r;
  }

  async accountRows(extensionIds: string[]): Promise<AccRow[]> {
    if (!extensionIds.length) return [];
    return this.core.db.select().from(extensionAccounts).where(inArray(extensionAccounts.extensionId, extensionIds)).orderBy(asc(extensionAccounts.createdAt));
  }

  configOf(r: ExtRow): McpServerConfig {
    return McpServerConfig.parse(r.config);
  }

  statusOf(r: ExtRow, accs: AccRow[]): ExtensionStatus {
    if (!r.enabled) return "disabled";
    const cfg = this.configOf(r);
    if (cfg.auth !== "none" && !accs.some((a) => a.status === "ok")) return "needs_auth";
    if (r.error) return "error";
    return "ok";
  }

  toExtension(r: ExtRow, accs: AccRow[]): Extension {
    const cfg = this.configOf(r);
    const tools = (r.tools ?? []) as CachedTool[];
    return {
      id: r.id,
      catalogId: r.catalogId,
      pluginId: r.pluginId,
      source: r.source as Extension["source"],
      name: r.name,
      description: r.description,
      icon: r.icon,
      config: cfg,
      status: this.statusOf(r, accs),
      error: r.error,
      enabled: r.enabled,
      botIds: r.botIds ?? null,
      accounts: accs.map((a) => ({
        id: a.id,
        label: a.label,
        status: a.status as "ok" | "expired" | "error",
        error: a.error,
        isDefault: a.isDefault,
        createdAt: a.createdAt.toISOString(),
      })),
      tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, risk: riskOf(t), policy: defaultPolicy(t, cfg) })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async serialize(userId: string, id: string): Promise<Extension> {
    const r = await this.row(userId, id);
    return this.toExtension(r, await this.accountRows([r.id]));
  }

  async list(userId: string): Promise<{ extensions: Extension[]; plugins: Plugin[] }> {
    const rows = await this.rows(userId);
    const accs = await this.accountRows(rows.map((r) => r.id));
    const pl = await this.core.db.select().from(plugins).where(eq(plugins.userId, userId));
    const sk = await this.core.db.select({ id: skills.id, pluginId: skills.pluginId }).from(skills).where(eq(skills.userId, userId));
    return {
      extensions: rows.map((r) => this.toExtension(r, accs.filter((a) => a.extensionId === r.id))),
      plugins: pl.map((p) => ({
        id: p.id,
        catalogId: p.catalogId,
        name: p.name,
        description: p.description,
        version: p.version,
        origin: p.origin,
        extensionIds: rows.filter((r) => r.pluginId === p.id).map((r) => r.id),
        skillIds: sk.filter((s) => s.pluginId === p.id).map((s) => s.id),
        createdAt: p.createdAt.toISOString(),
      })),
    };
  }

  async catalog(userId: string, q: Parameters<typeof searchCatalog>[0]) {
    const [entries, rows, sk] = await Promise.all([
      searchCatalog(q),
      this.rows(userId),
      this.core.db.select({ source: skills.source }).from(skills).where(eq(skills.userId, userId)),
    ]);
    const installed = new Set([...rows.map((r) => r.catalogId), ...sk.map((s) => s.source)].filter(Boolean));
    return entries.map((e) => ({ ...e, installed: installed.has(e.id) || (e.kind === "skill" && [...installed].some((s) => s?.startsWith(e.id.replace(/^github:/, "github:")))) }));
  }

  // ------------------------------------------------------------------ install

  async install(userId: string, input: InstallInput): Promise<InstallResult> {
    const res = await this.installInner(userId, input);
    if ("catalogId" in input) await this.suggestions.accepted(userId, input.catalogId);
    return res;
  }

  private async installInner(userId: string, input: InstallInput): Promise<InstallResult> {
    if ("custom" in input) return { extensions: [await this.serialize(userId, (await this.addServer(userId, this.fromCustom(input.custom))).id)], skills: [], plugin: null };
    if ("github" in input) return this.importGithub(userId, input.github, null);
    const id = input.catalogId;
    if (id.startsWith("github:")) return this.importGithub(userId, id.slice("github:".length), id);
    const entry = id.startsWith("curated:") ? curatedById(id) : id.startsWith("registry:") ? await registryEntry(id.slice("registry:".length)) : null;
    if (!entry?.mcp) throw new HttpError(404, "Diese Erweiterung wurde nicht gefunden.");
    const existing = (await this.rows(userId)).find((r) => r.catalogId === entry.id);
    if (existing) return { extensions: [await this.serialize(userId, existing.id)], skills: [], plugin: null };
    const row = await this.addServer(userId, {
      name: entry.name,
      description: entry.description,
      icon: entry.icon,
      catalogId: entry.id,
      source: entry.source,
      config: entry.mcp,
    });
    return { extensions: [await this.serialize(userId, row.id)], skills: [], plugin: null };
  }

  fromCustom(c: CustomMcpInput, pluginId: string | null = null): NewServer {
    if (c.transport === "http" && !c.url) throw new HttpError(400, "Für HTTP bitte eine Adresse angeben.");
    if (c.transport === "stdio" && !c.command) throw new HttpError(400, "Für stdio bitte einen Befehl angeben.");
    return {
      name: c.name,
      description: "",
      icon: null,
      catalogId: null,
      source: pluginId ? "github" : "custom",
      pluginId,
      config: McpServerConfig.parse({
        transport: c.transport,
        url: c.url,
        command: c.command,
        args: c.args,
        env: c.env,
        auth: c.auth,
        oauthProvider: c.auth === "oauth" ? "mcp" : undefined,
        apiKeyName: c.apiKeyName,
        prefix: prefixFrom(c.name),
      }),
    };
  }

  /** Insert a server; unique tool prefix per person; servers without auth get a default account right away. */
  async addServer(userId: string, s: NewServer): Promise<ExtRow> {
    const taken = new Set((await this.rows(userId)).map((r) => this.configOf(r).prefix));
    let prefix = s.config.prefix;
    for (let i = 2; taken.has(prefix); i++) prefix = `${s.config.prefix.slice(0, 14)}${i}`;
    const [row] = await this.core.db
      .insert(extensions)
      .values({
        id: newId("ext"),
        userId,
        catalogId: s.catalogId,
        pluginId: s.pluginId ?? null,
        source: s.source,
        name: s.name,
        description: s.description,
        icon: s.icon,
        config: { ...s.config, prefix },
      })
      .returning();
    if (s.config.auth === "none") {
      await this.accounts.insert(row!, { label: "Standard", secret: {} });
      await this.refresh(userId, row!.id).catch((e) => log.debug(`first refresh failed: ${String(e)}`));
    }
    return row!;
  }

  async importGithub(userId: string, input: string, catalogId: string | null): Promise<InstallResult> {
    const repo = parseRepo(input);
    const found = await detect(repo);
    if (found.kind === "marketplace") {
      const names = found.entries.map((e) => `${e.name} (${repo.owner}/${repo.name}/${e.path})`).join(", ");
      throw new HttpError(422, `Das ist ein Plugin-Marktplatz. Bitte ein Plugin daraus angeben: ${names || "keine Einträge"}`);
    }
    if (found.kind === "skill") {
      const out = [];
      for (const s of found.skills) out.push(toSkill(await this.core.skills.importSkill(userId, { ...s, pluginId: null })));
      return { extensions: [], skills: out, plugin: null };
    }
    const p = found.plugin;
    const [pl] = await this.core.db
      .insert(plugins)
      .values({ id: newId("plg"), userId, catalogId, name: p.name, description: p.description, version: p.version, origin: p.origin })
      .returning();
    const sk = [];
    for (const s of p.skills) sk.push(toSkill(await this.core.skills.importSkill(userId, { ...s, pluginId: pl!.id })));
    const ex = [];
    for (const c of p.servers) ex.push(await this.serialize(userId, (await this.addServer(userId, this.fromCustom(c, pl!.id))).id));
    const plugin = (await this.list(userId)).plugins.find((x) => x.id === pl!.id) ?? null;
    if (p.skipped.length) log.info(`plugin ${p.name}: skipped ${p.skipped.join("; ")}`);
    return { extensions: ex, skills: sk, plugin };
  }

  // ------------------------------------------------------------------ update / remove

  async patch(userId: string, id: string, body: { name?: string; enabled?: boolean; botIds?: string[] | null; toolPolicies?: Record<string, ToolPolicy> }) {
    const r = await this.row(userId, id);
    const cfg = this.configOf(r);
    const set: Partial<ExtRow> = { updatedAt: new Date() };
    if (body.name !== undefined) set.name = body.name;
    if (body.enabled !== undefined) set.enabled = body.enabled;
    if (body.botIds !== undefined) set.botIds = body.botIds;
    if (body.toolPolicies) set.config = { ...cfg, toolPolicies: { ...cfg.toolPolicies, ...body.toolPolicies } };
    await this.core.db.update(extensions).set(set).where(eq(extensions.id, id));
    return this.serialize(userId, id);
  }

  async remove(userId: string, id: string) {
    const r = await this.row(userId, id);
    for (const a of await this.accountRows([r.id])) await this.accounts.dropServer(r, a).catch(() => {});
    await this.core.db.delete(extensionAccounts).where(eq(extensionAccounts.extensionId, r.id));
    await this.core.db.delete(extensions).where(eq(extensions.id, r.id));
  }

  async removePlugin(userId: string, pluginId: string) {
    const [p] = await this.core.db.select().from(plugins).where(and(eq(plugins.id, pluginId), eq(plugins.userId, userId)));
    if (!p) throw notFound("Plugin");
    for (const r of (await this.rows(userId)).filter((x) => x.pluginId === pluginId)) await this.remove(userId, r.id);
    for (const s of await this.core.db.select().from(skills).where(and(eq(skills.userId, userId), eq(skills.pluginId, pluginId)))) {
      await this.core.skills.delete(userId, s.id);
    }
    await this.core.db.delete(plugins).where(eq(plugins.id, pluginId));
  }

  /** Reconnect with the default account and reload the tool list. */
  async refresh(userId: string, id: string): Promise<Extension> {
    const r = await this.row(userId, id);
    const accs = await this.accountRows([r.id]);
    const acc = accs.find((a) => a.isDefault && a.status === "ok") ?? accs.find((a) => a.status === "ok");
    if (!acc) return this.toExtension(r, accs);
    try {
      const tools = await this.accounts.listTools(r, acc);
      await this.core.db.update(extensions).set({ tools, error: null, updatedAt: new Date() }).where(eq(extensions.id, r.id));
    } catch (e) {
      await this.accounts.markFailure(r, acc, e);
    }
    return this.serialize(userId, id);
  }

  async updateSkillFromSource(userId: string, skillId: string) {
    const s = await this.core.skills.get(userId, skillId);
    if (!s.source?.startsWith("github:")) throw new HttpError(400, "Dieser Skill hat keine GitHub-Quelle.");
    const found = await detect(parseRepo(s.source.slice("github:".length)));
    const fresh = found.kind === "skill" ? found.skills.find((x) => x.name === s.name) ?? found.skills[0] : undefined;
    if (!fresh) throw new HttpError(404, "Skill in der Quelle nicht mehr gefunden.");
    return toSkill(await this.core.skills.importSkill(userId, { ...fresh, pluginId: s.pluginId }));
  }
}
