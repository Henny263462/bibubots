import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { errorFor, ProtonError } from "./errors.js";

export interface RunOptions {
  /** Written to the CLI's stdin (mail bodies go here via `--body -`, never into argv). */
  stdin?: string;
  /** The command changes something: never retried, unclear network errors say so. */
  mutation?: boolean;
  timeoutMs?: number;
}

export interface RunnerOptions {
  bin?: string;
  /** Arguments put before every command (wrappers; tests run a fake CLI through node). */
  binArgs?: string[];
  profile?: string;
  /** Minimum pause between two CLI runs (Proton reacts to high request rates). */
  minGapMs?: number;
  timeoutMs?: number;
}

/** Locate an executable on PATH (node-pty and spawn on Windows want a real path). */
export function resolveBin(name: string, envPath = process.env.PATH ?? ""): string {
  if (name.includes("/") || name.includes("\\")) return name;
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").map((e) => e.toLowerCase()) : [""];
  for (const dir of envPath.split(path.delimiter).filter(Boolean)) {
    for (const ext of ["", ...exts]) {
      const full = path.join(dir, name + ext);
      if (existsSync(full)) return full;
    }
  }
  return name;
}

/** PROTON_BIN_ARGS: optional JSON array of arguments placed before every command. */
export function binArgsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.PROTON_BIN_ARGS;
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Flags appended to every call: JSON answers, never a prompt, no colour. */
export function globalArgs(profile: string | undefined): string[] {
  const args = ["--output", "json", "--no-input", "--no-color"];
  if (profile) args.push("--profile", profile);
  return args;
}

/** Global flags go before a `--` separator (positional IDs may start with "-"). */
export function withGlobals(args: string[], profile: string | undefined): string[] {
  const sep = args.indexOf("--");
  if (sep < 0) return [...args, ...globalArgs(profile)];
  return [...args.slice(0, sep), ...globalArgs(profile), ...args.slice(sep)];
}

/** Environment for the CLI: the caller's plus quiet, non-interactive defaults. */
export function cliEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...base, NO_COLOR: "1", PROTON_NO_UPDATE_CHECK: "1", PROTON_NO_INPUT: "1" };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Runs `proton …` one call at a time with a small pause in between. Reads that hit a network
 * error (exit 5) are retried once after a pause; mutations never are.
 */
export class ProtonRunner {
  readonly bin: string;
  readonly binArgs: string[];
  readonly profile: string | undefined;
  private readonly minGapMs: number;
  private readonly timeoutMs: number;
  private chain: Promise<unknown> = Promise.resolve();
  private lastEnd = 0;

  constructor(opts: RunnerOptions = {}) {
    this.bin = resolveBin(opts.bin ?? process.env.PROTON_BIN ?? "proton");
    this.binArgs = opts.binArgs ?? binArgsFromEnv();
    this.profile = opts.profile ?? (process.env.PROTON_PROFILE || undefined);
    this.minGapMs = opts.minGapMs ?? Number(process.env.PROTON_MIN_GAP_MS ?? 400);
    this.timeoutMs = opts.timeoutMs ?? 120_000;
  }

  /** Run and parse the JSON answer (`null` when the CLI printed nothing). */
  async json<T = unknown>(args: string[], opts: RunOptions = {}): Promise<T | null> {
    const out = await this.run(args, opts);
    const text = out.trim();
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ProtonError("Unerwartete Antwort vom Proton-Programm.", null);
    }
  }

  /** Queue one CLI run; resolves with stdout. */
  run(args: string[], opts: RunOptions = {}): Promise<string> {
    const next = this.chain.then(() => this.runWithRetry(args, opts));
    this.chain = next.catch(() => {});
    return next;
  }

  private async runWithRetry(args: string[], opts: RunOptions): Promise<string> {
    try {
      return await this.runOnce(args, opts);
    } catch (e) {
      if (opts.mutation || !(e instanceof ProtonError) || e.code !== 5) throw e;
      await sleep(3_000);
      return this.runOnce(args, opts);
    }
  }

  private async runOnce(args: string[], opts: RunOptions): Promise<string> {
    const wait = this.lastEnd + this.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await this.spawnCli(withGlobals(args, this.profile), opts);
    } finally {
      this.lastEnd = Date.now();
    }
  }

  private spawnCli(args: string[], opts: RunOptions): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, [...this.binArgs, ...args], { env: cliEnv(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
      }, opts.timeoutMs ?? this.timeoutMs);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (d: string) => {
        stdout += d;
      });
      child.stderr.on("data", (d: string) => {
        if (stderr.length < 64_000) stderr += d;
      });
      child.stdin.on("error", () => {});
      child.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        reject(
          new ProtonError(
            e.code === "ENOENT" ? "Das Programm „proton“ ist nicht installiert (PROTON_BIN prüfen)." : `Proton-Programm konnte nicht starten: ${e.message}`,
            null,
          ),
        );
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) return reject(new ProtonError("Proton antwortet nicht (Zeitüberschreitung).", null));
        if (code === 0) return resolve(stdout);
        reject(new ProtonError(errorFor(code, stderr, opts.mutation), code));
      });
      child.stdin.end(opts.stdin ?? "");
    });
  }
}
