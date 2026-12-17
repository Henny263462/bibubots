import { z } from "zod";
import { HarnessDef } from "./entities";

/**
 * Storage management and harness installs (box home volume + core-side data).
 * Box RPCs: `storage.usage`, `storage.clean`, `harness.install`, `harness.uninstall` (see box.ts).
 */

// ---------- Harness installs ----------

/** How a harness gets into the box: baked into the image, installable from the settings, or by hand only. */
export const HarnessInstallKind = z.enum(["builtin", "auto", "manual"]);
export type HarnessInstallKind = z.infer<typeof HarnessInstallKind>;

export const HarnessInstallState = z.enum(["installing", "installed", "uninstalled", "failed"]);
export type HarnessInstallState = z.infer<typeof HarnessInstallState>;

/** Box → core progress of one install/uninstall. `line` is one sanitized output line (no secrets: npm/curl logs only). */
export const HarnessInstallProgress = z.object({
  installId: z.string(),
  harness: z.string(),
  state: HarnessInstallState,
  line: z.string().optional(),
  version: z.string().optional(),
  /** Short German error for `failed`. */
  error: z.string().optional(),
});
export type HarnessInstallProgress = z.infer<typeof HarnessInstallProgress>;

// ---------- Box storage ----------

/** Top-level breakdown of the box home. */
export const StorageCategory = z.enum(["bots", "harnesses", "harnessData", "caches", "browser", "shared", "other"]);
export type StorageCategory = z.infer<typeof StorageCategory>;

/** What `storage.clean` may delete. Never bot memory, credentials or user files. */
export const CleanCategory = z.enum(["caches", "npm", "browser", "temp", "tasks"]);
export type CleanCategory = z.infer<typeof CleanCategory>;

export const StorageItem = z.object({
  /** Absolute box path (/home/bibu/...). */
  path: z.string(),
  bytes: z.number(),
  dir: z.boolean(),
});
export type StorageItem = z.infer<typeof StorageItem>;

export const BoxStorageUsage = z.object({
  /** Filesystem of the home volume. On Docker this is the host disk shared by all volumes. */
  disk: z.object({ total: z.number(), free: z.number(), used: z.number() }),
  /** Bytes used by the home directory itself. */
  homeBytes: z.number(),
  categories: z.array(z.object({ id: StorageCategory, bytes: z.number() })),
  bots: z.array(z.object({ botId: z.string(), bytes: z.number() })),
  /** Task working directories (~/bots/<botId>/tasks/<taskId>). */
  taskDirs: z.array(z.object({ botId: z.string(), taskId: z.string(), bytes: z.number() })),
  /** Bytes each clean category would free (tasks: computed by core from `taskDirs`). */
  cleanable: z.record(z.string(), z.number()),
  top: z.array(StorageItem),
  /** The scan hit its time limit; numbers are lower bounds. */
  partial: z.boolean(),
  measuredAt: z.string(),
});
export type BoxStorageUsage = z.infer<typeof BoxStorageUsage>;

export const BoxCleanResult = z.object({
  freedBytes: z.number(),
  byCategory: z.record(z.string(), z.number()),
});
export type BoxCleanResult = z.infer<typeof BoxCleanResult>;

// ---------- REST ----------

export const StorageAttachment = z.object({ id: z.string(), name: z.string(), mime: z.string(), size: z.number(), createdAt: z.string() });
export type StorageAttachment = z.infer<typeof StorageAttachment>;

export const StorageReport = z.object({
  box: BoxStorageUsage.nullable(),
  /** Why `box` is null (offline, timeout). */
  boxError: z.string().optional(),
  /** Bot names for `box.bots`. */
  botNames: z.record(z.string(), z.string()),
  core: z.object({
    attachmentsBytes: z.number(),
    attachmentsCount: z.number(),
    messagesCount: z.number(),
    /** Rough size of the stored message JSON. */
    messagesBytes: z.number(),
  }),
  /** Largest attachments (deletable via DELETE /api/attachments/:id). */
  largeAttachments: z.array(StorageAttachment),
  /** Bytes per clean category, including finished task folders older than 14 days. */
  cleanable: z.record(z.string(), z.number()),
  /** Soft quota of the box home (instance setting), null if none. */
  quotaBytes: z.number().nullable(),
});
export type StorageReport = z.infer<typeof StorageReport>;

export const AdminStorageRow = z.object({
  userId: z.string(),
  userName: z.string(),
  attachmentsBytes: z.number(),
  messagesCount: z.number(),
  /** null if the box was never measured (offline). */
  homeBytes: z.number().nullable(),
  measuredAt: z.string().nullable(),
});
export type AdminStorageRow = z.infer<typeof AdminStorageRow>;

export const AdminStorageReport = z.object({
  users: z.array(AdminStorageRow),
  /** Host disk as seen from any online box. */
  disk: z.object({ total: z.number(), free: z.number(), used: z.number() }).nullable(),
  coreDataBytes: z.number(),
  quotaBytes: z.number().nullable(),
});
export type AdminStorageReport = z.infer<typeof AdminStorageReport>;

// ---------- Usage (tokens, subscription limits) ----------

export const UsageTotals = z.object({ inputTokens: z.number(), outputTokens: z.number(), costUsd: z.number() });
export type UsageTotals = z.infer<typeof UsageTotals>;

export const UsageReport = z.object({
  range: z.enum(["7d", "30d"]),
  from: z.string(),
  to: z.string(),
  /** Newest subscription limit per harness + label (context windows excluded). */
  limits: z.array(
    z.object({ harness: z.string(), label: z.string(), usedPercent: z.number(), resetsAt: z.string().optional(), at: z.string() }),
  ),
  totals: UsageTotals.extend({ turns: z.number() }),
  /** One entry per day of the range (local dates, YYYY-MM-DD), zeros included. */
  days: z.array(UsageTotals.extend({ date: z.string() })),
  byBot: z.array(UsageTotals.extend({ botId: z.string(), name: z.string() })),
  byModel: z.array(UsageTotals.extend({ harness: z.string(), model: z.string() })),
});
export type UsageReport = z.infer<typeof UsageReport>;

// ---------- Contract blocks (spread into box.ts, ws.ts, api.ts) ----------

const Ok = z.object({ ok: z.literal(true) });

/** Core → box-agent RPCs. */
export const StorageBoxRpc = {
  /** Install an ACP harness CLI into the persistent user prefix of the home volume. Progress via `install.progress`. */
  "harness.install": {
    params: z.object({ installId: z.string(), harness: HarnessDef }),
    result: z.object({ started: z.boolean(), error: z.string().optional() }),
  },
  "harness.uninstall": {
    params: z.object({ installId: z.string(), harness: HarnessDef }),
    result: z.object({ started: z.boolean(), error: z.string().optional() }),
  },
  "storage.usage": { params: z.object({}).default({}), result: BoxStorageUsage },
  "storage.clean": {
    params: z.object({
      categories: z.array(CleanCategory).min(1),
      /** For `tasks`: absolute task folders (~/bots/<botId>/tasks/<taskId>) that core marked as finished and old. */
      taskDirs: z.array(z.string()).max(5000).default([]),
    }),
    result: BoxCleanResult,
  },
} as const;

/** Box → core events. */
export const StorageBoxEvents = [z.object({ type: z.literal("install.progress") }).extend(HarnessInstallProgress.shape)] as const;

/** Core → client events. */
export const StorageServerEvents = [z.object({ type: z.literal("harness.install") }).extend(HarnessInstallProgress.shape)] as const;

/** REST routes. */
export const StorageApi = {
  "POST /api/harness/:id/install": { output: z.object({ installId: z.string() }) },
  "DELETE /api/harness/:id/install": { output: z.object({ installId: z.string() }) },
  "GET /api/storage": { output: StorageReport },
  "POST /api/storage/clean": { body: z.object({ categories: z.array(CleanCategory).min(1) }), output: BoxCleanResult },
  "DELETE /api/attachments/:id": { output: Ok },
  "GET /api/admin/storage": { output: AdminStorageReport },
  "GET /api/usage": {
    query: z.object({
      range: z.enum(["7d", "30d"]).default("7d"),
      /** IANA time zone for day buckets. */
      tz: z.string().regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/).max(64).default("Europe/Berlin"),
      /** Admins only: another person's usage. */
      userId: z.string().optional(),
    }),
    output: UsageReport,
  },
} as const;
