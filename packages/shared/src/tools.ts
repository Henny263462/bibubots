import { z } from "zod";
import { BotAppearance, Effort, ToolGroup } from "./entities";
import { def, type ToolDef } from "./tool-def";
import { BOX_TOOLS } from "./tools-box";
import { UI_CATALOG } from "./ui";

/**
 * Catalog of the tools served by the core MCP gateway (`/mcp`).
 * - `group` sorts tools for search; every bot may use every group ("meta" only matters for harnesses without tool search).
 * - `risk` feeds the policy engine (defaults: read/write → allow, external/destructive/payment/privilege → ask).
 * - `alwaysLoad` marks the few core tools loaded upfront; everything else is found via tool search.
 * - `box: true` tools are executed by the box-agent (`tool.exec`) on the bot's display.
 * Descriptions are written for the model: keywords first, short.
 */
export type { ToolDef } from "./tool-def";

export const TOOLS = [
  // ---- chat ----
  def({
    name: "send_message",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description:
      "Reply in the current chat: posts one finished chat message to the person right away. The only way the person sees anything from you – your normal text is a private note. Short (markdown ok), one thought per message; call several times for several messages. replyTo quotes a message (short ref like \"#a1b2\"). files attaches files from your box (paths relative to your working directory or absolute under /home/bibu), e.g. a PDF or spreadsheet you made.",
    input: z.object({
      text: z.string().max(8000).default("").describe("Message text (markdown), short. May be empty when files are attached."),
      replyTo: z.string().optional().describe("Message to quote: short ref \"#a1b2\" or full id"),
      files: z.array(z.string().max(1000)).max(10).optional().describe("Files from your box to attach"),
    }),
  }),
  def({
    name: "send_ui",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description:
      "Reply in the current chat with an interactive card from the BibuBots UI library: lists of e-mails, contact cards, appointments, weather, charts (bar/line/area/pie/donut), tables, key facts, checklists, buttons and small forms. Use it whenever structure helps more than prose (overviews, choices, numbers). Blocks: top-level blocks; `card` and `columns` group leaf blocks. Taps on buttons, forms and item actions reach you as a [System] note (not as a chat message). A normal card locks after the first answer; `live: true` keeps it open (checklists, shopping lists, dashboards) and you keep it current with update_ui. Keep text in German and short. Optional `text` shows as a normal bubble above the card.",
    input: z.object({
      text: z.string().max(4000).optional().describe("Short message above the card (markdown)"),
      blocks: z.array(z.object({ type: z.string() }).passthrough()).min(1).max(20).describe(UI_CATALOG),
      live: z.boolean().optional().describe("Keep the card interactive after taps (you update it with update_ui)"),
      replyTo: z.string().optional().describe("Message to quote: short ref \"#a1b2\" or full id"),
    }),
  }),
  def({
    name: "update_ui",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description:
      "Change one of your cards already in the chat instead of sending a new one: tick off list items, add or remove entries, update numbers, progress or a chart, show a result after a tap. Either `blocks` (replaces all blocks) or `ops` (small edits by path into the blocks array, e.g. {path:\"0.children.1.items.2.done\", value:true}; `remove: true` deletes, `insert: true` inserts before that index, an index equal to the length appends). Call with only `message` to read the card's current blocks as JSON. `reopen` unlocks an answered card; `live` switches live mode. The person sees the card change in place, no new message.",
    input: z.object({
      message: z.string().min(1).describe("The card's message: short ref \"#a1b2\" or full id"),
      blocks: z.array(z.object({ type: z.string() }).passthrough()).min(1).max(20).optional().describe("New blocks (same catalog as send_ui)"),
      ops: z
        .array(z.object({ path: z.string().min(1).max(120), value: z.unknown().optional(), remove: z.boolean().optional(), insert: z.boolean().optional() }))
        .max(40)
        .optional(),
      text: z.string().max(4000).optional().describe("Replace the bubble text above the card (\"\" removes it)"),
      reopen: z.boolean().optional(),
      live: z.boolean().optional(),
    }),
  }),
  def({
    name: "chat_react",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description: "React to a chat message with an emoji (👍 ❤️ 😂 😮 🙏 ✅). Use instead of a reply when a short acknowledgement is enough.",
    input: z.object({ messageId: z.string(), emoji: z.string() }),
  }),
  def({
    name: "chat_send",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description:
      "Write into ANOTHER chat: a direct message to another bot of the same person (bot-to-bot) or a post into a different conversation/group you are a member of. To reply in the current chat use send_message instead.",
    input: z.object({
      to: z.object({ kind: z.enum(["bot", "conversation"]), id: z.string() }),
      text: z.string().min(1),
      replyToId: z.string().optional(),
    }),
  }),
  def({
    name: "chat_history",
    group: "chat",
    risk: "read",
    description: "Read older messages of a conversation (history, earlier messages, what was said).",
    input: z.object({ conversationId: z.string().optional(), limit: z.number().int().min(1).max(100).default(30), before: z.string().optional() }),
  }),

  // ---- bots ----
  def({
    name: "bots_list",
    group: "bots",
    risk: "read",
    description: "List the person's bots (names, roles, ids, status). Use to find a colleague bot to delegate to.",
    input: z.object({}),
  }),
  def({
    name: "bots_create",
    group: "bots",
    risk: "write",
    description:
      "Create a new bot (teammate) for the person with name, role, description, instructions and look. Every bot can use all tools.",
    input: z.object({
      name: z.string().min(1).max(40),
      role: z.string().max(60).default(""),
      description: z.string().max(500).default(""),
      instructions: z.string().max(20000).default(""),
      appearance: BotAppearance.partial().optional(),
      harness: z.string().optional(),
      model: z.string().optional(),
    }),
  }),
  def({
    name: "bots_update_self",
    group: "bots",
    risk: "write",
    description: "Change your own name, description or look (appearance). The person can undo it.",
    input: z.object({
      name: z.string().min(1).max(40).optional(),
      description: z.string().max(500).optional(),
      appearance: BotAppearance.partial().optional(),
    }),
  }),
  def({
    name: "bots_update_instructions",
    group: "bots",
    risk: "privilege",
    description: "Propose new instructions for yourself. The person must approve (shown as before/after).",
    input: z.object({ instructions: z.string().max(20000), reason: z.string() }),
  }),

  // ---- tasks ----
  def({
    name: "task_options",
    group: "tasks",
    risk: "read",
    description: "List harnesses and models that are logged in and free for tasks, plus current task limits.",
    input: z.object({}),
  }),
  def({
    name: "task_start",
    group: "tasks",
    risk: "write",
    alwaysLoad: true,
    description:
      "Start a background task (own agent instance) for longer work (> ~1 min or many tools). Optional harness/model override. You stay free to chat; the result comes back to you as a message.",
    input: z.object({
      title: z.string().min(1).max(80),
      prompt: z.string().min(1),
      harness: z.string().optional(),
      model: z.string().optional(),
      effort: Effort.optional(),
      budgetSeconds: z.number().int().min(60).max(4 * 3600).optional(),
    }),
  }),
  def({
    name: "task_status",
    group: "tasks",
    risk: "read",
    alwaysLoad: true,
    description: "Status and latest output of a task.",
    input: z.object({ taskId: z.string() }),
  }),
  def({
    name: "task_list",
    group: "tasks",
    risk: "read",
    description: "List your tasks (running, queued, finished).",
    input: z.object({ status: z.enum(["active", "all"]).default("active") }),
  }),
  def({
    name: "task_message",
    group: "tasks",
    risk: "write",
    description: "Send an extra instruction to a running task (steer it).",
    input: z.object({ taskId: z.string(), text: z.string().min(1) }),
  }),
  def({
    name: "task_cancel",
    group: "tasks",
    risk: "write",
    description: "Cancel a task.",
    input: z.object({ taskId: z.string() }),
  }),

  // ---- memory ----
  def({
    name: "memory_search",
    group: "memory",
    risk: "read",
    alwaysLoad: true,
    description: "Search long-term memory (preferences, facts, people, how the person likes things done). Check before asking the person again.",
    input: z.object({ query: z.string(), scope: z.enum(["bot", "shared", "all"]).default("all"), limit: z.number().int().max(50).default(10) }),
  }),
  def({
    name: "memory_save",
    group: "memory",
    risk: "write",
    description: "Save a lasting fact or preference to memory (remember this). shared=true makes it visible to all bots of the person.",
    input: z.object({ content: z.string().min(1).max(4000), tags: z.array(z.string()).default([]), shared: z.boolean().default(false) }),
  }),
  def({
    name: "memory_delete",
    group: "memory",
    risk: "write",
    description: "Delete a memory entry that is wrong or outdated.",
    input: z.object({ id: z.string() }),
  }),

  // ---- routines ----
  def({
    name: "routine_list",
    group: "routines",
    risk: "read",
    description: "List scheduled routines (recurring jobs, cron, daily summary).",
    input: z.object({}),
  }),
  def({
    name: "routine_create",
    group: "routines",
    risk: "write",
    description: "Create a scheduled routine: cron (5 fields, Europe/Berlin) + what to do. E.g. daily mail summary at 07:30 = '30 7 * * *'.",
    input: z.object({ name: z.string().min(1).max(80), cron: z.string(), prompt: z.string().min(1), botId: z.string().optional() }),
  }),
  def({
    name: "routine_update",
    group: "routines",
    risk: "write",
    description: "Change or pause a routine.",
    input: z.object({ id: z.string(), name: z.string().optional(), cron: z.string().optional(), prompt: z.string().optional(), enabled: z.boolean().optional() }),
  }),
  def({
    name: "routine_delete",
    group: "routines",
    risk: "write",
    description: "Delete a routine.",
    input: z.object({ id: z.string() }),
  }),

  // ---- skills ----
  def({
    name: "skill_list",
    group: "skills",
    risk: "read",
    description: "List saved skills (reusable procedures, how-tos).",
    input: z.object({}),
  }),
  def({
    name: "skill_save",
    group: "skills",
    risk: "write",
    description: "Save or update a reusable skill (SKILL.md body: steps, rules, output format) after a process worked well.",
    input: z.object({
      name: z.string().regex(/^[a-z0-9-]{1,64}$/),
      description: z.string().max(1024),
      body: z.string().min(1),
      shared: z.boolean().default(false),
    }),
  }),
  def({
    name: "skill_delete",
    group: "skills",
    risk: "write",
    description: "Delete a skill.",
    input: z.object({ name: z.string() }),
  }),

  // ---- extensions (suggest MCP servers / skills / plugins; installing is always the person's click) ----
  def({
    name: "extensions_search",
    group: "extensions",
    risk: "read",
    description:
      "Search installable extensions: MCP servers (connect services like Gmail, Calendar, Proton, Notion), skills (reusable instructions) and plugins. Shows what is installed already.",
    input: z.object({
      query: z.string().min(2).describe("What you need, e.g. \"gmail\", \"kalender\", \"pdf\""),
      kind: z.enum(["mcp", "skill", "plugin"]).optional(),
    }),
  }),
  def({
    name: "extension_suggest",
    group: "extensions",
    risk: "write",
    description:
      "Suggest an extension to the person (shows a card with an install button in the chat). Use the id from extensions_search. Suggest once per need, explain the benefit in one German sentence. You cannot install yourself.",
    input: z.object({
      catalogId: z.string().describe("id from extensions_search"),
      reason: z.string().min(5).max(300).describe("German, one sentence: what you could do with it"),
    }),
  }),

  ...BOX_TOOLS,
  // ---- web (Firecrawl) ----
  def({
    name: "web_search",
    group: "web",
    risk: "read",
    description: "Search the web (news, facts, prices, current info). Returns titles, urls, snippets.",
    input: z.object({ query: z.string(), limit: z.number().int().min(1).max(20).default(5) }),
  }),
  def({
    name: "web_scrape",
    group: "web",
    risk: "read",
    description: "Read a web page as markdown (crawl, fetch, read url).",
    input: z.object({ url: z.string() }),
  }),

  // ---- notify ----
  def({
    name: "notify_user",
    group: "notify",
    risk: "write",
    description: "Send a push notification to the person (only for things that need attention now).",
    input: z.object({ title: z.string().max(80), body: z.string().max(300), urgent: z.boolean().default(false) }),
  }),

  // ---- meta: tool search for harnesses without native search; elsewhere for tools added mid-session ----
  def({
    name: "tools_search",
    group: "meta",
    risk: "read",
    alwaysLoad: true,
    description:
      "Find tools by keywords (e.g. 'gmail search', 'browser click', 'routine'). Also finds tools of extensions the person connected after this session started. Returns names, descriptions and JSON input schemas.",
    input: z.object({ query: z.string(), limit: z.number().int().min(1).max(10).default(5) }),
  }),
  def({
    name: "tools_call",
    group: "meta",
    risk: "read",
    alwaysLoad: true,
    description: "Call a tool found with tools_search by name with JSON args (works for every tool, also ones missing from your tool list).",
    input: z.object({ name: z.string(), args: z.record(z.string(), z.unknown()).default({}) }),
  }),
] as const satisfies readonly ToolDef[];

export type ToolName = (typeof TOOLS)[number]["name"];

/** Every bot has every group (per-bot tool selection was removed). */
export const ALL_TOOL_GROUPS: readonly ToolGroup[] = ToolGroup.options;
/** @deprecated kept for older imports; all groups are on. */
export const ALWAYS_ON_GROUPS: readonly ToolGroup[] = ALL_TOOL_GROUPS;

export const toolByName = (name: string): ToolDef | undefined => TOOLS.find((t) => t.name === name);
