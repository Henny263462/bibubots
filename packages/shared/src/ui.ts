import { z } from "zod";

/**
 * Interactive message UI ("Karten"): a small, fixed component library bots compose into messages
 * with the `send_ui` tool. Clients render every block with their own native components, so the look
 * stays consistent. Two levels only: top-level blocks; `card` and `columns` hold leaf blocks.
 * Interactive leaves (`buttons`, `form`, list/email items with `action`) report back through
 * POST /api/messages/:id/ui-action; the choice reaches the bot as a silent system note (no chat message).
 */

const Id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/, "Nur Buchstaben, Ziffern, _ . : -");
const Short = z.string().max(200);
const Tone = z.enum(["default", "muted", "success", "warning", "danger", "info"]);
export type UiTone = z.infer<typeof Tone>;

/** Icon names the clients know (lucide-like); unknown names fall back to a dot. */
export const UI_ICONS = [
  "mail",
  "calendar",
  "clock",
  "user",
  "users",
  "phone",
  "map-pin",
  "building",
  "file",
  "link",
  "check",
  "alert",
  "info",
  "star",
  "flag",
  "tag",
  "euro",
  "chart",
  "trending-up",
  "trending-down",
  "package",
  "plane",
  "car",
  "home",
  "sparkles",
] as const;
export const UiIcon = z.enum(UI_ICONS);
export type UiIcon = z.infer<typeof UiIcon>;

export const UiWeatherCondition = z.enum(["clear", "clear-night", "partly-cloudy", "cloudy", "fog", "drizzle", "rain", "thunder", "snow", "sleet", "wind"]);
export type UiWeatherCondition = z.infer<typeof UiWeatherCondition>;

const Action = z.object({
  id: Id.describe("Action id you get back when the person taps"),
  label: z.string().min(1).max(40),
});

export const UiButton = Action.extend({
  style: z.enum(["primary", "secondary", "danger"]).default("secondary"),
  icon: UiIcon.optional(),
});
export type UiButton = z.infer<typeof UiButton>;

export const UiField = z.object({
  name: Id.describe("Key in the submitted values"),
  label: z.string().min(1).max(80),
  kind: z.enum(["text", "textarea", "number", "date", "time", "select", "choice", "multi", "toggle", "slider"]).default("text"),
  placeholder: Short.optional(),
  /** select / choice (single) / multi (several) */
  options: z.array(z.object({ value: z.string().max(100), label: z.string().max(100) })).max(20).optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  required: z.boolean().default(false),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().max(12).optional(),
});
export type UiField = z.infer<typeof UiField>;

/** Leaf blocks (allowed everywhere). */
const leaves = [
  z.object({
    type: z.literal("text"),
    text: z.string().min(1).max(4000).describe("Markdown"),
    tone: Tone.default("default"),
    size: z.enum(["sm", "md", "lg"]).default("md"),
  }),
  z.object({ type: z.literal("heading"), text: z.string().min(1).max(120), subtitle: Short.optional(), icon: UiIcon.optional() }),
  z.object({ type: z.literal("divider") }),
  z.object({
    type: z.literal("badges"),
    items: z.array(z.object({ label: z.string().min(1).max(40), tone: Tone.default("default") })).min(1).max(12),
  }),
  z.object({
    type: z.literal("kv"),
    items: z.array(z.object({ label: z.string().min(1).max(60), value: z.string().max(300), icon: UiIcon.optional() })).min(1).max(20),
  }),
  z.object({
    type: z.literal("stat"),
    label: z.string().min(1).max(60),
    value: z.string().min(1).max(40),
    delta: z.string().max(20).optional().describe('e.g. "+12 %"'),
    trend: z.enum(["up", "down", "flat"]).optional(),
    hint: Short.optional(),
  }),
  z.object({
    type: z.literal("progress"),
    label: z.string().max(80).optional(),
    value: z.number().min(0).max(100).describe("Percent"),
    hint: Short.optional(),
    tone: Tone.default("default"),
  }),
  z.object({
    type: z.literal("list"),
    items: z
      .array(
        z.object({
          title: z.string().min(1).max(160),
          subtitle: z.string().max(300).optional(),
          meta: z.string().max(40).optional().describe("Right side, e.g. time or amount"),
          icon: UiIcon.optional(),
          done: z.boolean().optional().describe("Checklist look"),
          action: Action.optional(),
        }),
      )
      .min(1)
      .max(30),
  }),
  z.object({
    type: z.literal("table"),
    columns: z.array(z.string().max(60)).min(1).max(8),
    rows: z.array(z.array(z.union([z.string().max(200), z.number()])).max(8)).max(50),
    align: z.array(z.enum(["left", "right", "center"])).max(8).optional(),
  }),
  z.object({
    type: z.literal("chart"),
    kind: z.enum(["bar", "line", "area", "pie", "donut"]),
    title: z.string().max(120).optional(),
    labels: z.array(z.string().max(40)).min(1).max(48).describe("X axis / slice names"),
    series: z
      .array(z.object({ name: z.string().max(60), values: z.array(z.number()).min(1).max(48) }))
      .min(1)
      .max(6)
      .describe("pie/donut: one series"),
    unit: z.string().max(12).optional(),
    stacked: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("contact"),
    name: z.string().min(1).max(100),
    title: z.string().max(100).optional().describe("Job title"),
    company: z.string().max(100).optional(),
    email: z.string().max(200).optional(),
    phone: z.string().max(60).optional(),
    address: z.string().max(300).optional(),
    note: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal("weather"),
    location: z.string().min(1).max(100),
    condition: UiWeatherCondition,
    temperature: z.number(),
    unit: z.enum(["C", "F"]).default("C"),
    summary: z.string().max(100).optional().describe('German, e.g. "Leichter Regen"'),
    high: z.number().optional(),
    low: z.number().optional(),
    feelsLike: z.number().optional(),
    humidity: z.number().min(0).max(100).optional(),
    windKmh: z.number().min(0).optional(),
    forecast: z
      .array(z.object({ label: z.string().max(20), condition: UiWeatherCondition, high: z.number(), low: z.number() }))
      .max(7)
      .optional(),
  }),
  z.object({
    type: z.literal("event"),
    title: z.string().min(1).max(160),
    start: z.string().describe("ISO date-time or date"),
    end: z.string().optional(),
    allDay: z.boolean().default(false),
    location: z.string().max(200).optional(),
    attendees: z.array(z.string().max(100)).max(30).optional(),
    note: z.string().max(500).optional(),
    status: z.enum(["confirmed", "tentative", "cancelled"]).optional(),
  }),
  z.object({
    type: z.literal("emails"),
    items: z
      .array(
        z.object({
          from: z.string().min(1).max(120),
          subject: z.string().max(200),
          snippet: z.string().max(400).optional(),
          date: z.string().max(40).optional().describe("Short, e.g. \"09:41\" or \"gestern\""),
          unread: z.boolean().default(false),
          important: z.boolean().default(false),
          attachments: z.number().int().min(0).optional(),
          action: Action.optional(),
        }),
      )
      .min(1)
      .max(25),
  }),
  z.object({ type: z.literal("link"), label: z.string().min(1).max(120), url: z.string().url().max(2000), description: Short.optional() }),
  z.object({
    type: z.literal("image"),
    src: z.string().max(2000).describe("https URL or an attachment id (att_…) from this chat"),
    alt: Short.optional(),
    caption: Short.optional(),
  }),
  z.object({ type: z.literal("buttons"), items: z.array(UiButton).min(1).max(6) }),
  z.object({
    type: z.literal("form"),
    id: Id,
    fields: z.array(UiField).min(1).max(12),
    submitLabel: z.string().max(40).default("Senden"),
  }),
] as const;

export const UiLeaf = z.discriminatedUnion("type", leaves);
export type UiLeaf = z.infer<typeof UiLeaf>;

export const UiBlock = z.discriminatedUnion("type", [
  ...leaves,
  z.object({
    type: z.literal("card"),
    title: z.string().max(120).optional(),
    subtitle: Short.optional(),
    icon: UiIcon.optional(),
    children: z.array(UiLeaf).min(1).max(20),
  }),
  z.object({
    type: z.literal("columns"),
    children: z.array(UiLeaf).min(2).max(4).describe("Side by side on wide screens, stacked on phones"),
  }),
]);
export type UiBlock = z.infer<typeof UiBlock>;

export const UiValue = z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(200)).max(20)]);
export type UiValue = z.infer<typeof UiValue>;

/** What the person chose; stored on the part so the card shows the answer and locks. */
export const UiResponse = z.object({
  action: z.string(),
  label: z.string(),
  values: z.record(z.string(), UiValue).optional(),
  at: z.string(),
});
export type UiResponse = z.infer<typeof UiResponse>;

export const UiPart = z.object({
  type: z.literal("ui"),
  blocks: z.array(UiBlock).min(1).max(20),
  /** Answered once: the card locks and shows the choice. Not set on live cards. */
  response: UiResponse.optional(),
  /** Live card: stays interactive, every tap goes to the bot, who updates the card (update_ui). */
  live: z.boolean().optional(),
  /** Latest tap on a live card (the card shows that the bot is on it until `updatedAt` passes it). */
  last: UiResponse.optional(),
  /** Set when the bot changed the card after sending it. */
  updatedAt: z.string().optional(),
});
export type UiPart = z.infer<typeof UiPart>;

/**
 * Compact catalog for the model (the tool schema keeps `blocks` loose; core validates with UiBlock
 * and returns exact errors). `?` = optional.
 */
export const UI_CATALOG = `Blocks (JSON objects with "type"):
- text {text(markdown), tone?: default|muted|success|warning|danger|info, size?: sm|md|lg}
- heading {text, subtitle?, icon?}
- divider {}
- badges {items:[{label, tone?}]}
- kv {items:[{label, value, icon?}]}  key facts
- stat {label, value, delta?, trend?: up|down|flat, hint?}
- progress {value 0-100, label?, hint?, tone?}
- list {items:[{title, subtitle?, meta?, icon?, done?, action?:{id,label}}]}  checklists, results
- table {columns:[..], rows:[[..]], align?:[left|right|center]}
- chart {kind: bar|line|area|pie|donut, labels:[..], series:[{name, values:[..]}], title?, unit?, stacked?}
- contact {name, title?, company?, email?, phone?, address?, note?}
- weather {location, condition, temperature, unit?: C|F, summary?, high?, low?, feelsLike?, humidity?, windKmh?, forecast?:[{label, condition, high, low}]}
  condition: ${UiWeatherCondition.options.join("|")}
- event {title, start(ISO), end?, allDay?, location?, attendees?:[..], note?, status?: confirmed|tentative|cancelled}
- emails {items:[{from, subject, snippet?, date?, unread?, important?, attachments?, action?:{id,label}}]}
- link {label, url, description?}
- image {src: https URL or att_… id, alt?, caption?}
- buttons {items:[{id, label, style?: primary|secondary|danger, icon?}]}
- form {id, fields:[{name, label, kind?: text|textarea|number|date|time|select|choice|multi|toggle|slider, placeholder?, options?:[{value,label}], default?, required?, min?, max?, step?, unit?}], submitLabel?}
Containers (top level only, hold the blocks above): card {title?, subtitle?, icon?, children:[..]}, columns {children:[2-4 blocks]}
icon: ${UI_ICONS.join("|")}
ids: letters, digits, _ . : -`;

/** All interactive actions of a card (button ids, form ids, list/email item actions) → label. */
export function uiActions(blocks: UiBlock[]): Map<string, { label: string; form?: UiField[] }> {
  const out = new Map<string, { label: string; form?: UiField[] }>();
  const visit = (b: UiLeaf) => {
    if (b.type === "buttons") {
      for (const it of b.items) out.set(it.id, { label: it.label });
    } else if (b.type === "form") {
      out.set(b.id, { label: b.submitLabel, form: b.fields });
    } else if (b.type === "list" || b.type === "emails") {
      for (const it of b.items) if (it.action) out.set(it.action.id, { label: it.action.label });
    }
  };
  for (const b of blocks) {
    if (b.type === "card" || b.type === "columns") b.children.forEach(visit);
    else visit(b);
  }
  return out;
}

/** Plain-text rendering of a card for previews and prompts. */
export function uiText(blocks: UiBlock[]): string {
  const lines: string[] = [];
  const leaf = (b: UiLeaf) => {
    switch (b.type) {
      case "text":
      case "heading":
        lines.push(b.text);
        break;
      case "kv":
        for (const i of b.items) lines.push(`${i.label}: ${i.value}`);
        break;
      case "stat":
        lines.push(`${b.label}: ${b.value}${b.delta ? ` (${b.delta})` : ""}`);
        break;
      case "list":
        for (const i of b.items) lines.push(`- ${i.title}${i.meta ? ` (${i.meta})` : ""}`);
        break;
      case "emails":
        for (const i of b.items) lines.push(`- ${i.from}: ${i.subject}`);
        break;
      case "contact":
        lines.push(`Kontakt: ${b.name}${b.company ? `, ${b.company}` : ""}`);
        break;
      case "weather":
        lines.push(`Wetter ${b.location}: ${b.temperature}°${b.unit}`);
        break;
      case "event":
        lines.push(`Termin: ${b.title} (${b.start})`);
        break;
      case "chart":
        lines.push(`Diagramm${b.title ? `: ${b.title}` : ""}`);
        break;
      case "table":
        lines.push(`Tabelle (${b.rows.length} Zeilen)`);
        break;
      case "buttons":
        lines.push(`[${b.items.map((i) => i.label).join("] [")}]`);
        break;
      case "form":
        lines.push(`Formular: ${b.fields.map((f) => f.label).join(", ")}`);
        break;
      case "link":
        lines.push(`${b.label}: ${b.url}`);
        break;
      default:
        break;
    }
  };
  for (const b of blocks) {
    if (b.type === "card") {
      if (b.title) lines.push(b.title);
      b.children.forEach(leaf);
    } else if (b.type === "columns") b.children.forEach(leaf);
    else leaf(b);
  }
  return lines.join("\n");
}
