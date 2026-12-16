import { DEFAULT_HARNESSES } from "@bibubots/shared";
import { harnessEnv } from "../config.js";
import { execFile, which } from "../util/proc.js";
import { claudeCli } from "./claude.js";

export interface InstalledHarness {
  id: string;
  installed: boolean;
  version?: string;
}

/** First version-looking token of a `--version` output. Pure (tested). */
export function parseVersion(out: string): string | undefined {
  return /\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?/.exec(out)?.[0];
}

async function versionOf(bin: string | null, args = ["--version"]): Promise<InstalledHarness["version"] | null> {
  if (!bin) return null;
  try {
    const res = await execFile(bin, args, { env: harnessEnv(), timeoutMs: 20_000 });
    return parseVersion(`${res.stdout}\n${res.stderr}`) ?? "";
  } catch {
    return null;
  }
}

/** Installed harnesses for `hello`: claude, codex and the known ACP agents. */
export async function detectHarnesses(): Promise<InstalledHarness[]> {
  const checks: Array<Promise<InstalledHarness>> = DEFAULT_HARNESSES.map(async (h) => {
    let bin: string | null;
    if (h.kind === "claude") bin = await claudeCli();
    else if (h.kind === "codex") bin = process.env.CODEX_BIN ?? (await which("codex"));
    else bin = "command" in h && h.command[0] ? await which(h.command[0]) : null;
    if (!bin) return { id: h.id, installed: false };
    // ACP agents: presence on PATH is enough; asking for a version may start an interactive UI.
    if (h.kind === "acp") return { id: h.id, installed: true };
    const v = await versionOf(bin);
    return v === null ? { id: h.id, installed: false } : { id: h.id, installed: true, ...(v ? { version: v } : {}) };
  });
  return Promise.all(checks);
}
