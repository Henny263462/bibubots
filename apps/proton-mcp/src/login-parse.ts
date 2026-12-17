import { stripAnsi } from "./errors.js";

/**
 * What `proton account login` waits for, read from its terminal output (prompts are
 * "<Label>: " at the end of the output; see the CLI's ui/prompt.go and app/credentials.go).
 */
export type LoginPrompt =
  | { kind: "email" }
  | { kind: "password" }
  | { kind: "totp" }
  | { kind: "second_password" }
  | { kind: "verify"; url: string | null }
  | { kind: "unsupported"; message: string };

/** Terminal output → plain text (ANSI removed, carriage-return overwrites resolved). */
export function terminalText(raw: string): string {
  return stripAnsi(raw)
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      // "abc\r" (CRLF) keeps abc; "spinner\rfinal" keeps final.
      const nonEmpty = parts.filter((p) => p.length > 0);
      return nonEmpty.length ? nonEmpty[nonEmpty.length - 1]! : "";
    })
    .join("\n");
}

/** The prompt at the end of the not yet answered output, or null while it is still working. */
export function detectPrompt(rawTail: string): LoginPrompt | null {
  const text = terminalText(rawTail);
  const end = text.replace(/[ \t]+$/, "");
  if (/Press Enter once it says you are verified\.?$/i.test(end)) {
    const url = text.match(/https?:\/\/\S+/)?.[0] ?? null;
    return { kind: "verify", url };
  }
  if (/Security key PIN:$/i.test(end) || /Touch your security key\.?\s*$/i.test(end)) {
    return {
      kind: "unsupported",
      message: "Anmeldung mit Sicherheitsschlüssel wird hier nicht unterstützt. Bitte in Proton eine Authenticator-App als zweiten Faktor einrichten.",
    };
  }
  if (/Two-factor code:$/i.test(end)) return { kind: "totp" };
  if (/Second password:$/i.test(end)) return { kind: "second_password" };
  if (/(^|\n)\s*Password:$/i.test(end) || /Current password:$/i.test(end)) return { kind: "password" };
  if (/(^|\n)\s*Email:$/i.test(end)) return { kind: "email" };
  return null;
}

/** German error for a failed login, from the exit code and the CLI's last "Error:" line. */
export function loginError(code: number | null, rawOutput: string): string {
  const text = terminalText(rawOutput);
  const errLine = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^Error:/i.test(l))
    .pop()
    ?.replace(/^Error:\s*/i, "");
  if (errLine && /incorrect|invalid|wrong|credentials/i.test(errLine)) {
    if (/code|two-factor|totp/i.test(errLine)) return "Der Zwei-Faktor-Code stimmt nicht. Bitte neu verbinden und den aktuellen Code eingeben.";
    return "E-Mail-Adresse oder Passwort stimmt nicht.";
  }
  if (errLine && /captcha|verif/i.test(errLine)) return "Proton hat die Bestätigung (CAPTCHA) nicht angenommen. Bitte erneut versuchen.";
  if (code === 5) return "Proton ist gerade nicht erreichbar oder bremst Anmeldungen. Bitte später erneut versuchen.";
  const detail = errLine ? ` (${errLine.slice(0, 200)})` : "";
  return `Die Proton-Anmeldung ist fehlgeschlagen${detail}.`;
}
