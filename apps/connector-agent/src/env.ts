import path from "node:path";

/** Shape every process spec (MCP server or login command) arrives in. */
export interface ProcessSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  secretEnv: Record<string, string>;
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;

export function isSafeId(id: string): boolean {
  return SAFE_ID.test(id) && !id.includes("..");
}

/** System PATH plus the global npm/opt bins, so `npx`, `node` and `proton-mcp` resolve. */
export const DEFAULT_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/**
 * Minimal environment for a child: nothing of the agent's own environment (CONNECTOR_TOKEN!)
 * leaks in. `env` and `secretEnv` from the spec are applied last.
 */
export function childEnv(spec: ProcessSpec, home: string, dataDir: string): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH && process.platform === "win32" ? process.env.PATH : DEFAULT_PATH,
    HOME: home,
    LANG: process.env.LANG ?? "de_DE.UTF-8",
    TZ: process.env.TZ ?? "Europe/Berlin",
    NODE_ENV: "production",
    // One npm cache for all servers of this person (npx downloads), outside the per-server homes.
    npm_config_cache: path.join(dataDir, "npm-cache"),
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
  };
  if (process.platform === "win32") {
    // Windows dev machines: child processes need these to start at all.
    for (const k of ["SystemRoot", "ComSpec", "PATHEXT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
      const v = process.env[k];
      if (v) base[k] = v;
    }
  }
  return { ...base, ...spec.env, ...spec.secretEnv };
}

/** Replace every secret value in a text (for stderr excerpts in errors and debug logs). */
export function redact(textIn: string, secrets: Record<string, string>): string {
  let out = textIn;
  for (const v of Object.values(secrets)) {
    if (v && v.length >= 4) out = out.split(v).join("***");
  }
  return out;
}
