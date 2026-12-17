import path from "node:path";
import type { HarnessInstallKind } from "@bibubots/shared";

/**
 * How ACP harness CLIs get into a box without root: npm packages go into a user prefix inside the
 * home volume (~/.local/harness), vendor installers into ~/.local. Both survive box restarts and
 * image updates. Package names and commands verified December 2026:
 * - Gemini CLI   npm @google/gemini-cli   `gemini --acp`
 * - OpenCode     npm opencode-ai          `opencode acp`
 * - Qwen Code    npm @qwen-code/qwen-code `qwen --acp` (Node >= 22)
 * - Grok Build   npm @xai-official/grok   `grok agent stdio`, login `grok login --device-auth`
 * - Cursor CLI   curl https://cursor.com/install | bash → ~/.local/share/cursor-agent + ~/.local/bin, `cursor-agent acp`
 */
export type InstallRecipe =
  | { kind: "npm"; pkg: string; bin: string }
  | {
      kind: "script";
      url: string;
      bin: string;
      /** Paths relative to the home that belong to this install (removed on uninstall). */
      owned: string[];
    };

export const INSTALL_RECIPES: Record<string, InstallRecipe> = {
  gemini: { kind: "npm", pkg: "@google/gemini-cli", bin: "gemini" },
  opencode: { kind: "npm", pkg: "opencode-ai", bin: "opencode" },
  qwen: { kind: "npm", pkg: "@qwen-code/qwen-code", bin: "qwen" },
  grok: { kind: "npm", pkg: "@xai-official/grok", bin: "grok" },
  cursor: {
    kind: "script",
    url: "https://cursor.com/install",
    bin: "cursor-agent",
    owned: [".local/share/cursor-agent", ".local/bin/cursor-agent", ".local/bin/agent"],
  },
};

/** Login commands for ACP harnesses with a terminal login flow that prints a URL/device code. */
export const ACP_LOGIN_ARGS: Record<string, { bin: string; args: string[]; env?: Record<string, string> }> = {
  grok: { bin: "grok", args: ["login", "--device-auth"] },
  cursor: { bin: "cursor-agent", args: ["login"], env: { NO_OPEN_BROWSER: "1" } },
};

const BUILTIN = new Set(["claude", "codex"]);

export function installKind(harnessId: string): HarnessInstallKind {
  if (BUILTIN.has(harnessId)) return "builtin";
  return INSTALL_RECIPES[harnessId] ? "auto" : "manual";
}

/** npm prefix for harness installs (bins in <prefix>/bin on Linux). */
export const harnessPrefix = (home: string, platform: NodeJS.Platform = process.platform) => pathFor(platform).join(home, ".local", "harness");
const pathFor = (platform: NodeJS.Platform) => (platform === "win32" ? path.win32 : path.posix);
/** Directories with harness executables, in lookup order. */
export function harnessBinDirs(home: string, platform: NodeJS.Platform = process.platform): string[] {
  const p = pathFor(platform);
  const prefix = harnessPrefix(home, platform);
  // npm on Windows puts global shims directly into the prefix.
  return [platform === "win32" ? prefix : p.join(prefix, "bin"), p.join(home, ".local", "bin")];
}

/** PATH with the harness bin dirs in front (idempotent). Pure (tested). */
export function withHarnessPath(current: string | undefined, home: string, platform: NodeJS.Platform = process.platform): string {
  const sep = platform === "win32" ? ";" : ":";
  const dirs = harnessBinDirs(home, platform);
  const rest = (current ?? "").split(sep).filter((d) => d && !dirs.includes(d));
  return [...dirs, ...rest].join(sep);
}

/** Where npm puts a package below the prefix. */
export function npmPackageDir(home: string, pkg: string, platform: NodeJS.Platform = process.platform): string {
  const p = pathFor(platform);
  const prefix = harnessPrefix(home, platform);
  return platform === "win32" ? p.join(prefix, "node_modules", pkg) : p.join(prefix, "lib", "node_modules", pkg);
}

export interface Command {
  file: string;
  args: string[];
}

/** Install command for a recipe. Pure (tested). */
export function installCommand(r: InstallRecipe, home: string): Command {
  if (r.kind === "npm") {
    return {
      file: "npm",
      args: ["install", "--global", "--prefix", harnessPrefix(home), `${r.pkg}@latest`, "--no-audit", "--no-fund", "--loglevel=http"],
    };
  }
  // Official vendor installer; it only writes below $HOME.
  return { file: "bash", args: ["-c", `set -euo pipefail; curl -fsSL ${r.url} | bash`] };
}

/** Uninstall command for npm recipes; script recipes are removed by deleting `owned` paths. */
export function uninstallCommand(r: InstallRecipe, home: string): Command | null {
  if (r.kind !== "npm") return null;
  return { file: "npm", args: ["uninstall", "--global", "--prefix", harnessPrefix(home), r.pkg, "--no-audit", "--no-fund"] };
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;

/**
 * One displayable output line: no ANSI, no credentials in URLs, registry URLs shortened
 * ("npm http fetch GET 200 https://registry.npmjs.org/foo 120ms" → "npm http fetch GET 200 foo 120ms"). Pure (tested).
 */
export function displayLine(raw: string): string {
  return raw
    .replace(ANSI, "")
    .replace(/https?:\/\/[^/\s:@]+:[^@\s]+@/g, "https://***@")
    .replace(/https?:\/\/registry\.npmjs\.org\//g, "")
    .replace(/[\x00-\x08\x0b-\x1f]/g, "")
    .trim()
    .slice(0, 200);
}

/** Short German error for a failed install from its last output lines. Pure (tested). */
export function installError(lines: string[], code: number | null, timedOut: boolean): string {
  if (timedOut) return "Zeitüberschreitung bei der Installation.";
  const text = lines.join("\n");
  if (/ENOSPC|no space left/i.test(text)) return "Nicht genug Speicherplatz in der Box.";
  if (/EAI_AGAIN|ENOTFOUND|ECONNRESET|ETIMEDOUT|Could not resolve host/i.test(text)) return "Keine Internetverbindung zum Paket-Server.";
  if (/EBADENGINE|Unsupported engine/i.test(text) && code !== 0) return "Die Node-Version der Box ist zu alt für dieses Paket.";
  if (/E404|404 Not Found/i.test(text)) return "Paket nicht gefunden.";
  if (/EACCES|permission denied/i.test(text)) return "Keine Schreibrechte im Installationsordner.";
  const last = [...lines].reverse().find((l) => /err/i.test(l)) ?? lines[lines.length - 1];
  return last ? `Installation fehlgeschlagen: ${last.slice(0, 160)}` : `Installation fehlgeschlagen (Code ${code ?? "?"}).`;
}
