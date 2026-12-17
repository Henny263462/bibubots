import { uiText, type MessagePart } from "@bibubots/shared";
import { berlinNow, berlinTime, shortRef, truncate } from "../util.js";
import { mainRules, taskRules } from "./prompt-rules.js";
import type { BotRow, MemoryRow, MessageRow } from "./serialize.js";

/** German runtime rules + bot identity for the harness system prompt. */
export function buildSystemPrompt(opts: {
  bot: BotRow;
  userName: string;
  /** What the person wrote about themselves (settings → Profil). */
  about?: string;
  /** Connected extensions: name + tool prefix. */
  extensions?: { name: string; prefix: string; accounts: string[] }[];
  colleagues: BotRow[];
  memories: MemoryRow[];
  kind: "main" | "task";
  metaTools: boolean;
  conversation?: { kind: string; title: string } | null;
  now?: Date;
}): string {
  const { bot } = opts;
  const lines: string[] = [];
  lines.push("# BibuBots – Regeln für dich");
  lines.push(
    `Du bist „${bot.name}“${bot.role ? ` (${bot.role})` : ""}, ein Bot im persönlichen BibuBots-Team von ${opts.userName}.`,
  );
  lines.push(`Jetzt ist ${berlinNow(opts.now)} (Zeitzone Europe/Berlin).`);
  lines.push("");
  lines.push(...(opts.kind === "task" ? taskRules() : mainRules({ metaTools: opts.metaTools })));
  if (opts.conversation && opts.kind === "main") {
    lines.push("");
    lines.push(
      opts.conversation.kind === "group"
        ? `Aktueller Chat: Gruppe „${opts.conversation.title}“.`
        : `Aktueller Chat: dein Direkt-Chat mit ${opts.userName}.`,
    );
  }
  if (opts.about?.trim()) {
    lines.push("");
    lines.push(`## Über ${opts.userName} (von der Person selbst)`);
    lines.push(opts.about.trim());
  }
  if (opts.extensions?.length) {
    lines.push("");
    lines.push("## Verbundene Dienste");
    for (const e of opts.extensions) {
      lines.push(`- ${e.name}: Werkzeuge \`${e.prefix}__…\`${e.accounts.length > 1 ? ` (Konten: ${e.accounts.join(", ")}; wähle mit \`_account\`)` : ""}`);
    }
  }
  const team = opts.colleagues.filter((c) => c.id !== bot.id);
  if (team.length) {
    lines.push("");
    lines.push("## Dein Team (andere Bots derselben Person)");
    for (const c of team) {
      lines.push(`- ${c.name}${c.role ? ` (${c.role})` : ""} – ${truncate(c.description || "keine Beschreibung", 160)} – id ${c.id}`);
    }
    lines.push("Mit `chat_send` (to: { kind: \"bot\", id }) schreibst du einem Kollegen direkt.");
  }
  if (opts.memories.length) {
    lines.push("");
    lines.push("## Gedächtnis (Auszug, mehr mit memory_search)");
    for (const m of opts.memories) {
      lines.push(`- ${truncate(m.content.replace(/\s+/g, " "), 300)}${m.botId ? "" : " (gemeinsam)"}`);
    }
  }
  if (bot.instructions.trim()) {
    lines.push("");
    lines.push("## Deine Anweisungen");
    lines.push(bot.instructions.trim());
  }
  return lines.join("\n");
}

/** One-line rendering of message parts for prompts (tool outputs shortened). */
export function renderParts(parts: MessagePart[], toolOutputMax = 300): string {
  const out: string[] = [];
  for (const p of parts) {
    switch (p.type) {
      case "text":
        if (p.text.trim()) out.push(p.text.trim());
        break;
      case "attachment":
        out.push(`[Anhang: ${p.name} (${p.mime})]`);
        break;
      case "tool":
        out.push(`[Werkzeug ${p.tool}: ${p.title}${p.output ? ` → ${truncate(p.output.replace(/\s+/g, " "), toolOutputMax)}` : ""}]`);
        break;
      case "ui":
        out.push(`[${p.live ? "Live-Karte" : "Karte"}: ${truncate(uiText(p.blocks).replace(/\n/g, " · "), 400)}${p.response ? ` → beantwortet: ${p.response.label}` : ""}]`);
        break;
      case "task":
        out.push(`[Auftrag ${p.taskId}]`);
        break;
      case "approval":
        out.push(`[Freigabe ${p.approvalId}]`);
        break;
      case "notice":
        out.push(`[Hinweis: ${p.text}]`);
        break;
      case "thinking":
        break;
    }
  }
  return out.join(" ");
}

export interface NamedMessage {
  row: MessageRow;
  authorName: string;
}

export function formatMessageLine(m: NamedMessage, toolOutputMax = 300): string {
  const quote = m.row.replyToId ? ` (Antwort auf ${shortRef(m.row.replyToId)})` : "";
  return `[${shortRef(m.row.id)} · ${berlinTime(m.row.createdAt)}] ${m.authorName}${quote}: ${renderParts(m.row.parts as MessagePart[], toolOutputMax)}`;
}

/** Context pack for a fresh harness session (spec §5.4). */
export function buildContextPack(opts: {
  summary: string | null;
  history: NamedMessage[];
  memories: MemoryRow[];
  files: string[];
}): string {
  const lines: string[] = ["# Kontext aus früheren Gesprächen (Harness-Wechsel oder neue Sitzung)"];
  lines.push("");
  lines.push("## Zusammenfassung");
  lines.push(opts.summary?.trim() || "Noch keine Zusammenfassung.");
  if (opts.history.length) {
    lines.push("");
    lines.push("## Letzte Nachrichten");
    for (const m of opts.history) lines.push(formatMessageLine(m, 200));
  }
  if (opts.memories.length) {
    lines.push("");
    lines.push("## Gedächtnis");
    for (const m of opts.memories) lines.push(`- ${truncate(m.content.replace(/\s+/g, " "), 300)}`);
  }
  if (opts.files.length) {
    lines.push("");
    lines.push("## Dateien in deinem Ordner");
    for (const f of opts.files.slice(0, 50)) lines.push(`- ${f}`);
  }
  return lines.join("\n");
}
