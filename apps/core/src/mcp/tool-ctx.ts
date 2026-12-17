import type { ToolResult } from "@bibubots/shared";
import type { Core } from "../core.js";
import type { BotRow } from "../services/serialize.js";

/** Shared types and helpers of the MCP tool handlers. */

export interface Binding {
  tokenId: string;
  userId: string;
  botId: string | null;
  sessionKey: string;
  conversationId: string | null;
  taskId: string | null;
  mode: "native" | "meta";
}

export interface ToolCtx {
  core: Core;
  b: Binding;
  bot: BotRow;
}

export type Handler = (ctx: ToolCtx, input: any) => Promise<ToolResult>;

export const ok = (text: string): ToolResult => ({ isError: false, content: [{ type: "text", text }] });
export const fail = (text: string): ToolResult => ({ isError: true, content: [{ type: "text", text }] });

export async function mainConversation(ctx: ToolCtx): Promise<string | null> {
  if (ctx.b.conversationId) return ctx.b.conversationId;
  return (await ctx.core.chat.directConversation(ctx.bot.id))?.id ?? null;
}
