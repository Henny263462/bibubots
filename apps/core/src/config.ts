import os from "node:os";
import path from "node:path";

/** Runtime configuration, read once from the environment. */
export interface Config {
  port: number;
  version: string;
  databaseUrl: string;
  dataDir: string;
  appUrl: string;
  authBaseUrl: string;
  authSecret: string;
  trustedOrigins: string[];
  coreInternalUrl: string;
  boxRuntime: "docker" | "external";
  boxImage: string;
  /** Docker mode: name of the core's own container; it joins each box's private network. */
  coreContainerName: string;
  boxMemoryMb: number;
  dockerHost: string | undefined;
  externalBoxHost: string;
  attachmentMaxMb: number;
  mcpTokenTtlHours: number;
  /** How long a gateway tool call waits for a human approval before returning "pending". */
  mcpApprovalWaitSeconds: number;
  /** How long a turn waits for an offline box to come online. */
  boxWaitMs: number;
  /** Disable timers (scheduler, sweeps) – used by tests. */
  disableBackground: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
  /** Seeds for instance settings (used only while the stored value is empty). */
  firecrawlMode: "self_hosted" | "cloud" | "off" | undefined;
  firecrawlUrl: string | undefined;
  firecrawlApiKey: string | undefined;
  vapidPublicKey: string | undefined;
  vapidPrivateKey: string | undefined;
  vapidSubject: string | undefined;
}

const num = (v: string | undefined, d: number) => {
  const n = v === undefined || v === "" ? Number.NaN : Number(v);
  return Number.isFinite(n) ? n : d;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const appUrl = (env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const port = num(env.PORT, 4000);
  const coreInternalUrl = (env.CORE_INTERNAL_URL ?? `http://localhost:${port}`).replace(/\/$/, "");
  const dataDir = path.resolve(env.DATA_DIR ?? "./data");
  const extraOrigins = (env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const secret = env.BETTER_AUTH_SECRET ?? "";
  const cfg: Config = {
    port,
    version: env.BIBU_VERSION ?? "0.1.0",
    databaseUrl: env.DATABASE_URL ?? `pglite://${path.join(dataDir, "db")}`,
    dataDir,
    appUrl,
    authBaseUrl: (env.BETTER_AUTH_URL ?? appUrl).replace(/\/$/, ""),
    authSecret: secret,
    trustedOrigins: [appUrl, ...extraOrigins],
    coreInternalUrl,
    boxRuntime: env.BOX_RUNTIME === "docker" ? "docker" : "external",
    boxImage: env.BOX_IMAGE ?? "bibubots-box:latest",
    coreContainerName: env.CORE_CONTAINER_NAME || os.hostname(),
    boxMemoryMb: num(env.BOX_MEMORY_MB, 4096),
    dockerHost: env.DOCKER_HOST || undefined,
    externalBoxHost: env.EXTERNAL_BOX_HOST ?? "127.0.0.1",
    attachmentMaxMb: num(env.ATTACHMENT_MAX_MB, 50),
    mcpTokenTtlHours: num(env.MCP_TOKEN_TTL_HOURS, 24),
    mcpApprovalWaitSeconds: num(env.MCP_APPROVAL_WAIT_SECONDS, 600),
    boxWaitMs: num(env.BOX_WAIT_SECONDS, 60) * 1000,
    disableBackground: env.BIBU_DISABLE_BACKGROUND === "1",
    logLevel: (["debug", "info", "warn", "error"].includes(env.LOG_LEVEL ?? "") ? env.LOG_LEVEL : "info") as Config["logLevel"],
    firecrawlMode: (["self_hosted", "cloud", "off"] as const).find((m) => m === env.FIRECRAWL_MODE),
    firecrawlUrl: env.FIRECRAWL_URL || undefined,
    firecrawlApiKey: env.FIRECRAWL_API_KEY || undefined,
    vapidPublicKey: env.VAPID_PUBLIC_KEY || undefined,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY || undefined,
    vapidSubject: env.VAPID_SUBJECT || undefined,
    ...overrides,
  };
  if (!cfg.authSecret) {
    if (env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET must be set in production");
    cfg.authSecret = "dev-insecure-secret-change-me-0123456789abcdef";
  }
  return cfg;
}
