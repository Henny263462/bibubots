import { ALWAYS_ON_GROUPS, BotAppearance, BotInput, type Bot, type Conversation, type ToolGroup } from "@bibubots/shared";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import type { Core } from "../core.js";
import { bots, conversations } from "../db/schema.js";
import { newId } from "../ids.js";
import { errorMessage, HttpError, logger, notFound } from "../util.js";
import { toBot, type BotRow } from "./serialize.js";
import { BOT_TEMPLATES, heuristicName, heuristicTemplate, templateById } from "./templates.js";

const log = logger("bots");

export const DEFAULT_MODEL = "default";
export const DEFAULT_TOOL_GROUPS: ToolGroup[] = ["chat", "tasks", "memory", "web", "notify"];

/** PATCH /api/bots/:id body: `effort: null` clears it, `archived` sets/clears archivedAt. */
export type BotPatch = Partial<Omit<BotInput, "effort">> & { effort?: BotInput["effort"] | null; archived?: boolean };

export class BotService {
  constructor(private core: Core) {}

  templates() {
    return BOT_TEMPLATES;
  }

  async list(userId: string): Promise<BotRow[]> {
    return this.core.db
      .select()
      .from(bots)
      .where(and(eq(bots.userId, userId), isNull(bots.deletedAt)))
      .orderBy(asc(bots.createdAt));
  }

  async get(userId: string, id: string): Promise<BotRow> {
    const [row] = await this.core.db
      .select()
      .from(bots)
      .where(and(eq(bots.id, id), eq(bots.userId, userId), isNull(bots.deletedAt)));
    if (!row) throw notFound("Bot");
    return row;
  }

  async byId(id: string): Promise<BotRow | undefined> {
    const [row] = await this.core.db.select().from(bots).where(eq(bots.id, id));
    return row;
  }

  private async resolveHarness(harness: string | undefined): Promise<string> {
    const settings = await this.core.settings.instance();
    const id = harness ?? settings.defaultHarness;
    const def = settings.harnesses.find((h) => h.id === id);
    if (!def) throw new HttpError(400, `Unbekannter Harness „${id}“.`);
    if (!def.enabled) throw new HttpError(400, `Harness „${def.label}“ ist auf dieser Instanz nicht aktiviert.`);
    return def.id;
  }

  /**
   * Create a bot + its direct conversation.
   * `capGroups`: when a bot creates a bot, the new bot gets at most its creator's tool groups.
   */
  async create(
    userId: string,
    raw: BotInput,
    opts: { createdByBotId?: string; capGroups?: ToolGroup[] } = {},
  ): Promise<{ bot: BotRow; conversation: Conversation }> {
    const input = BotInput.parse(raw);
    const settings = await this.core.settings.instance();
    const [n] = await this.core.db
      .select({ n: count() })
      .from(bots)
      .where(and(eq(bots.userId, userId), isNull(bots.deletedAt)));
    if (Number(n?.n ?? 0) >= settings.limits.maxBotsPerUser) {
      throw new HttpError(409, `Höchstzahl von ${settings.limits.maxBotsPerUser} Bots erreicht.`);
    }
    const tpl = input.templateId ? templateById(input.templateId) : undefined;
    if (input.templateId && !tpl) throw new HttpError(400, "Unbekannte Vorlage.");
    let groups: ToolGroup[] = input.toolGroups ?? tpl?.toolGroups ?? DEFAULT_TOOL_GROUPS;
    if (opts.capGroups) {
      const cap = new Set<ToolGroup>([...opts.capGroups, ...ALWAYS_ON_GROUPS]);
      groups = groups.filter((g) => cap.has(g));
    }
    groups = [...new Set<ToolGroup>([...ALWAYS_ON_GROUPS, ...groups])];
    const appearance = BotAppearance.parse({ ...(tpl?.appearance ?? {}), ...(input.appearance ?? {}) });
    const harness = await this.resolveHarness(input.harness);
    const [row] = await this.core.db
      .insert(bots)
      .values({
        id: newId("bot"),
        userId,
        name: input.name,
        role: input.role || tpl?.role || "",
        description: input.description || tpl?.description || "",
        instructions: input.instructions || tpl?.instructions || "",
        appearance,
        harness,
        model: input.model ?? DEFAULT_MODEL,
        effort: input.effort ?? null,
        toolGroups: groups,
        isolated: input.isolated ?? false,
        createdByBotId: opts.createdByBotId ?? null,
        status: "idle",
      })
      .returning();
    const bot = row!;
    const conv = await this.core.chat.createDirect(bot);
    const conversation = await this.core.chat.serializeConversation(conv);
    this.core.hub.publish(userId, { type: "bot.updated", bot: toBot(bot) });
    this.core.hub.publish(userId, { type: "conversation.updated", conversation });
    return { bot, conversation };
  }

  async update(userId: string, id: string, patch: BotPatch): Promise<BotRow> {
    const current = await this.get(userId, id);
    const set: Partial<typeof bots.$inferInsert> = { updatedAt: new Date() };
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.role !== undefined) set.role = patch.role;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.instructions !== undefined) set.instructions = patch.instructions;
    if (patch.appearance !== undefined) set.appearance = BotAppearance.parse({ ...(current.appearance as object), ...patch.appearance });
    if (patch.harness !== undefined) set.harness = await this.resolveHarness(patch.harness);
    if (patch.model !== undefined) set.model = patch.model;
    if (patch.effort !== undefined) set.effort = patch.effort;
    if (patch.toolGroups !== undefined) set.toolGroups = [...new Set<ToolGroup>([...ALWAYS_ON_GROUPS, ...patch.toolGroups])];
    if (patch.isolated !== undefined) set.isolated = patch.isolated;
    if (patch.archived !== undefined) {
      set.archivedAt = patch.archived ? (current.archivedAt ?? new Date()) : null;
      set.status = patch.archived ? "sleeping" : current.archivedAt ? "idle" : current.status;
      if (patch.archived && !current.archivedAt) {
        await this.core.orchestrator.stopBot(id);
        await this.core.tasks.cancelForBot(id, "Bot wurde archiviert.");
      }
    }
    const [row] = await this.core.db.update(bots).set(set).where(eq(bots.id, id)).returning();
    const bot = row!;
    if (patch.name !== undefined && patch.name !== current.name) {
      await this.core.db
        .update(conversations)
        .set({ title: patch.name })
        .where(and(eq(conversations.botId, id), eq(conversations.kind, "direct")));
      const direct = await this.core.chat.directConversation(id);
      if (direct) await this.core.chat.broadcastConversation(direct.id);
    }
    if (patch.toolGroups !== undefined || patch.harness !== undefined || patch.isolated !== undefined) {
      void this.core.skills.syncBot(bot).catch(() => {});
    }
    this.core.hub.publish(userId, { type: "bot.updated", bot: toBot(bot) });
    return bot;
  }

  async archive(userId: string, id: string) {
    const bot = await this.get(userId, id);
    await this.core.orchestrator.stopBot(bot.id);
    await this.core.tasks.cancelForBot(bot.id, "Bot wurde gelöscht.");
    const now = new Date();
    await this.core.db.update(bots).set({ archivedAt: bot.archivedAt ?? now, deletedAt: now, status: "sleeping" }).where(eq(bots.id, id));
    const direct = await this.core.chat.directConversation(id);
    if (direct) {
      await this.core.db.update(conversations).set({ deletedAt: now }).where(eq(conversations.id, direct.id));
      this.core.hub.publish(userId, { type: "conversation.deleted", conversationId: direct.id });
    }
    await this.core.routines.disableForBot(bot.id);
    this.core.hub.publish(userId, { type: "bot.deleted", botId: id });
  }

  async setStatus(bot: Pick<BotRow, "id" | "userId">, status: Bot["status"]) {
    const [row] = await this.core.db.update(bots).set({ status }).where(eq(bots.id, bot.id)).returning();
    if (row) this.core.hub.publish(bot.userId, { type: "bot.updated", bot: toBot(row) });
  }

  /** Turn a free-text description into a bot draft (harness one-shot if the box is online, else heuristics). */
  async draft(userId: string, description: string): Promise<BotInput> {
    const tpl = heuristicTemplate(description);
    const fallback: BotInput = BotInput.parse({
      name: heuristicName(description, tpl.name),
      role: tpl.role,
      description: description.slice(0, 500),
      instructions: `${tpl.instructions}\n\nAuftrag der Person: ${description}`.slice(0, 20000),
      appearance: tpl.appearance,
      toolGroups: tpl.toolGroups,
      templateId: tpl.id,
    });
    const box = await this.core.boxes.boxRow(userId, null);
    if (!this.core.boxes.isOnline(box.id)) return fallback;
    try {
      const text = await this.core.orchestrator.oneShot({
        userId,
        systemPrompt: DRAFT_SYSTEM_PROMPT,
        prompt: `Beschreibung der Person:\n${description}`,
        timeoutMs: 90_000,
      });
      const json = extractJson(text);
      if (!json) return fallback;
      const parsed = BotInput.safeParse({ ...fallback, ...json, templateId: undefined });
      if (!parsed.success) return fallback;
      const groups = parsed.data.toolGroups?.filter((g) => g) ?? fallback.toolGroups;
      return { ...parsed.data, toolGroups: groups };
    } catch (e) {
      log.warn(`draft via harness failed: ${errorMessage(e)}`);
      return fallback;
    }
  }
}

export function extractJson(text: string): Record<string, unknown> | null {
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fence?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const v = JSON.parse(candidate.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const DRAFT_SYSTEM_PROMPT = `Du entwirfst einen neuen KI-Bot für BibuBots (ein Team aus Bots für eine Familie).
Antworte ausschließlich mit einem JSON-Objekt, ohne Erklärung, mit diesen Feldern:
{
  "name": "kurzer Name, max. 40 Zeichen",
  "role": "Rolle in 1-3 Wörtern, max. 60 Zeichen",
  "description": "ein Satz, was der Bot macht",
  "instructions": "Anweisungen auf Deutsch in Du-Form, als Liste von Arbeitsregeln",
  "appearance": { "body": "round|squircle|blob|capsule", "color": "#RRGGBB", "eyes": "square|round|wide|sleepy", "mouth": "none|smile|flat|o", "accessory": "none|glasses|headset|cap|bow|antenna|crown" },
  "toolGroups": ["chat","bots","tasks","memory","routines","skills","browser","screen","web","notify"]
}
Wähle nur die Werkzeug-Gruppen, die der Bot wirklich braucht. Benutze keine Werkzeuge.`;
