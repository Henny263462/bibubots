import { z } from "zod";
import { BotAppearance, Effort, Risk, ToolGroup } from "./entities";

/**
 * Catalog of the tools served by the core MCP gateway (`/mcp`).
 * - `group` decides visibility (a bot only sees groups in its `toolGroups`; "chat", "tasks", "memory" are always on).
 * - `risk` feeds the policy engine (defaults: read/write → allow, external/destructive/payment/privilege → ask).
 * - `alwaysLoad` marks the few core tools loaded upfront; everything else is found via tool search.
 * - `box: true` tools are executed by the box-agent (`tool.exec`) on the bot's display.
 * Descriptions are written for the model: keywords first, short.
 */
export interface ToolDef<S extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  group: ToolGroup | "meta";
  risk: Risk;
  alwaysLoad?: boolean;
  box?: boolean;
  /** Needs the exclusive screen lease (computer use). */
  needsScreen?: boolean;
  description: string;
  input: S;
}

const def = <S extends z.ZodTypeAny>(d: ToolDef<S>) => d;

const Ref = z.object({
  ref: z.string().optional().describe("Element ref from browser_snapshot"),
  selector: z.string().optional().describe("CSS selector, if no ref"),
});

export const TOOLS = [
  // ---- chat ----
  def({
    name: "send_message",
    group: "chat",
    risk: "write",
    alwaysLoad: true,
    description:
      "Reply in the current chat: posts one finished chat message to the person right away. The only way the person sees anything from you – your normal text is a private note. Short (markdown ok), one thought per message; call several times for several messages. replyTo quotes a message (short ref like \"#a1b2\").",
    input: z.object({
      text: z.string().min(1).max(8000).describe("Message text (markdown), short"),
      replyTo: z.string().optional().describe("Message to quote: short ref \"#a1b2\" or full id"),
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
      "Create a new bot (teammate) for the person with name, role, description, instructions and look. Its tool groups are capped to your own.",
    input: z.object({
      name: z.string().min(1).max(40),
      role: z.string().max(60).default(""),
      description: z.string().max(500).default(""),
      instructions: z.string().max(20000).default(""),
      appearance: BotAppearance.partial().optional(),
      harness: z.string().optional(),
      model: z.string().optional(),
      toolGroups: z.array(ToolGroup).optional(),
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

  // ---- browser (box, CDP, parallel tabs) ----
  def({
    name: "browser_open",
    group: "browser",
    risk: "read",
    box: true,
    description: "Open a URL in your browser (own tab, shared logins of your browser profile).",
    input: z.object({ url: z.string() }),
  }),
  def({
    name: "browser_snapshot",
    group: "browser",
    risk: "read",
    box: true,
    description: "Read the current page as text with element refs for clicking/typing.",
    input: z.object({}),
  }),
  def({
    name: "browser_click",
    group: "browser",
    risk: "write",
    box: true,
    description: "Click an element on the page (by ref from browser_snapshot or CSS selector).",
    input: Ref,
  }),
  def({
    name: "browser_type",
    group: "browser",
    risk: "write",
    box: true,
    description: "Type text into a field; submit=true presses Enter. Never type passwords: ask the person to take over the screen.",
    input: Ref.extend({ text: z.string(), submit: z.boolean().default(false) }),
  }),
  def({
    name: "browser_press",
    group: "browser",
    risk: "write",
    box: true,
    description: "Press a key in the page (Enter, Escape, Tab, ArrowDown, …).",
    input: z.object({ key: z.string() }),
  }),
  def({
    name: "browser_screenshot",
    group: "browser",
    risk: "read",
    box: true,
    description: "Screenshot of your current browser tab.",
    input: z.object({ fullPage: z.boolean().default(false) }),
  }),
  def({
    name: "browser_tabs",
    group: "browser",
    risk: "read",
    box: true,
    description: "List open tabs; switch=index focuses a tab.",
    input: z.object({ switch: z.number().int().optional() }),
  }),

  // ---- screen (exclusive lease + computer use) ----
  def({
    name: "screen_request",
    group: "screen",
    risk: "read",
    description: "Request the bot's screen for mouse/keyboard work (computer use). Returns granted, queued or conflict.",
    input: z.object({ reason: z.string(), minutes: z.number().int().min(1).max(60).default(5) }),
  }),
  def({
    name: "screen_release",
    group: "screen",
    risk: "read",
    description: "Release the screen when you are done with computer use.",
    input: z.object({}),
  }),
  def({
    name: "screen_status",
    group: "screen",
    risk: "read",
    description: "Who holds the screen, who waits, extra screens.",
    input: z.object({}),
  }),
  def({
    name: "screen_assign",
    group: "screen",
    risk: "write",
    description: "(Main bot) Give the screen to a waiting task; the current holder is paused.",
    input: z.object({ taskId: z.string() }),
  }),
  def({
    name: "screen_queue",
    group: "screen",
    risk: "write",
    description: "(Main bot) Let a requesting task wait in line for the screen.",
    input: z.object({ taskId: z.string() }),
  }),
  def({
    name: "screen_open_extra",
    group: "screen",
    risk: "write",
    description: "(Main bot) Open an extra temporary screen for a task (copy of your browser profile), if the limit allows.",
    input: z.object({ taskId: z.string() }),
  }),
  def({
    name: "computer_screenshot",
    group: "screen",
    risk: "read",
    box: true,
    needsScreen: true,
    description: "Screenshot of your screen (computer use). Requires holding the screen.",
    input: z.object({}),
  }),
  def({
    name: "computer_click",
    group: "screen",
    risk: "write",
    box: true,
    needsScreen: true,
    description: "Click at x,y on your screen.",
    input: z.object({ x: z.number(), y: z.number(), button: z.enum(["left", "right", "middle"]).default("left"), double: z.boolean().default(false) }),
  }),
  def({
    name: "computer_type",
    group: "screen",
    risk: "write",
    box: true,
    needsScreen: true,
    description: "Type text on your screen. Never type passwords.",
    input: z.object({ text: z.string() }),
  }),
  def({
    name: "computer_key",
    group: "screen",
    risk: "write",
    box: true,
    needsScreen: true,
    description: "Press keys, e.g. 'ctrl+l', 'Return', 'alt+Tab'.",
    input: z.object({ keys: z.string() }),
  }),
  def({
    name: "computer_scroll",
    group: "screen",
    risk: "read",
    box: true,
    needsScreen: true,
    description: "Scroll at x,y by dx,dy.",
    input: z.object({ x: z.number(), y: z.number(), dx: z.number().default(0), dy: z.number().default(3) }),
  }),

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

  // ---- meta (only for harnesses without native tool search) ----
  def({
    name: "tools_search",
    group: "meta",
    risk: "read",
    alwaysLoad: true,
    description: "Find tools by keywords (e.g. 'browser click', 'routine', 'memory'). Returns names, descriptions and JSON input schemas.",
    input: z.object({ query: z.string(), limit: z.number().int().min(1).max(10).default(5) }),
  }),
  def({
    name: "tools_call",
    group: "meta",
    risk: "read",
    alwaysLoad: true,
    description: "Call a tool found with tools_search by name with JSON args.",
    input: z.object({ name: z.string(), args: z.record(z.string(), z.unknown()).default({}) }),
  }),
] as const satisfies readonly ToolDef[];

export type ToolName = (typeof TOOLS)[number]["name"];

export const ALWAYS_ON_GROUPS: readonly ToolGroup[] = ["chat", "tasks", "memory", "extensions"];

export const toolByName = (name: string): ToolDef | undefined => TOOLS.find((t) => t.name === name);
