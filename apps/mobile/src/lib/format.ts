const pad = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** WhatsApp-like list time: "14:05", "Gestern", "Montag", "03.12.26". */
export function listTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days === 1) return 'Gestern';
  if (days < 7) return WEEKDAYS[d.getDay()] ?? '';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}

export function clockTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Day separator label in a chat: "Heute", "Gestern", "Mo., 3. Dezember". */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return 'Heute';
  if (days === 1) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
}

export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b));

export function duration(fromIso: string | null, toIso?: string | null): string {
  if (!fromIso) return '';
  const ms = (toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export const HARNESS_FALLBACK_LABEL: Record<string, string> = { claude: 'Claude Code', codex: 'Codex' };

export const EFFORT_LABEL: Record<string, string> = {
  low: 'Niedrig',
  medium: 'Mittel',
  high: 'Hoch',
  xhigh: 'Sehr hoch',
  max: 'Maximal',
};

export const TOOL_GROUP_LABEL: Record<string, { label: string; hint: string }> = {
  chat: { label: 'Chat', hint: 'Nachrichten senden, reagieren' },
  bots: { label: 'Bots', hint: 'Andere Bots anschreiben und erstellen' },
  tasks: { label: 'Aufträge', hint: 'Längere Arbeit parallel starten' },
  memory: { label: 'Gedächtnis', hint: 'Merken und erinnern' },
  routines: { label: 'Routinen', hint: 'Zeitgesteuerte Aufgaben' },
  skills: { label: 'Skills', hint: 'Wiederverwendbare Abläufe' },
  browser: { label: 'Browser', hint: 'Webseiten bedienen' },
  screen: { label: 'Bildschirm', hint: 'Maus und Tastatur (Computer Use)' },
  web: { label: 'Websuche', hint: 'Suchen und Seiten lesen' },
  notify: { label: 'Benachrichtigen', hint: 'Push an dich senden' },
};

export const RISK_LABEL: Record<string, string> = {
  read: 'Lesen',
  write: 'Schreiben',
  external: 'Nach außen',
  destructive: 'Löschen',
  payment: 'Bezahlen',
  privilege: 'Rechte',
};

export const TASK_STATUS_LABEL: Record<string, string> = {
  queued: 'Wartet',
  running: 'Läuft',
  waiting: 'Wartet auf dich',
  done: 'Fertig',
  error: 'Fehler',
  cancelled: 'Abgebrochen',
};

/** Human-readable cron for common patterns, else the raw expression. */
export function cronLabel(cron: string): string {
  const p = cron.trim().split(/\s+/);
  if (p.length !== 5) return cron;
  const [min, hour, dom, mon, dow] = p as [string, string, string, string, string];
  const t = /^\d+$/.test(min) && /^\d+$/.test(hour) ? `${pad(Number(hour))}:${pad(Number(min))}` : null;
  if (t && dom === '*' && mon === '*' && dow === '*') return `Täglich ${t}`;
  if (t && dom === '*' && mon === '*' && dow === '1-5') return `Werktags ${t}`;
  if (t && dom === '*' && mon === '*' && /^\d$/.test(dow)) return `${WEEKDAYS[Number(dow) % 7]}s ${t}`;
  if (min === '0' && hour === '*' && dom === '*') return 'Stündlich';
  return cron;
}
