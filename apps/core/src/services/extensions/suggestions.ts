import type { ExtensionSuggestion } from "@bibubots/shared";
import { and, desc, eq } from "drizzle-orm";
import { extensionSuggestions } from "../../db/schema.js";
import { newId } from "../../ids.js";
import { HttpError, notFound } from "../../util.js";
import { searchCatalog } from "./catalog.js";
import { curatedById } from "./curated.js";
import { registryEntry } from "./registry.js";
import type { ExtensionService } from "./service.js";

type Row = typeof extensionSuggestions.$inferSelect;

const toSuggestion = (r: Row): ExtensionSuggestion => ({
  id: r.id,
  botId: r.botId,
  kind: r.kind as ExtensionSuggestion["kind"],
  catalogId: r.catalogId,
  name: r.name,
  reason: r.reason,
  status: r.status as ExtensionSuggestion["status"],
  createdAt: r.createdAt.toISOString(),
});

/** Bots look up extensions and suggest them; the person installs with one tap. */
export class Suggestions {
  constructor(private svc: ExtensionService) {}

  /** Compact text result for the extensions_search tool. */
  async search(userId: string, query: string, kind?: "mcp" | "skill" | "plugin"): Promise<string> {
    const entries = (await this.svc.catalog(userId, { q: query, ...(kind ? { kind } : {}), source: "all" })).slice(0, 12);
    if (!entries.length) return "Nichts gefunden. Versuch andere Stichworte (auch englisch).";
    return entries
      .map((e) => `- ${e.id} · ${e.kind} · ${e.name}${e.verified ? " (offiziell)" : ""}${e.installed ? " · BEREITS INSTALLIERT" : ""}\n  ${e.description.slice(0, 200)}`)
      .join("\n");
  }

  private async entry(catalogId: string) {
    if (catalogId.startsWith("curated:")) return curatedById(catalogId);
    if (catalogId.startsWith("registry:")) return registryEntry(catalogId.slice("registry:".length));
    if (catalogId.startsWith("github:")) {
      const found = (await searchCatalog({ q: catalogId.split("/").pop() ?? "", source: "github" })).find((e) => e.id === catalogId);
      return found ?? { id: catalogId, kind: "skill" as const, name: catalogId.split("/").pop() ?? catalogId };
    }
    return undefined;
  }

  async suggest(o: { userId: string; botId: string; conversationId: string; catalogId: string; reason: string }) {
    const e = await this.entry(o.catalogId);
    if (!e) throw new HttpError(404, "Unbekannte Erweiterung. Nimm die id aus extensions_search.");
    const open = await this.svc.core.db
      .select()
      .from(extensionSuggestions)
      .where(and(eq(extensionSuggestions.userId, o.userId), eq(extensionSuggestions.catalogId, e.id)));
    if (open.some((s) => s.status !== "accepted")) {
      throw new HttpError(409, "Das hast du schon vorgeschlagen. Frag nicht noch einmal, außer die Person spricht es an.");
    }
    const [row] = await this.svc.core.db
      .insert(extensionSuggestions)
      .values({ id: newId("sug"), userId: o.userId, botId: o.botId, kind: e.kind, catalogId: e.id, name: e.name, reason: o.reason })
      .returning();
    const conv = await this.svc.core.chat.conversationById(o.conversationId);
    if (conv) {
      const msg = await this.svc.core.chat.createMessage({
        conversationId: conv.id,
        userId: o.userId,
        author: { kind: "bot", id: o.botId },
        replyToId: null,
        parts: [{ type: "suggestion", suggestionId: row!.id, catalogId: e.id, kind: e.kind, name: e.name, reason: o.reason }],
      });
      void msg;
    }
    return toSuggestion(row!);
  }

  async list(userId: string): Promise<ExtensionSuggestion[]> {
    const rows = await this.svc.core.db
      .select()
      .from(extensionSuggestions)
      .where(and(eq(extensionSuggestions.userId, userId), eq(extensionSuggestions.status, "open")))
      .orderBy(desc(extensionSuggestions.createdAt));
    return rows.map(toSuggestion);
  }

  async dismiss(userId: string, id: string) {
    const [r] = await this.svc.core.db
      .update(extensionSuggestions)
      .set({ status: "dismissed" })
      .where(and(eq(extensionSuggestions.id, id), eq(extensionSuggestions.userId, userId)))
      .returning();
    if (!r) throw notFound("Vorschlag");
  }

  /** Installed from the catalog: open suggestions for it are done. */
  async accepted(userId: string, catalogId: string) {
    await this.svc.core.db
      .update(extensionSuggestions)
      .set({ status: "accepted" })
      .where(and(eq(extensionSuggestions.userId, userId), eq(extensionSuggestions.catalogId, catalogId), eq(extensionSuggestions.status, "open")));
  }
}
