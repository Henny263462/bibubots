import type { BotStatus, Effort, Risk, TaskStatus } from "@bibubots/shared";

export const EFFORT_LABEL: Record<Effort, string> = {
  low: "Niedrig",
  medium: "Mittel",
  high: "Hoch",
  xhigh: "Sehr hoch",
  max: "Maximal",
};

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
