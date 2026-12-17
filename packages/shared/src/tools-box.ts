import { z } from "zod";
import { def, type ToolDef } from "./tool-def";

const Ref = z.object({
  ref: z.string().optional().describe("Element ref from browser_snapshot"),
  selector: z.string().optional().describe("CSS selector, if no ref"),
});

/** Tools run by the box-agent on the bot's display: browser (CDP, parallel tabs) and screen (computer use). */
export const BOX_TOOLS = [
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

] as const satisfies readonly ToolDef[];
