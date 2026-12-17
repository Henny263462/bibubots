import { spawn } from "node:child_process";
import { lstat, readFile, readlink, realpath, rm } from "node:fs/promises";
import path from "node:path";
import type { HarnessDef, HarnessInstallProgress } from "@bibubots/shared";
import { config, harnessEnv, IS_LINUX } from "../config.js";
import { isInside } from "../files.js";
import { errMsg, log } from "../log.js";
import { which } from "../util/proc.js";
import {
  displayLine,
  INSTALL_RECIPES,
  installCommand,
  installError,
  installKind,
  npmPackageDir,
  uninstallCommand,
  type Command,
  type InstallRecipe,
} from "./install-recipes.js";

const INSTALL_TIMEOUT_MS = 10 * 60_000;
const EMIT_INTERVAL_MS = 300;

type Emit = (p: HarnessInstallProgress) => void;

export interface InstallInfo {
  installed: boolean;
  version?: string;
  install: ReturnType<typeof installKind>;
}

/** Version of an installed recipe without starting the CLI (ACP agents may open a UI on `--version`). */
async function recipeVersion(r: InstallRecipe, home: string): Promise<string | undefined> {
  try {
    if (r.kind === "npm") {
      const pkg = JSON.parse(await readFile(path.join(npmPackageDir(home, r.pkg), "package.json"), "utf8")) as { version?: string };
      return pkg.version;
    }
    // ~/.local/bin/cursor-agent → ~/.local/share/cursor-agent/versions/<version>/cursor-agent
    const target = await realpath(path.join(home, ".local", "bin", r.bin));
    return path.basename(path.dirname(target));
  } catch {
    return undefined;
  }
}

/** Installed + version for one harness (ACP: presence on PATH, incl. the user prefix). */
export async function installInfo(def: HarnessDef): Promise<InstallInfo> {
  const kind = installKind(def.id);
  if (def.kind !== "acp") return { installed: true, install: kind };
  const cmd = def.command?.[0];
  const bin = cmd ? await which(cmd) : null;
  if (!bin) return { installed: false, install: kind };
  const recipe = INSTALL_RECIPES[def.id];
  const version = recipe ? await recipeVersion(recipe, config().boxHome) : undefined;
  return { installed: true, install: kind, ...(version ? { version } : {}) };
}

/** Runs one harness install/uninstall at a time and streams sanitized output lines as progress. */
export class InstallManager {
  private current: { installId: string; harness: string } | null = null;

  constructor(private readonly emit: Emit) {}

  busyWith(harnessId: string): boolean {
    return this.current?.harness === harnessId;
  }

  start(installId: string, def: HarnessDef, action: "install" | "uninstall"): { started: boolean; error?: string } {
    const recipe = INSTALL_RECIPES[def.id];
    if (!recipe) return { started: false, error: `${def.label} lässt sich nur von Hand im Terminal der Box installieren.` };
    if (this.current) return { started: false, error: "Es läuft bereits eine Installation. Bitte warte, bis sie fertig ist." };
    if (recipe.kind === "script" && !IS_LINUX) return { started: false, error: "Diese Installation geht nur in der Box (Linux)." };
    this.current = { installId, harness: def.id };
    void this.run(installId, def, recipe, action).finally(() => {
      this.current = null;
    });
    return { started: true };
  }

  private async run(installId: string, def: HarnessDef, recipe: InstallRecipe, action: "install" | "uninstall") {
    const home = config().boxHome;
    const base = { installId, harness: def.id };
    this.emit({ ...base, state: "installing", line: action === "install" ? "Installation startet …" : "Wird entfernt …" });
    try {
      if (action === "uninstall") {
        const cmd = uninstallCommand(recipe, home);
        if (cmd) {
          const res = await this.exec(cmd, base);
          if (res.code !== 0) throw new Error(installError(res.lines, res.code, res.timedOut).replace("Installation", "Deinstallation"));
        }
        if (recipe.kind === "script") await removeOwned(home, recipe.owned);
        this.emit({ ...base, state: "uninstalled" });
        return;
      }
      const res = await this.exec(installCommand(recipe, home), base);
      if (res.code !== 0 || res.timedOut) {
        this.emit({ ...base, state: "failed", error: installError(res.lines, res.code, res.timedOut) });
        return;
      }
      const info = await installInfo(def);
      if (!info.installed) {
        this.emit({ ...base, state: "failed", error: `${def.command?.[0] ?? def.id} wurde nach der Installation nicht gefunden.` });
        return;
      }
      this.emit({ ...base, state: "installed", ...(info.version ? { version: info.version } : {}) });
    } catch (e) {
      log.warn("harness install failed", { harness: def.id, action, error: errMsg(e) });
      this.emit({ ...base, state: "failed", error: errMsg(e).slice(0, 200) });
    }
  }

  /** Spawn without a shell (npm is a .cmd shim on Windows), collect the last lines, throttle progress. */
  private exec(cmd: Command, base: { installId: string; harness: string }): Promise<{ code: number | null; lines: string[]; timedOut: boolean }> {
    return new Promise((resolve) => {
      const lines: string[] = [];
      let timedOut = false;
      let pending: string | null = null;
      let lastEmit = 0;
      let timer: NodeJS.Timeout | null = null;
      const flush = () => {
        timer = null;
        if (pending === null) return;
        lastEmit = Date.now();
        this.emit({ ...base, state: "installing", line: pending });
        pending = null;
      };
      const onLine = (raw: string) => {
        const line = displayLine(raw);
        if (!line) return;
        lines.push(line);
        if (lines.length > 40) lines.shift();
        pending = line;
        if (!timer) timer = setTimeout(flush, Math.max(0, EMIT_INTERVAL_MS - (Date.now() - lastEmit)));
      };
      const child = spawn(cmd.file, cmd.args, {
        cwd: config().boxHome,
        env: harnessEnv({ extra: { npm_config_update_notifier: "false", NO_COLOR: "1", CI: "1" } }),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        shell: process.platform === "win32",
      });
      const split = (stream: NodeJS.ReadableStream) => {
        let buf = "";
        stream.setEncoding("utf8");
        stream.on("data", (d: string) => {
          buf += d;
          const parts = buf.split(/\r?\n|\r/);
          buf = parts.pop() ?? "";
          for (const p of parts) onLine(p);
        });
        stream.on("end", () => buf && onLine(buf));
      };
      split(child.stdout);
      split(child.stderr);
      const kill = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, INSTALL_TIMEOUT_MS);
      const done = (code: number | null) => {
        clearTimeout(kill);
        if (timer) clearTimeout(timer);
        flush();
        resolve({ code, lines, timedOut });
      };
      child.on("error", (e) => {
        lines.push(displayLine(errMsg(e)));
        done(-1);
      });
      child.on("close", (code) => done(code));
    });
  }
}

/** Remove install-owned paths below the home (symlinks themselves, never their targets outside). */
async function removeOwned(home: string, owned: string[]) {
  for (const rel of owned) {
    const full = path.join(home, rel);
    if (!isInside(home, full) || full === home) continue;
    const st = await lstat(full).catch(() => null);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      // Only links that point into the home (installer symlinks).
      const target = path.resolve(path.dirname(full), await readlink(full));
      if (!isInside(home, target)) continue;
    }
    await rm(full, { recursive: true, force: true });
  }
}
