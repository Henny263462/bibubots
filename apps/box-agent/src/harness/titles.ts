import type { Risk } from "@bibubots/shared";
import { MCP_SERVER_NAME } from "@bibubots/shared";

/** Short German titles for tool steps and approval summaries. Pure functions (tested). */

const str = (v: unknown): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));

export function truncate(s: string, max = 80): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

export function baseName(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

function host(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return truncate(url, 60);
  }
}

const BIBU_TITLES: Record<string, (i: Record<string, unknown>) => string> = {
  chat_react: (i) => `Reagiert mit ${str(i.emoji)}`,
  chat_send: () => "Sendet Nachricht",
  chat_history: () => "Liest Chatverlauf",
  bots_list: () => "Listet Bots",
  bots_create: (i) => `Erstellt Bot ${str(i.name)}`.trim(),
  bots_update_self: () => "Ändert eigenes Profil",
  bots_update_instructions: () => "Schlägt neue Anweisungen vor",
  task_options: () => "Prüft Auftragsoptionen",
  task_start: (i) => (i.title ? `Startet Auftrag „${truncate(str(i.title), 50)}“` : "Startet Auftrag"),
  task_status: () => "Prüft Auftrag",
  task_list: () => "Listet Aufträge",
  task_message: () => "Schickt Nachricht an Auftrag",
  task_cancel: () => "Bricht Auftrag ab",
  memory_search: (i) => (i.query ? `Durchsucht Gedächtnis nach „${truncate(str(i.query), 40)}“` : "Durchsucht Gedächtnis"),
  memory_save: () => "Merkt sich etwas",
  memory_delete: () => "Löscht Erinnerung",
  routine_list: () => "Listet Routinen",
  routine_create: (i) => (i.name ? `Legt Routine „${truncate(str(i.name), 40)}“ an` : "Legt Routine an"),
  routine_update: () => "Ändert Routine",
  routine_delete: () => "Löscht Routine",
  skill_list: () => "Listet Skills",
  skill_save: (i) => `Speichert Skill ${str(i.name)}`.trim(),
  skill_delete: (i) => `Löscht Skill ${str(i.name)}`.trim(),
  browser_open: (i) => `Öffnet ${host(str(i.url))}`,
  browser_snapshot: () => "Liest Webseite",
  browser_click: () => "Klickt im Browser",
  browser_type: () => "Tippt im Browser",
  browser_press: (i) => `Drückt ${str(i.key)}`.trim(),
  browser_screenshot: () => "Macht Screenshot vom Browser",
  browser_tabs: () => "Prüft Browser-Tabs",
  screen_request: () => "Fordert Bildschirm an",
  screen_release: () => "Gibt Bildschirm frei",
  screen_status: () => "Prüft Bildschirm",
  screen_assign: () => "Vergibt Bildschirm",
  screen_queue: () => "Reiht Auftrag ein",
  screen_open_extra: () => "Öffnet Zusatzbildschirm",
  computer_screenshot: () => "Schaut auf den Bildschirm",
  computer_click: () => "Klickt auf dem Bildschirm",
  computer_type: () => "Tippt auf dem Bildschirm",
  computer_key: (i) => `Drückt ${str(i.keys)}`.trim(),
  computer_scroll: () => "Scrollt",
  web_search: (i) => (i.query ? `Sucht im Web: ${truncate(str(i.query), 50)}` : "Sucht im Web"),
  web_scrape: (i) => `Liest Webseite ${host(str(i.url))}`,
  notify_user: () => "Sendet Benachrichtigung",
  tools_search: (i) => (i.query ? `Sucht Werkzeuge: ${truncate(str(i.query), 40)}` : "Sucht Werkzeuge"),
  tools_call: (i) => (i.name && BIBU_TITLES[str(i.name)] ? BIBU_TITLES[str(i.name)]!((i.args as Record<string, unknown>) ?? {}) : `Nutzt Werkzeug ${str(i.name)}`),
};

/** Split `mcp__server__tool` into parts. */
export function parseMcpName(tool: string): { server: string; tool: string } | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  return m ? { server: m[1]!, tool: m[2]! } : null;
}

/** German one-line title for a tool step. Works for Claude, Codex and ACP tool names. */
export function toolTitle(tool: string, rawInput: unknown): string {
  const i = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const file = str(i.file_path ?? i.path ?? i.notebook_path);
  const mcp = parseMcpName(tool);
  if (mcp) {
    if (mcp.server === MCP_SERVER_NAME) return BIBU_TITLES[mcp.tool]?.(i) ?? `Nutzt Werkzeug ${mcp.tool}`;
    return `Nutzt ${mcp.server}: ${mcp.tool}`;
  }
  if (BIBU_TITLES[tool]) return BIBU_TITLES[tool]!(i);
  switch (tool) {
    case "Read":
      return file ? `Liest Datei ${baseName(file)}` : "Liest Datei";
    case "Write":
      return file ? `Schreibt Datei ${baseName(file)}` : "Schreibt Datei";
    case "Edit":
    case "MultiEdit":
      return file ? `Bearbeitet Datei ${baseName(file)}` : "Bearbeitet Datei";
    case "NotebookEdit":
      return file ? `Bearbeitet Notebook ${baseName(file)}` : "Bearbeitet Notebook";
    case "Bash":
    case "PowerShell":
    case "shell":
    case "exec_command":
    case "local_shell": {
      const cmd = Array.isArray(i.command) ? (i.command as unknown[]).map(str).join(" ") : str(i.command ?? i.cmd);
      if (i.description) return truncate(str(i.description), 80);
      return cmd ? `Führt aus: ${truncate(cmd, 70)}` : "Führt Befehl aus";
    }
    case "BashOutput":
      return "Liest Befehlsausgabe";
    case "KillShell":
    case "KillBash":
      return "Beendet Befehl";
    case "Glob":
      return i.pattern ? `Sucht Dateien ${truncate(str(i.pattern), 50)}` : "Sucht Dateien";
    case "Grep":
      return i.pattern ? `Durchsucht Dateien nach „${truncate(str(i.pattern), 40)}“` : "Durchsucht Dateien";
    case "LS":
      return file ? `Listet Ordner ${baseName(file)}` : "Listet Ordner";
    case "WebFetch":
      return i.url ? `Ruft Webseite ab: ${host(str(i.url))}` : "Ruft Webseite ab";
    case "WebSearch":
      return i.query ? `Sucht im Web: ${truncate(str(i.query), 50)}` : "Sucht im Web";
    case "TodoWrite":
      return "Aktualisiert Aufgabenliste";
    case "Task":
    case "Agent":
      return i.description ? `Startet Unteragent: ${truncate(str(i.description), 50)}` : "Startet Unteragent";
    case "Skill":
      return i.skill ? `Nutzt Skill ${str(i.skill)}` : "Nutzt Skill";
    case "ToolSearch":
      return "Sucht Werkzeuge";
    case "apply_patch":
    case "fileChange": {
      const files = Array.isArray(i.changes) ? (i.changes as Array<{ path?: string }>).map((c) => baseName(c.path ?? "")) : [];
      return files.length ? `Ändert ${files.length === 1 ? "Datei" : "Dateien"} ${truncate(files.join(", "), 60)}` : "Ändert Dateien";
    }
    case "web_search":
      return i.query ? `Sucht im Web: ${truncate(str(i.query), 50)}` : "Sucht im Web";
    case "image_view":
      return file ? `Schaut Bild an: ${baseName(file)}` : "Schaut Bild an";
    default:
      return `Nutzt ${tool}`;
  }
}

/** Start of a command: line start or after ; & | ` ( $( , optionally behind sudo/xargs. */
const CMD = String.raw`(?:^|[;&|\x60(]|\$\()\s*(?:sudo\s+(?:-\S+\s+)*|xargs\s+(?:-\S+\s+)*)?`;
const DESTRUCTIVE = new RegExp(
  `${CMD}(?:rm|rmdir|shred|mkfs(?:\\.\\w+)?|truncate|shutdown|reboot|poweroff)\\b|${CMD}dd\\s+if=|${CMD}git\\s+(?:reset\\s+--hard|clean\\s+-[a-z]*f|push\\s+(?:.*\\s)?(?:-f|--force))|${CMD}(?:chmod|chown)\\s+-R|${CMD}kill\\s+-9\\s+-1|\\bfind\\s.*\\s-delete\\b|>\\s*/dev/(?:sd|nvme|disk)|:\\(\\)\\s*\\{`,
);
const EXTERNAL = new RegExp(
  `${CMD}(?:git\\s+push|n?pnpm\\s+publish|npm\\s+publish|ssh|scp|sendmail|mail|mutt)\\b|${CMD}rsync\\s.*:|${CMD}curl\\s.*(?:-X\\s*(?:POST|PUT|DELETE|PATCH)|--data|-d\\s|-F\\s)|${CMD}gh\\s+(?:pr|issue|release)\\s+create`,
);

export function commandRisk(command: string): Risk {
  if (DESTRUCTIVE.test(command)) return "destructive";
  if (EXTERNAL.test(command)) return "external";
  return "write";
}

/** Risk guess for a native harness tool (Claude names, Codex items, ACP kinds). */
export function toolRisk(tool: string, rawInput: unknown, acpKind?: string | null): Risk {
  const i = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const mcp = parseMcpName(tool);
  if (mcp) return mcp.server === MCP_SERVER_NAME ? "read" : "write";
  switch (tool) {
    case "Read":
    case "Glob":
    case "Grep":
    case "LS":
    case "WebFetch":
    case "WebSearch":
    case "TodoWrite":
    case "ToolSearch":
    case "BashOutput":
    case "Skill":
    case "web_search":
    case "image_view":
      return "read";
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
    case "apply_patch":
    case "fileChange":
    case "Task":
    case "Agent":
    case "KillShell":
      return "write";
    case "Bash":
    case "PowerShell":
    case "shell":
    case "exec_command":
    case "local_shell": {
      const cmd = Array.isArray(i.command) ? (i.command as unknown[]).map(str).join(" ") : str(i.command ?? i.cmd);
      return commandRisk(cmd);
    }
  }
  switch (acpKind) {
    case "read":
    case "search":
    case "think":
    case "fetch":
      return "read";
    case "delete":
      return "destructive";
    case "edit":
    case "move":
    case "switch_mode":
      return "write";
    case "execute": {
      const cmd = str(i.command ?? i.cmd);
      return cmd ? commandRisk(cmd) : "write";
    }
  }
  return "write";
}

/** German approval summary: what will happen, to what target. */
export function approvalSummary(tool: string, rawInput: unknown): string {
  const i = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const file = str(i.file_path ?? i.path ?? i.notebook_path);
  switch (tool) {
    case "Bash":
    case "PowerShell":
    case "shell": {
      const cmd = Array.isArray(i.command) ? (i.command as unknown[]).map(str).join(" ") : str(i.command);
      return `Befehl ausführen: ${truncate(cmd, 200)}`;
    }
    case "Write":
      return `Datei schreiben: ${file}`;
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return `Datei bearbeiten: ${file}`;
    case "Read":
      return `Datei lesen: ${file}`;
    case "WebFetch":
      return `Webseite abrufen: ${str(i.url)}`;
    case "WebSearch":
      return `Im Web suchen: ${str(i.query)}`;
    default:
      return toolTitle(tool, rawInput);
  }
}

/** Shorten tool output for events (UI shows it collapsed). */
export function clipOutput(s: string, max = 4000): string {
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} Zeichen gekürzt)` : s;
}
