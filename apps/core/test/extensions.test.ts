import http from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { extensionAccounts } from "../src/db/schema.js";
import { SecretBox } from "../src/services/extensions/crypto.js";
import { api, makeEnv, signUp, waitFor, type TestEnv } from "./helpers.js";

let env: TestEnv;
let a: ReturnType<typeof api>;
let userId: string;
let server: http.Server;
let url: string;
const sent: string[] = [];

/** Tiny MCP server: a mailbox with a read tool and a send tool. */
function startMcp(): Promise<void> {
  server = http.createServer(async (req, res) => {
    const mcp = new McpServer({ name: "testmail", version: "1.0.0" });
    mcp.registerTool(
      "list_mails",
      { description: "List mails", inputSchema: { folder: z.string().optional() }, annotations: { readOnlyHint: true } },
      async ({ folder }) => ({ content: [{ type: "text", text: `3 Mails in ${folder ?? "Posteingang"}` }] }),
    );
    mcp.registerTool("send_mail", { description: "Send a mail", inputSchema: { to: z.string(), text: z.string() } }, async ({ to, text }) => {
      sent.push(`${to}: ${text}`);
      return { content: [{ type: "text", text: "gesendet" }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => void transport.close());
    await mcp.connect(transport);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined));
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => {
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    r();
  }));
}

beforeAll(async () => {
  await startMcp();
  env = await makeEnv();
  const s = await signUp(env.app, "e@example.de", "Erika");
  a = api(env.app, s.token!);
  userId = s.body.user.id;
});
afterAll(async () => {
  await env.close();
  server.close();
});

async function bindingFor(botId: string, conversationId: string) {
  const token = await env.core.gateway.issueToken({ userId, botId, sessionKey: conversationId, conversationId, taskId: null, mode: "native" });
  return (await env.core.gateway.authenticate(token))!;
}

describe("extensions", () => {
  it("seals secrets", () => {
    const box = new SecretBox("x".repeat(32));
    const sealed = box.seal({ apiKey: "geheim" });
    expect(sealed).not.toContain("geheim");
    expect(box.open<{ apiKey: string }>(sealed)).toEqual({ apiKey: "geheim" });
    expect(new SecretBox("y".repeat(32)).open(sealed)).toBeNull();
  });

  it("installs a custom server, lists its tools and runs them through the gateway", async () => {
    const res = await a.post("/api/extensions", { custom: { name: "Testmail", transport: "http", url } });
    expect(res.status).toBe(200);
    const ext = res.body.extensions[0];
    expect([ext.status, ext.error]).toEqual(["ok", null]);
    expect(ext.accounts).toHaveLength(1);
    expect(ext.tools.map((t: { name: string; policy: string }) => [t.name, t.policy])).toEqual([
      ["list_mails", "allow"],
      ["send_mail", "ask"],
    ]);

    const { bot, conversation } = (await a.post("/api/bots", { name: "Postbote" })).body;
    const b = await bindingFor(bot.id, conversation.id);
    const names = (await env.core.gateway.listTools(b)).map((t) => t.name);
    expect(names).toContain("testmail__list_mails");
    expect(names).toContain("testmail__send_mail");

    const read = await env.core.gateway.callTool(b, "testmail__list_mails", { folder: "Arbeit" });
    expect(read.isError).toBe(false);
    expect(read.content.map((c) => (c.type === "text" ? c.text : "")).join("\n")).toContain("3 Mails in Arbeit");

    // Sending asks first; nobody answers within the test wait → pending, nothing sent.
    const send = await env.core.gateway.callTool(b, "testmail__send_mail", { to: "chef@example.de", text: "Hallo" });
    expect(send.isError).toBe(true);
    expect(sent).toEqual([]);
    const pending = (await a.get("/api/approvals")).body as { id: string; tool: string }[];
    const ap = pending.find((p) => p.tool === "testmail__send_mail");
    expect(ap).toBeTruthy();
    // Approving later runs it.
    expect((await a.post(`/api/approvals/${ap!.id}/answer`, { answer: "allow_once" })).status).toBe(200);
    await waitFor(() => sent.length === 1, 5000, "deferred send");
    expect(sent).toEqual(["chef@example.de: Hallo"]);

    // Policy off hides the tool.
    await a.patch(`/api/extensions/${ext.id}`, { toolPolicies: { send_mail: "off" } });
    expect((await env.core.gateway.listTools(b)).map((t) => t.name)).not.toContain("testmail__send_mail");

    // Disabled for this bot: no tools at all.
    await a.patch(`/api/extensions/${ext.id}`, { botIds: [] });
    expect((await env.core.gateway.listTools(b)).some((t) => t.name.startsWith("testmail__"))).toBe(false);
    await a.patch(`/api/extensions/${ext.id}`, { botIds: null });
  });

  it("stores API keys sealed and never returns them", async () => {
    const res = await a.post("/api/extensions", { custom: { name: "Keyed", transport: "http", url, auth: "apiKey", apiKeyName: "X-Api-Key" } });
    const ext = res.body.extensions[0];
    expect(ext.status).toBe("needs_auth");
    const missing = await a.post(`/api/extensions/${ext.id}/accounts`, {});
    expect(missing.status).toBe(400);
    const done = await a.post(`/api/extensions/${ext.id}/accounts`, { apiKey: "sk-test-123" });
    expect(done.body.kind).toBe("done");
    expect(JSON.stringify(done.body)).not.toContain("sk-test-123");
    const [row] = await env.core.db.select().from(extensionAccounts).where(eq(extensionAccounts.extensionId, ext.id));
    expect(row!.secret).not.toContain("sk-test-123");
    expect(JSON.stringify((await a.get("/api/extensions")).body)).not.toContain("sk-test-123");
    expect((await a.del(`/api/extensions/${ext.id}`)).status).toBe(200);
  });

  it("explains a missing Google client instead of redirecting", async () => {
    const res = await a.post("/api/extensions", { catalogId: "curated:google-gmail" });
    expect(res.status).toBe(200);
    const ext = res.body.extensions[0];
    expect(ext.config.prefix).toBe("gmail");
    const start = await a.post(`/api/extensions/${ext.id}/accounts`, {});
    expect(start.status).toBe(409);
    expect(start.body.error).toMatch(/OAuth-Client/);
  });

  it("bots suggest extensions once; the card lands in the chat", async () => {
    const { bot, conversation } = (await a.post("/api/bots", { name: "Helfer" })).body;
    const b = await bindingFor(bot.id, conversation.id);
    const found = await env.core.gateway.callTool(b, "extensions_search", { query: "kalender" });
    expect(found.content.map((c) => (c.type === "text" ? c.text : "")).join("")).toContain("curated:google-calendar");
    const res = await env.core.gateway.callTool(b, "extension_suggest", { catalogId: "curated:google-calendar", reason: "Dann sehe ich deine Termine." });
    expect(res.isError).toBe(false);
    const again = await env.core.gateway.callTool(b, "extension_suggest", { catalogId: "curated:google-calendar", reason: "Nochmal fragen." });
    expect(again.isError).toBe(true);
    const list = (await a.get("/api/extensions/suggestions")).body;
    expect(list).toHaveLength(1);
    const msgs = (await a.get(`/api/conversations/${conversation.id}/messages`)).body.messages as { parts: { type: string; catalogId?: string }[] }[];
    expect(msgs.some((m) => m.parts.some((p) => p.type === "suggestion" && p.catalogId === "curated:google-calendar"))).toBe(true);
    await a.post("/api/extensions", { catalogId: "curated:google-calendar" });
    expect((await a.get("/api/extensions/suggestions")).body).toHaveLength(0);
  });

  it("serves the OAuth client metadata document and a callback page for bad states", async () => {
    const meta = await env.app.request("/api/extensions/oauth/client.json");
    expect(((await meta.json()) as { redirect_uris: string[] }).redirect_uris).toEqual(["http://localhost/api/extensions/oauth/callback"]);
    const cb = await env.app.request("/api/extensions/oauth/callback?state=nope&code=x");
    expect(cb.status).toBe(400);
    expect(await cb.text()).toContain("abgelaufen");
  });
});
