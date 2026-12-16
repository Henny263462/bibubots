/** Pure helpers to make PTY login output presentable and to detect URLs/codes (tested). */

// OSC 8 hyperlinks: ESC ] 8 ; params ; URL ST(BEL | ESC \)
const OSC8 = /\x1b\]8;[^;\x07\x1b]*;([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
// Any other OSC sequence.
const OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
// CSI sequences and single-char escapes.
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const ESC = /\x1b[@-Z\\-_]/g;

/** URLs announced through OSC 8 hyperlinks (they survive line wrapping). */
export function osc8Urls(raw: string): string[] {
  const out: string[] = [];
  for (const m of raw.matchAll(OSC8)) if (m[1]) out.push(m[1]);
  return out;
}

export function stripAnsi(raw: string): string {
  return raw
    .replace(OSC8, "")
    .replace(OSC, "")
    .replace(CSI, "")
    .replace(ESC, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}

const URL_RE = /https?:\/\/[^\s"'<>]+/g;

/** Prefer OSC 8 links, then the longest plain https URL (login URLs are long). */
export function detectUrl(raw: string, text: string): string | undefined {
  const links = osc8Urls(raw).filter((u) => /^https?:\/\//.test(u));
  if (links.length) return links[links.length - 1];
  const urls = [...text.matchAll(URL_RE)].map((m) => m[0].replace(/[).,;]+$/, ""));
  if (!urls.length) return undefined;
  return urls.reduce((a, b) => (b.length >= a.length ? b : a));
}

/** Device/user codes like "ABCD-1234" or "ABCD-EFGHI" (codex device auth). */
export function detectDeviceCode(text: string): string | undefined {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (/https?:\/\//.test(line)) continue;
    const m = /\b([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\b/.exec(line);
    if (m) return m[1];
  }
  return undefined;
}

/** True when the CLI waits for a pasted code (claude: "Paste code here if prompted >"). */
export function detectNeedsInput(text: string): boolean {
  const tail = text.slice(-600);
  return /paste (the )?(code|authorization code)|code here|enter (the )?code|authentication code/i.test(tail);
}

/** Last N chars of sanitized output with collapsed blank lines. */
export function displayText(text: string, max = 4000): string {
  const t = text.replace(/\n{3,}/g, "\n\n").trim();
  return t.length > max ? t.slice(t.length - max) : t;
}
