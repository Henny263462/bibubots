/**
 * Which bots wake up for a new message (spec §2 "Gruppen: Wann wird ein Bot geweckt?"). Pure.
 *
 * Direct chat: the chat's bot (unless it wrote the message itself).
 * Group: bots that are @mentioned, whose message is replied to, or all bots when wakeMode = "all".
 * Loop protection for bot-authored messages: at most N bot messages per minute and at most M
 * consecutive bot messages without a human; after that nobody wakes until a human writes.
 */

export interface WakeBot {
  id: string;
  name: string;
}

export interface WakeInput {
  kind: "direct" | "group";
  wakeMode: "mention" | "all";
  directBotId: string | null;
  bots: WakeBot[];
  author: { kind: "user" | "bot" | "system"; id: string | null };
  text: string;
  mentions: string[];
  replyToAuthor: { kind: string; id: string | null } | null;
  /** Number of bot messages in this conversation during the last 60 s (including this one if from a bot). */
  botMessagesLastMinute: number;
  /** Bot messages since the last human message (including this one if from a bot). */
  consecutiveBotMessages: number;
  limits: { perMinute: number; maxConsecutive: number };
}

export interface WakeResult {
  botIds: string[];
  blocked: "rate" | "consecutive" | null;
}

const ALL_WORDS = ["alle", "all", "everyone", "team"];

/** Bot ids mentioned as `@Name` in free text (case-insensitive, names may contain spaces). */
export function mentionedInText(text: string, bots: WakeBot[]): string[] {
  const lower = text.toLowerCase();
  const out: string[] = [];
  for (const b of bots) {
    const needle = `@${b.name.toLowerCase()}`;
    let idx = lower.indexOf(needle);
    while (idx !== -1) {
      const after = lower.charAt(idx + needle.length);
      if (!after || !/[\p{L}\p{N}_]/u.test(after)) {
        out.push(b.id);
        break;
      }
      idx = lower.indexOf(needle, idx + 1);
    }
  }
  return out;
}

function mentionsAll(text: string): boolean {
  const lower = text.toLowerCase();
  return ALL_WORDS.some((w) => new RegExp(`(^|\\s)@${w}(?![\\p{L}\\p{N}_])`, "u").test(lower));
}

export function decideWake(input: WakeInput): WakeResult {
  const fromBot = input.author.kind === "bot";
  if (fromBot) {
    if (input.botMessagesLastMinute >= input.limits.perMinute) return { botIds: [], blocked: "rate" };
    if (input.consecutiveBotMessages >= input.limits.maxConsecutive) return { botIds: [], blocked: "consecutive" };
  }
  const notAuthor = (id: string) => !(fromBot && input.author.id === id);
  if (input.kind === "direct") {
    const id = input.directBotId;
    return { botIds: id && notAuthor(id) && input.bots.some((b) => b.id === id) ? [id] : [], blocked: null };
  }
  const memberIds = new Set(input.bots.map((b) => b.id));
  const wake = new Set<string>();
  if (input.wakeMode === "all" || mentionsAll(input.text)) {
    for (const b of input.bots) wake.add(b.id);
  } else {
    for (const id of input.mentions) if (memberIds.has(id)) wake.add(id);
    for (const id of mentionedInText(input.text, input.bots)) wake.add(id);
    if (input.replyToAuthor?.kind === "bot" && input.replyToAuthor.id && memberIds.has(input.replyToAuthor.id)) {
      wake.add(input.replyToAuthor.id);
    }
  }
  return { botIds: [...wake].filter(notAuthor), blocked: null };
}
