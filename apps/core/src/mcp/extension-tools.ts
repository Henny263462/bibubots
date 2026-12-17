import { errorMessage } from "../util.js";
import { fail, mainConversation, ok, type Handler } from "./tool-ctx.js";

/** Bots look for extensions and suggest them; installing stays with the person. */
export const EXTENSION_HANDLERS: Record<string, Handler> = {
  async extensions_search(ctx, i: { query: string; kind?: "mcp" | "skill" | "plugin" }) {
    return ok(await ctx.core.extensions.suggestions.search(ctx.b.userId, i.query, i.kind));
  },

  async extension_suggest(ctx, i: { catalogId: string; reason: string }) {
    const conversationId = await mainConversation(ctx);
    if (!conversationId) return fail("Kein Chat für den Vorschlag.");
    try {
      const s = await ctx.core.extensions.suggestions.suggest({ userId: ctx.b.userId, botId: ctx.bot.id, conversationId, catalogId: i.catalogId, reason: i.reason });
      return ok(`Vorschlag „${s.name}“ steht als Karte im Chat. Die Person kann ihn mit einem Tipp installieren. Mach so lange ohne weiter, so gut es geht.`);
    } catch (e) {
      return fail(errorMessage(e));
    }
  },
};
