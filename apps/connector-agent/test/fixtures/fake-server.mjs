// Tiny stdio MCP server for the bridge tests.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "fake", version: "1.2.3" }, { instructions: "Fake server for tests." });
server.registerTool(
  "echo",
  { description: "Echo text back", inputSchema: { text: z.string() }, annotations: { readOnlyHint: true, destructiveHint: false } },
  async ({ text }) => ({ content: [{ type: "text", text: `echo:${text}` }] }),
);
server.registerTool(
  "send",
  { description: "Pretend to send", inputSchema: {}, annotations: { destructiveHint: true } },
  async () => ({ content: [{ type: "text", text: "nope" }], isError: true }),
);
server.registerTool("whoami", { description: "Shows env", inputSchema: {} }, async () => ({
  content: [
    {
      type: "text",
      text: JSON.stringify({ secret: process.env.FAKE_SECRET ?? null, plain: process.env.FAKE_PLAIN ?? null, token: process.env.CONNECTOR_TOKEN ?? null, home: process.env.HOME ?? null }),
    },
  ],
}));
server.registerTool("crash", { description: "Exit the process", inputSchema: {} }, async () => {
  setTimeout(() => process.exit(3), 10);
  return { content: [{ type: "text", text: "bye" }] };
});
await server.connect(new StdioServerTransport());
