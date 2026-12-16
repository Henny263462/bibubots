import { spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Raw stdout bytes (for binary output such as screenshots). */
  stdoutBuf: Buffer;
}

/** Run a command without a shell, collect output, enforce a timeout. Never throws for non-zero exit. */
export function execFile(
  file: string,
  args: string[],
  opts: { env?: Record<string, string>; cwd?: string; timeoutMs?: number; input?: Buffer | string } = {},
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, {
        env: opts.env ?? (process.env as Record<string, string>),
        cwd: opts.cwd,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        // On Windows npm-installed CLIs are .cmd shims and need a shell.
        shell: process.platform === "win32" && !/\.(exe|com)$/i.test(file),
      });
    } catch (e) {
      reject(e);
      return;
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill("SIGKILL");
        }, opts.timeoutMs)
      : undefined;
    child.on("error", (e) => {
      if (timer) clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      const stdoutBuf = Buffer.concat(out);
      resolve({ code, stdout: stdoutBuf.toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), stdoutBuf });
    });
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** Locate an executable on PATH (handles PATHEXT on Windows). */
export async function which(cmd: string): Promise<string | null> {
  if (cmd.includes("/") || cmd.includes("\\")) {
    try {
      await access(cmd, constants.X_OK);
      return cmd;
    } catch {
      return null;
    }
  }
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").map((e) => e.toLowerCase()) : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, cmd + ext);
      try {
        await access(full, process.platform === "win32" ? constants.F_OK : constants.X_OK);
        return full;
      } catch {
        // continue
      }
    }
  }
  return null;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
