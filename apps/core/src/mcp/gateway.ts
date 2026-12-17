import { MCP_SERVER_NAME, toolByName, type ToolDef, type ToolResult } from "@bibubots/shared";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Core } from "../core.js";
import { mcpTokens } from "../db/schema.js";
import { newId, randomToken, sha256 } from "../ids.js";
import type { ApprovalRequest } from "../services/approvals.js";
import { isExternalName, type ExternalTool } from "../services/extensions/bot-tools.js";
import type { ApprovalRow, BotRow } from "../services/serialize.js";
import { errorMessage, logger, truncate } from "../util.js";
import { externalAsMcp, runExternal, summarizeExternal } from "./external.js";
import { boxTool, fail, HANDLERS, ok, type Binding } from "./tools.js";
import { callableTools, searchTools, visibleTools } from "./visibility.js";

const log = logger("mcp");

const schemaCache = new Map<string, Record<string, unknown>>();
function inputSchema(def: ToolDef): Record<string, unknown> {
  let s = schemaCache.get(def.name);
  if (!s) {
    const raw = z.toJSONSchema(def.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete raw.$schema;
    if (raw.type !== "object") raw.type = "object";
    s = raw;
    schemaCache.set(def.name, s);
  }
  return s;
}

export function toMcpTool(def: ToolDef): Tool {
  return {
    name: def.name,
    description: def.description,
    inputSchema: inputSchema(def) as Tool["inputSchema"],
    annotations: {
      readOnlyHint: def.risk === "read",
      destructiveHint: def.risk === "destructive",
      openWorldHint: def.group === "web" || def.group === "browser",
    },
    ...(def.alwaysLoad ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
  };
}

/** German one-liner for approvals and audit. */
export function summarizeCall(name: string, args: Record<string, unknown>): string {
  const s = (v: unknown) => truncate(String(v ?? ""), 120);
  switch (name) {
    case "send_message":
      return `Antwort im Chat: „${s(args.text)}“`;
    case "send_ui":
      return `Karte im Chat${args.text ? `: „${s(args.text)}“` : ""}`;
    case "update_ui":
      return `Karte ${s(args.message)} aktualisieren`;
    case "chat_send":
      return `Nachricht in anderen Chat senden: „${s(args.text)}“`;
    case "bots_create":
      return `Neuen Bot „${s(args.name)}“ anlegen`;
    case "bots_update_instructions":
      return `Eigene Anweisungen ändern: ${s(args.reason)}`;
    case "task_start":
      return `Auftrag starten: „${s(args.title)}“`;
    case "web_search":
      return `Websuche: „${s(args.query)}“`;
    case "web_scrape":
    case "browser_open":
      return `Webseite öffnen: ${s(args.url)}`;
    case "browser_type":
    case "computer_type":
      return `Text eingeben: „${s(args.text)}“`;
    case "notify_user":
      return `Benachrichtigung: ${s(args.title)}`;
    default:
      return `${name}(${truncate(JSON.stringify(args), 160)})`;
  }
}

/** MCP gateway at /mcp: per-session bearer token, tool visibility, policy, audit, execution. */
export class Gateway {
  constructor(private core: Core) {}

  async issueToken(opts: { userId: string; botId: string | null; sessionKey: string; conversationId: string | null; taskId: string | null; mode: "native" | "meta" }) {
    const token = `mcp_${randomToken(32)}`;
    await this.core.db.insert(mcpTokens).values({
      id: newId("mcp"),
      tokenHash: sha256(token),
      userId: opts.userId,
      botId: opts.botId,
      sessionKey: opts.sessionKey,
      conversationId: opts.conversationId,
      taskId: opts.taskId,
      mode: opts.mode,
      expiresAt: new Date(Date.now() + this.core.config.mcpTokenTtlHours * 3600_000),
    });
    return token;
  }

  async authenticate(token: string | null): Promise<Binding | null> {
    if (!token) return null;
    const [row] = await this.core.db
      .select()
      .from(mcpTokens)
      .where(and(eq(mcpTokens.tokenHash, sha256(token)), gt(mcpTokens.expiresAt, new Date())));
    if (!row) return null;
    return {
      tokenId: row.id,
      userId: row.userId,
      botId: row.botId,
      sessionKey: row.sessionKey,
      conversationId: row.conversationId,
      taskId: row.taskId,
      mode: row.mode === "meta" ? "meta" : "native",
    };
  }

  private async botFor(b: Binding): Promise<BotRow | null> {
    if (!b.botId) return null;
    const bot = await this.core.bots.byId(b.botId);
    if (!bot || bot.archivedAt || bot.userId !== b.userId) return null;
    return bot;
  }

  async listTools(b: Binding): Promise<Tool[]> {
    const bot = await this.botFor(b);
    if (!bot) return [];
    const own = visibleTools({ mode: b.mode, isTask: Boolean(b.taskId) }).map(toMcpTool);
    // meta mode: external tools are found through tools_search.
    if (b.mode === "meta") return own;
    return [...own, ...(await this.external(b, bot)).map(externalAsMcp)];
  }

  private async external(b: Binding, bot: BotRow): Promise<ExternalTool[]> {
    return this.core.extensions.tools.forBot(b.userId, bot.id).catch((e) => {
      log.warn(`external tools failed: ${errorMessage(e)}`);
      return [];
    });
  }

  /** Entry for tools/call (also used by tests). */
  async callTool(b: Binding, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const bot = await this.botFor(b);
    if (!bot) return fail("Für diese Sitzung gibt es keine Werkzeuge.");
    if (await this.core.settings.killed(b.userId)) return fail("Not-Aus ist aktiv. Alle Aktionen sind gestoppt.");
    const callable = callableTools({ isTask: Boolean(b.taskId) });
    if (name === "tools_search") {
      const q = z.object({ query: z.string(), limit: z.number().int().min(1).max(10).default(5) }).safeParse(args);
      if (!q.success) return fail("Ungültige Eingabe für tools_search.");
      const ext = await this.external(b, bot);
      const pool = [...callable.map((t) => ({ ...t, schema: inputSchema(t) })), ...ext.map((t) => ({ ...t, schema: t.inputSchema }))];
      const found = searchTools(pool, q.data.query, q.data.limit);
      return ok(
        found.length
          ? JSON.stringify(
              found.map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema })),
              null,
              2,
            )
          : "Keine passenden Werkzeuge gefunden.",
      );
    }
    if (name === "tools_call") {
      const q = z.object({ name: z.string(), args: z.record(z.string(), z.unknown()).default({}) }).safeParse(args);
      if (!q.success) return fail("Ungültige Eingabe für tools_call.");
      if (q.data.name === "tools_call" || q.data.name === "tools_search") return fail("Bitte direkt aufrufen.");
      return this.callTool(b, q.data.name, q.data.args);
    }
    if (isExternalName(name)) return this.callExternal(b, bot, name, args ?? {});
    const def = callable.find((t) => t.name === name);
    if (!def) return fail(`Werkzeug „${name}“ ist für dich nicht freigeschaltet.`);
    const parsed = def.input.safeParse(args ?? {});
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `${i.path.join(".") || "(Eingabe)"}: ${i.message}`).join("; ");
      return fail(`Ungültige Eingabe: ${msg}`);
    }
    const input = parsed.data as Record<string, unknown>;
    const conversationId = b.conversationId ?? (await this.core.chat.directConversation(bot.id))?.id ?? null;
    // Replying in the current chat is the bot's normal answer: never gated by rules.
    if (name === "send_message" || name === "send_ui" || name === "update_ui") return this.execute(b, bot, def, input);
    const special = name === "bots_update_instructions";
    const blocked = await this.gate(b, bot, {
      conversationId,
      tool: name,
      input,
      summary: summarizeCall(name, input),
      risk: def.risk,
      ...(special ? { diff: { before: bot.instructions, after: String(input.instructions ?? "") }, forceAsk: true } : {}),
    });
    if (blocked) return blocked;
    return this.execute(b, bot, def, input);
  }

  /** Tool of an installed MCP server. Policy "ask" → the person confirms first; "allow" → normal rules for reading. */
  private async callExternal(b: Binding, bot: BotRow, name: string, input: Record<string, unknown>): Promise<ToolResult> {
    const t = await this.core.extensions.tools.find(b.userId, bot.id, name);
    if (!t) return fail(`Werkzeug „${name}“ ist nicht verfügbar. Die Erweiterung ist aus oder nicht verbunden.`);
    const conversationId = b.conversationId ?? (await this.core.chat.directConversation(bot.id))?.id ?? null;
    const ask = t.policy === "ask";
    const blocked = await this.gate(b, bot, {
      conversationId,
      tool: name,
      input,
      summary: summarizeExternal(t, input),
      risk: ask ? t.risk : "read",
      ...(ask ? { forceAsk: true } : {}),
    });
    if (blocked) return blocked;
    const res = await runExternal(this.core, b, bot, t, input, ask);
    await this.audit(b, name, input, res.isError ? "error" : "ok");
    return res;
  }

  /** Rules + human approval. Returns a result if the call must not run (now). */
  private async gate(
    b: Binding,
    bot: BotRow,
    req: Pick<ApprovalRequest, "conversationId" | "tool" | "input" | "summary" | "risk" | "diff" | "forceAsk">,
  ): Promise<ToolResult | null> {
    const name = req.tool;
    const input = req.input;
    const outcome = await this.core.approvals.request({ userId: b.userId, botId: bot.id, taskId: b.taskId, sessionKey: b.sessionKey, source: "tool", ...req });
    if (outcome.decision === "deny") {
      await this.audit(b, name, input, "denied");
      return fail("Diese Aktion ist durch eine Regel verboten.");
    }
    if (outcome.decision === "ask") {
      const answer = await outcome.wait(this.core.config.mcpApprovalWaitSeconds * 1000);
      if (answer === "deny") {
        await this.audit(b, name, input, "denied");
        return fail("Die Person hat diese Aktion abgelehnt.");
      }
      if (answer === "timeout") {
        await this.audit(b, name, input, "pending");
        return fail(
          `Die Freigabe steht noch aus (${outcome.approval.id}). Die Person wurde benachrichtigt. Sobald sie zustimmt, wird die Aktion automatisch ausgeführt und du bekommst Bescheid.`,
        );
      }
      if (this.core.orchestrator.isBotBusy(bot.id)) await this.core.bots.setStatus(bot, "working");
    }
    return null;
  }

  private async execute(b: Binding, bot: BotRow, def: ToolDef, input: Record<string, unknown>): Promise<ToolResult> {
    try {
      let res: ToolResult;
      if (def.box) {
        res = await boxTool({ core: this.core, b, bot }, def.name, input, Boolean(def.needsScreen));
      } else {
        const handler = HANDLERS[def.name];
        if (!handler) return fail(`Werkzeug „${def.name}“ ist nicht implementiert.`);
        res = await handler({ core: this.core, b, bot }, input);
      }
      await this.audit(b, def.name, input, res.isError ? "error" : "ok");
      return res;
    } catch (e) {
      await this.audit(b, def.name, input, "error");
      return fail(errorMessage(e));
    }
  }

  private async audit(b: Binding, tool: string, input: unknown, outcome: string) {
    await this.core.audit({ userId: b.userId, botId: b.botId, taskId: b.taskId, kind: "tool", tool, input, outcome });
  }

  /** An approval was granted after the gateway call stopped waiting: run it now and tell the bot. */
  async executeDeferred(a: ApprovalRow) {
    const bot = await this.core.bots.byId(a.botId);
    if (!bot || bot.archivedAt) return;
    const def = toolByName(a.tool);
    if (!def && !isExternalName(a.tool)) return;
    const b: Binding = {
      tokenId: "deferred",
      userId: a.userId,
      botId: a.botId,
      sessionKey: a.sessionKey ?? a.conversationId ?? "",
      conversationId: a.conversationId,
      taskId: a.taskId,
      mode: "native",
    };
    const input = (a.input ?? {}) as Record<string, unknown>;
    let res: ToolResult;
    if (def) res = await this.execute(b, bot, def, input);
    else {
      const t = await this.core.extensions.tools.find(a.userId, bot.id, a.tool);
      if (!t) return;
      res = await runExternal(this.core, b, bot, t, input, true);
      await this.audit(b, a.tool, input, res.isError ? "error" : "ok");
    }
    const text = res.content.map((c) => (c.type === "text" ? c.text : "[Bild]")).join("\n");
    await this.core.orchestrator.systemInput(
      a.userId,
      a.botId,
      `Die Freigabe ${a.id} (${a.summary}) wurde erteilt und die Aktion ausgeführt${a.taskId ? ` (für Auftrag ${a.taskId})` : ""}. Ergebnis:\n${truncate(text, 4000)}`,
    );
  }

  /** Streamable HTTP (stateless, JSON responses). */
  async handle(req: Request): Promise<Response> {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
    const b = await this.authenticate(token);
    if (!b) return Response.json({ error: "Ungültiges oder abgelaufenes MCP-Token." }, { status: 401 });
    const server = new Server({ name: MCP_SERVER_NAME, version: this.core.config.version }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await this.listTools(b) }));
    server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
      const res = await this.callTool(b, request.params.name, (request.params.arguments ?? {}) as Record<string, unknown>);
      return { content: res.content, isError: res.isError };
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } catch (e) {
      log.warn(`mcp request failed: ${errorMessage(e)}`);
      return Response.json({ error: "MCP-Fehler." }, { status: 500 });
    } finally {
      setTimeout(() => {
        void transport.close().catch(() => {});
        void server.close().catch(() => {});
      }, 0);
    }
  }
}
