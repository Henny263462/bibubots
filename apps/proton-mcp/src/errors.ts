/** Maps proton CLI failures to short German messages for the person (and the model). */

export class ProtonError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
  ) {
    super(message);
    this.name = "ProtonError";
  }
}

export const SESSION_EXPIRED = "Proton-Anmeldung abgelaufen, bitte neu verbinden.";

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(\u0007|\u001b\\)/g;

export function stripAnsi(s: string): string {
  return s.replace(ANSI, "");
}

/** The CLI's own one-line reason ("Error: …" on stderr), without the prefix. */
export function cliReason(stderr: string): string | null {
  const lines = stripAnsi(stderr)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const err = lines.find((l) => /^Error:/i.test(l));
  const line = err ?? lines[0];
  if (!line) return null;
  const reason = line.replace(/^Error:\s*/i, "").trim();
  return reason ? reason.slice(0, 240) : null;
}

/**
 * German message for a failed run. `mutation`: the command changed something, so a network
 * error leaves it unclear whether it happened (never retried blindly).
 */
export function errorFor(code: number | null, stderr: string, mutation = false): string {
  const reason = cliReason(stderr);
  const detail = reason ? ` (${reason})` : "";
  switch (code) {
    case 1:
      return `Ungültige Angaben für Proton${detail}.`;
    case 2:
      if (/captcha|human verification|verif/i.test(stderr)) {
        return "Proton verlangt eine Bestätigung, dass hier ein Mensch arbeitet. Bitte Proton in den Erweiterungen neu verbinden.";
      }
      return SESSION_EXPIRED;
    case 3:
      return `Nicht gefunden${detail}.`;
    case 4:
      return `Die Angabe passt auf mehrere Einträge. Bitte die genaue ID aus einer Liste verwenden${detail}.`;
    case 5:
      return mutation
        ? `Proton ist gerade nicht erreichbar oder bremst Anfragen. Ob die Aktion ausgeführt wurde, ist unklar: erst nachsehen, dann ggf. wiederholen${detail}.`
        : `Proton ist gerade nicht erreichbar oder bremst Anfragen. Bitte später erneut versuchen${detail}.`;
    case 6:
      return `Diese Aktion ist durch die Proton-Bestätigungsregeln gesperrt${detail}.`;
    case 7:
      return `Interner Fehler im Proton-Programm${detail}.`;
    case 8:
      return `Das kann das Proton-Programm noch nicht${detail}.`;
    case 130:
      return "Die Proton-Aktion wurde abgebrochen.";
    default:
      return `Proton-Fehler${code === null ? "" : ` (Code ${code})`}${detail}.`;
  }
}
