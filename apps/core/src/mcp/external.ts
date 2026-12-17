import type { ToolResult } from "@bibubots/shared";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Core } from "../core.js";
import type { ExternalTool } from "../services/extensions/bot-tools.js";
import type { BotRow } from "../services/serialize.js";
import { errorMessage, truncate } from "../util.js";
import { fail, type Binding } from "./tool-ctx.js";

/** Tools of installed MCP servers, exposed through the gateway as `<prefix>__<tool>`. */

export function externalAsMcp(t: ExternalTool): Tool {
  return {
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema as Tool["inputSchema"],
    annotations: {
      readOnlyHint: t.risk === "read",
      destructiveHint: t.risk === "destructive",
      openWorldHint: true,
    },
  };
}

export function summarizeExternal(t: ExternalTool, args: Record<string, unknown>): string {
  return `${t.ext.name}: ${t.tool.title ?? t.tool.name} (${truncate(JSON.stringify(args), 160)})`;
}

/**
 * Run an external tool. `preApproved`: the person already confirmed this call, so confirmation
 * forms of the server (elicitation, e.g. Google before sending) are accepted. Otherwise such a
 * form becomes an approval card and waits for the person.
 */
export async function runExternal(
  core: Core,
  b: Binding,
  bot: BotRow,
  t: ExternalTool,
  input: Record<string, unknown>,
  preApproved: boolean,
): Promise<ToolResult> {
  const conversationId = b.conversationId ?? (await core.chat.directConversation(bot.id))?.id ?? null;
  try {
    return await core.extensions.tools.call(t, input, async (message) => {
      if (preApproved) return "accept";
      const outcome = await core.approvals.request({
        userId: b.userId,
        botId: bot.id,
        taskId: b.taskId,
        conversationId,
        sessionKey: b.sessionKey,
        source: "tool",
        tool: t.name,
        input,
        summary: `${t.ext.name} fragt: ${truncate(message, 300)}`,
        risk: t.risk === "read" ? "write" : t.risk,
        forceAsk: true,
      });
      if (outcome.decision !== "ask") return outcome.decision === "allow" ? "accept" : "decline";
      const answer = await outcome.wait(core.config.mcpApprovalWaitSeconds * 1000);
      return answer === "allow" ? "accept" : "decline";
    });
  } catch (e) {
    return fail(`${t.ext.name}: ${errorMessage(e)}`);
  }
}
