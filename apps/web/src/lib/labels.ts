import type { BotStatus, Effort, Risk, TaskStatus, ToolGroup } from "@bibubots/shared";

export const EFFORT_LABEL: Record<Effort, string> = {
  low: "Niedrig",
  medium: "Mittel",
  high: "Hoch",
  xhigh: "Sehr hoch",
  max: "Maximal",
};

/** Tool groups with German labels. `alwaysOn` groups are active for every bot and cannot be switched off. */
export const TOOL_GROUPS: { id: ToolGroup; label: string; hint: string; alwaysOn?: boolean }[] = [
  { id: "chat", label: "Chat", hint: "Nachrichten senden, reagieren" },
  { id: "tasks", label: "Aufträge", hint: "Längere Arbeit im Hintergrund" },
  { id: "memory", label: "Gedächtnis", hint: "Sich Dinge merken" },
  { id: "routines", label: "Routinen", hint: "Zeitgesteuerte Aufgaben" },
  { id: "skills", label: "Skills", hint: "Wiederverwendbare Abläufe" },
  { id: "web", label: "Websuche", hint: "Suchen und Seiten lesen" },
  { id: "browser", label: "Browser", hint: "Webseiten bedienen" },
  { id: "screen", label: "Bildschirm", hint: "Maus und Tastatur (Computer Use)" },
  { id: "bots", label: "Bots", hint: "Andere Bots anschreiben und erstellen" },
  { id: "notify", label: "Benachrichtigungen", hint: "Dich per Push erreichen" },
  { id: "extensions", label: "Erweiterungen", hint: "Passende Erweiterungen vorschlagen", alwaysOn: true },
];

export const BOT_STATUS_LABEL: Record<BotStatus, string> = {
  idle: "Bereit",
  thinking: "Denkt nach …",
  working: "Arbeitet …",
  waiting: "Wartet auf dich",
  error: "Fehler",
  sleeping: "Schläft",
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "In Warteschlange",
  running: "Läuft",
  waiting: "Wartet",
  done: "Fertig",
  error: "Fehler",
  cancelled: "Abgebrochen",
};

export const RISK_LABEL: Record<Risk, string> = {
  read: "Lesen",
  write: "Schreiben",
  external: "Nach außen",
  destructive: "Löschen",
  payment: "Bezahlen",
  privilege: "Rechte",
};

export const AVATAR_LABELS = {
  body: { round: "Rund", squircle: "Kissen", blob: "Klecks", capsule: "Kapsel" },
  eyes: { square: "Eckig", round: "Rund", wide: "Breit", sleepy: "Müde" },
  mouth: { none: "Keiner", smile: "Lächeln", flat: "Gerade", o: "Staunen" },
  accessory: {
    none: "Keins",
    glasses: "Brille",
    headset: "Headset",
    cap: "Kappe",
    bow: "Schleife",
    antenna: "Antenne",
    crown: "Krone",
  },
  pattern: { none: "Keins", dots: "Punkte", stripe: "Streifen" },
} as const;

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "✅"];
