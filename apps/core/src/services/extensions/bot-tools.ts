import type { Risk, ToolPolicy, ToolResult } from "@bibubots/shared";
import type { ElicitHandler, CachedTool } from "./mcp-client.js";
import { defaultPolicy, riskOf } from "./mcp-client.js";
import type { AccRow, ExtensionService, ExtRow } from "./service.js";

/** Parameter a bot uses to pick one of several connected accounts. */
export const ACCOUNT_PARAM = "_account";

/** A tool of an installed MCP server as a bot sees it: `<prefix>__<tool>`. */
export interface ExternalTool {
  name: string;
  /** Group-like label for search scoring. */
  group: string;
  description: string;
  inputSchema: Record<string, unknown>;
  risk: Risk;
  policy: ToolPolicy;
  ext: ExtRow;
  tool: CachedTool;
  accounts: AccRow[];
}

export const isExternalName = (name: string) => name.includes("__");

/** Tools of installed MCP servers for one bot, and calling them with the right account. */
export class BotTools {
  constructor(private svc: ExtensionService) {}

  async forBot(userId: string, botId: string): Promise<ExternalTool[]> {
    const rows = (await this.svc.rows(userId)).filter((r) => r.enabled && (!r.botIds || r.botIds.includes(botId)));
    if (!rows.length) return [];
    const accs = await this.svc.accountRows(rows.map((r) => r.id));
    const out: ExternalTool[] = [];
    for (const r of rows) {
      const ok = accs.filter((a) => a.extensionId === r.id && a.status === "ok");
      if (!ok.length) continue;
      const cfg = this.svc.configOf(r);
      for (const t of (r.tools ?? []) as CachedTool[]) {
        const policy = defaultPolicy(t, cfg);
        if (policy === "off") continue;
        out.push({
          name: `${cfg.prefix}__${t.name}`.slice(0, 64),
          group: cfg.prefix,
          description: `[${r.name}] ${t.description}`.slice(0, 2000),
          inputSchema: this.schemaWithAccount(t.inputSchema, ok),
          risk: riskOf(t),
          policy,
          ext: r,
          tool: t,
          accounts: ok,
        });
      }
    }
    return out;
  }

  /** Connected services for the system prompt: name, tool prefix and account labels. */
  async connected(userId: string, botId: string): Promise<{ name: string; prefix: string; accounts: string[] }[]> {
    const byExt = new Map<string, { name: string; prefix: string; accounts: string[] }>();
    for (const t of await this.forBot(userId, botId)) {
      if (!byExt.has(t.ext.id)) byExt.set(t.ext.id, { name: t.ext.name, prefix: t.group, accounts: t.accounts.map((a) => a.label) });
    }
    return [...byExt.values()];
  }

  async find(userId: string, botId: string, name: string): Promise<ExternalTool | undefined> {
    return (await this.forBot(userId, botId)).find((t) => t.name === name);
  }

  /** Several accounts: the bot may pick one by label; default otherwise. */
  private schemaWithAccount(schema: Record<string, unknown>, accs: AccRow[]): Record<string, unknown> {
    const s: Record<string, unknown> = { type: "object", ...schema };
    if (accs.length < 2) return s;
    const def = accs.find((a) => a.isDefault) ?? accs[0]!;
    const props = { ...((s.properties as Record<string, unknown>) ?? {}) };
    props[ACCOUNT_PARAM] = {
      type: "string",
      enum: accs.map((a) => a.label),
      description: `Which connected account to use (default: ${def.label}).`,
    };
    return { ...s, properties: props };
  }

  async call(t: ExternalTool, args: Record<string, unknown>, onElicit: ElicitHandler): Promise<ToolResult> {
    const { [ACCOUNT_PARAM]: wanted, ...rest } = args;
    const acc =
      (typeof wanted === "string" ? t.accounts.find((a) => a.label === wanted) : undefined) ??
      t.accounts.find((a) => a.isDefault) ??
      t.accounts[0]!;
    if (typeof wanted === "string" && acc.label !== wanted) {
      return { isError: true, content: [{ type: "text", text: `Konto „${wanted}“ ist nicht verbunden. Verbunden: ${t.accounts.map((a) => a.label).join(", ")}.` }] };
    }
    return this.svc.accounts.call(t.ext, acc, t.tool.name, rest, onElicit);
  }
}
