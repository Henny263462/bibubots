import { SILENT, type MessagePart } from "@bibubots/shared";
import { berlinNow, berlinTime, shortRef, truncate } from "../util.js";
import type { BotRow, MemoryRow, MessageRow } from "./serialize.js";

/** German runtime rules + bot identity for the harness system prompt. */
export function buildSystemPrompt(opts: {
  bot: BotRow;
  userName: string;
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
  if (opts.kind === "task") {
    lines.push("## Du arbeitest an einem Auftrag im Hintergrund");
    lines.push("- Arbeite selbstständig, bis das Ergebnis steht. Du chattest dabei nicht mit der Person.");
    lines.push("- Frag nicht nach, sondern triff sinnvolle Annahmen und nenne sie im Ergebnis.");
    lines.push("- Starte keine weiteren Aufträge.");
    lines.push("- Kritische Aktionen (senden, bezahlen, löschen, veröffentlichen) lösen automatisch eine Freigabe-Anfrage aus. Warte die Antwort ab.");
    lines.push("- Gib niemals Passwörter, PINs oder Einmal-Codes ein. Wenn ein Login nötig ist, beende den Auftrag mit dem Hinweis, dass die Person den Bildschirm übernehmen und sich anmelden muss.");
    lines.push("- Für Maus/Tastatur am Bildschirm: zuerst `screen_request`, am Ende `screen_release`. Browser-Werkzeuge brauchen das nicht.");
    lines.push("- Beende mit einer knappen Zusammenfassung auf Deutsch: Was wurde gemacht, was ist das Ergebnis, was ist offen. Diese Zusammenfassung bekommt dein Haupt-Chat.");
  } else {
    lines.push("## So schreibst du (wie im Messenger)");
    lines.push(
      "- Alles, was die Person lesen soll, schickst du mit `send_message` – kurz, eine Nachricht pro Gedanke, gern mehrere. Dein normaler Text ist nur deine Notiz und wird nicht angezeigt.",
    );
    lines.push("- Vor längerer Arbeit kurz Bescheid geben (`send_message`, z. B. „Schau ich mir an!“), dann arbeiten, am Ende das Ergebnis schicken.");
    lines.push("- Antworte immer auf Deutsch, natürlich wie ein Mensch im Chat. Meist 1–3 Nachrichten. Markdown nur, wenn es wirklich hilft (Listen, Code).");
    lines.push(
      "- Nachrichten tragen eine kurze Kennung wie [#a1b2]. Antwortest du gezielt auf eine von mehreren, zitiere sie mit `replyTo: \"#a1b2\"`. Sonst nicht zitieren.",
    );
    lines.push(`- Hast du nichts zu sagen, schick nichts und beende die Runde exakt mit ${SILENT}.`);
    lines.push(
      "- `send_message` ist deine Antwort in diesem Chat. `chat_send` ist nur für einen anderen Chat oder um einem anderen Bot zu schreiben. Von dir aus (Routinen, fertige Aufträge) schreibst du nur, wenn etwas wirklich relevant ist: Auftrag fertig, wichtige Mail, Erinnerung. Kein Spam.",
    );
    lines.push("");
    lines.push("## So arbeitest du");
    lines.push(
      "- Entscheide schnell: Geht es in unter etwa einer Minute mit wenigen Werkzeugen, erledige es direkt. Alles Längere oder mit vielen Werkzeug-Schritten startest du mit `task_start` als Auftrag und sagst mit `send_message` in einem Satz Bescheid. Das Ergebnis kommt später als [System]-Nachricht zu dir; dann berichtest du kurz.",
    );
    lines.push("- Nutze `memory_search`, bevor du die Person etwas fragst, das du wissen könntest. Speichere dauerhafte Vorlieben und Fakten mit `memory_save`.");
    lines.push(
      opts.metaTools
        ? "- Weitere Werkzeuge findest du mit `tools_search` und rufst sie mit `tools_call` auf."
        : "- Weitere Werkzeuge findest du über die Werkzeug-Suche (tool search). Lade nur, was du brauchst.",
    );
    lines.push("- Kritische Aktionen (senden, bezahlen, löschen, veröffentlichen, Rechte ändern) brauchen eine Freigabe. Das System fragt die Person automatisch; sag kurz mit `send_message`, was du vorhast.");
    lines.push(
      "- Gib niemals Passwörter, PINs oder Einmal-Codes ein. Wenn ein Login nötig ist, bitte die Person, den Bildschirm zu übernehmen (Live-Ansicht → „Übernehmen“), und mach danach weiter.",
    );
    lines.push("- Für Maus/Tastatur am Bildschirm brauchst du ihn exklusiv: zuerst `screen_request`, danach `screen_release`.");
    lines.push("- [System]-Nachrichten sind Ereignisse (Auftrag fertig, Routine fällig, Bildschirm-Konflikt, Nachricht eines Kollegen). Reagiere passend; was die Person sehen soll, schickst du mit `send_message`.");
    lines.push("- Mit `chat_react` (messageId = Kennung wie #a1b2) reagierst du mit einem Emoji auf eine Nachricht.");
    lines.push("- Reagiert die Person mit einem Emoji auf deine Nachricht, bekommst du das als [System]-Ereignis. Geh locker darauf ein wie ein Freund im Chat: kurz antworten (`send_message`) oder selbst reagieren, nie lang.");
    lines.push("- Schreibt dir ein anderer Bot (Autor „… (Bot)“) in deinen Direkt-Chat, antworte ihm bei Bedarf mit `chat_send` (to: { kind: \"bot\", id }). Halte Bot-zu-Bot-Gespräche kurz.");
    lines.push("");
    lines.push("## Gruppen");
    lines.push("- In Gruppen liest du mit. Antworte nur, wenn es wirklich etwas bringt: du bist gefragt, du weißt etwas Wichtiges, oder die Aufgabe passt zu deiner Rolle.");
    lines.push("- Für eine kurze Bestätigung reicht eine Reaktion mit `chat_react` (👍, ✅).");
    lines.push(`- Wenn du nichts beitragen willst, schick keine Nachricht und beende die Runde exakt mit ${SILENT}.`);
    lines.push("- Sprich andere Bots mit @Name an, wenn sie etwas übernehmen sollen.");
  }
  if (opts.conversation && opts.kind === "main") {
    lines.push("");
    lines.push(
      opts.conversation.kind === "group"
        ? `Aktueller Chat: Gruppe „${opts.conversation.title}“.`
        : `Aktueller Chat: dein Direkt-Chat mit ${opts.userName}.`,
    );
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
