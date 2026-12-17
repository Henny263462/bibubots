import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  CallToolResultSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type ListToolsResult,
} from "@modelcontextprotocol/sdk/types.js";
import { errMsg, log } from "./log.js";

export interface BridgeOptions {
  /** Upper bound for one tools/call forwarded to the child. */
  callTimeoutMs?: number;
}

/**
 * Stateless MCP Streamable HTTP endpoint (JSON responses) in front of one stdio child.
 * A fresh Server + transport per HTTP request, like core's own gateway: tools/list and
 * tools/call are forwarded verbatim (annotations, structuredContent and isError included).
 */
export async function handleMcpRequest(req: Request, client: Client, opts: BridgeOptions = {}): Promise<Response> {
  const callTimeout = opts.callTimeoutMs ?? 300_000;
  const version = client.getServerVersion();
  const instructions = client.getInstructions();
  const server = new Server(
    { name: version?.name ?? "connector", version: version?.version ?? "0.0.0" },
    { capabilities: { tools: {} }, ...(instructions ? { instructions } : {}) },
  );
  server.setRequestHandler(ListToolsRequestSchema, async (request, extra): Promise<ListToolsResult> => {
    return client.listTools(request.params, { signal: extra.signal });
  });
  server.setRequestHandler(CallToolRequestSchema, async (request, extra): Promise<CallToolResult> => {
    const result = await client.callTool(request.params, CallToolResultSchema, {
      signal: extra.signal,
      timeout: callTimeout,
      maxTotalTimeout: callTimeout,
    });
    return result as CallToolResult;
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } catch (e) {
    log.warn("mcp bridge request failed", { error: errMsg(e) });
    return Response.json({ error: "MCP-Fehler im Connector." }, { status: 500 });
  } finally {
    setTimeout(() => {
      void transport.close().catch(() => {});
      void server.close().catch(() => {});
    }, 0);
  }
}
