/** Pure builders for proton CLI argument lists (global flags are added by the runner). */

export interface ListInput {
  folder?: string | undefined;
  unread_only?: boolean | undefined;
  limit?: number | undefined;
  page?: number | undefined;
}

export interface SearchInput extends ListInput {
  query?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  subject?: string | undefined;
  after?: string | undefined;
  before?: string | undefined;
  has_attachments?: boolean | undefined;
}

export interface ComposeInput {
  to?: string[] | undefined;
  cc?: string[] | undefined;
  bcc?: string[] | undefined;
  subject?: string | undefined;
  body?: string | undefined;
  from?: string | undefined;
  reply_to_thread_id?: string | undefined;
  reply_all?: boolean | undefined;
}

export interface EventsInput {
  after?: string | undefined;
  before?: string | undefined;
  calendar?: string | undefined;
  keyword?: string | undefined;
  limit?: number | undefined;
}

export interface CreateEventInput {
  title: string;
  start: string;
  end?: string | undefined;
  duration?: string | undefined;
  all_day?: boolean | undefined;
  location?: string | undefined;
  description?: string | undefined;
  calendar?: string | undefined;
  reminders?: string[] | undefined;
}

const clampLimit = (n: number | undefined, d: number, max: number) => Math.min(Math.max(Math.trunc(n ?? d), 1), max);

function opt(args: string[], flag: string, value: string | undefined) {
  const v = value?.trim();
  if (v) args.push(`${flag}=${v}`);
}

function many(args: string[], flag: string, values: string[] | undefined) {
  for (const v of values ?? []) {
    const t = v.trim();
    if (t) args.push(`${flag}=${t}`);
  }
}

export function listThreadsArgs(input: ListInput): string[] {
  const args = ["mail", "conversations", "list", `--folder=${input.folder?.trim() || "inbox"}`, `--limit=${clampLimit(input.limit, 20, 100)}`];
  if (input.unread_only) args.push("--unread");
  if (input.page && input.page > 0) args.push(`--page=${Math.trunc(input.page)}`);
  return args;
}

export function searchThreadsArgs(input: SearchInput): string[] {
  const args = ["mail", "conversations", "list", `--folder=${input.folder?.trim() || "all"}`, `--limit=${clampLimit(input.limit, 20, 100)}`];
  opt(args, "--keyword", input.query);
  opt(args, "--from", input.from);
  opt(args, "--to", input.to);
  opt(args, "--subject", input.subject);
  opt(args, "--after", input.after);
  opt(args, "--before", input.before);
  if (input.unread_only) args.push("--unread");
  if (input.has_attachments) args.push("--has-attachments");
  if (input.page && input.page > 0) args.push(`--page=${Math.trunc(input.page)}`);
  return args;
}

export function readThreadArgs(threadId: string, stripQuotes = true): string[] {
  const args = ["mail", "conversations", "get"];
  if (stripQuotes) args.push("--strip-quotes");
  return [...args, "--", threadId];
}

/** Recipients, subject and sender of a new message; the body always comes through stdin. */
function composeArgs(args: string[], input: ComposeInput, withSubject: boolean) {
  many(args, "--to", input.to);
  many(args, "--cc", input.cc);
  many(args, "--bcc", input.bcc);
  if (withSubject) opt(args, "--subject", input.subject);
  opt(args, "--from", input.from);
  args.push("--body=-");
}

/** A draft: a reply saved into a thread, or a new message. Never sends. */
export function draftArgs(input: ComposeInput): string[] {
  if (input.reply_to_thread_id) {
    const args = ["mail", "conversations", "reply", "--draft"];
    if (input.reply_all) args.push("--everyone");
    composeArgs(args, input, false);
    return [...args, "--", input.reply_to_thread_id];
  }
  const args = ["mail", "drafts", "create"];
  composeArgs(args, input, true);
  return args;
}

/** Send an existing draft, a reply into a thread, or a new message. */
export function sendArgs(input: ComposeInput & { draft_id?: string | undefined }): string[] {
  if (input.draft_id) return ["mail", "drafts", "send", "--", input.draft_id];
  if (input.reply_to_thread_id) {
    const args = ["mail", "conversations", "reply"];
    if (input.reply_all) args.push("--everyone");
    composeArgs(args, input, false);
    return [...args, "--", input.reply_to_thread_id];
  }
  const args = ["mail", "messages", "send"];
  composeArgs(args, input, true);
  return args;
}

export function moveArgs(threadIds: string[], folder: string): string[] {
  return ["mail", "conversations", "move", `--into=${folder.trim()}`, "--", ...threadIds];
}

export function markArgs(threadIds: string[], read: boolean): string[] {
  return ["mail", "conversations", "mark", read ? "read" : "unread", "--", ...threadIds];
}

export const foldersArgs = (): string[] => ["mail", "settings", "folders", "list", "--limit=0"];
export const labelsArgs = (): string[] => ["mail", "settings", "labels", "list", "--limit=0"];

/** YYYY-MM-DD of a date in the local zone (TZ). */
export function isoDay(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TZ || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return parts;
}

export function eventsArgs(input: EventsInput, now = new Date()): string[] {
  const after = input.after?.trim() || isoDay(now);
  const before = input.before?.trim() || isoDay(new Date(now.getTime() + 7 * 86_400_000));
  const args = ["calendar", "events", "list", `--after=${after}`, `--before=${before}`, `--limit=${clampLimit(input.limit, 50, 200)}`];
  opt(args, "--calendar", input.calendar);
  opt(args, "--keyword", input.keyword);
  return args;
}

export function createEventArgs(input: CreateEventInput): string[] {
  const args = ["calendar", "events", "create", `--title=${input.title.trim()}`, `--start=${input.start.trim()}`];
  opt(args, "--end", input.end);
  if (!input.end) opt(args, "--duration", input.duration);
  if (input.all_day) args.push("--all-day");
  opt(args, "--location", input.location);
  opt(args, "--description", input.description);
  opt(args, "--calendar", input.calendar);
  many(args, "--remind", input.reminders);
  return args;
}

export function contactsArgs(query: string | undefined, limit: number | undefined): string[] {
  const args = ["contacts", "list", `--limit=${clampLimit(limit, 20, 100)}`];
  opt(args, "--keyword", query);
  return args;
}

export const accountArgs = (): string[] => ["account", "get"];
