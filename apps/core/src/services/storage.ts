import fsp from "node:fs/promises";
import path from "node:path";
import {
  taskDir,
  type AdminStorageReport,
  type BoxCleanResult,
  type BoxStorageUsage,
  type CleanCategory,
  type StorageReport,
} from "@bibubots/shared";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Core } from "../core.js";
import { attachments, bots, tasks, users } from "../db/schema.js";
import { errorMessage, HttpError, logger, notFound } from "../util.js";

const log = logger("storage");

const GB = 1024 ** 3;
/** Finished task folders older than this are offered for cleanup. */
const TASK_DIR_MAX_AGE_MS = 14 * 24 * 3600_000;
const FINISHED = ["done", "error", "cancelled"];
const QUOTA_CHECK_INTERVAL_MS = 6 * 3600_000;

/** Pure (tested): fraction of the quota used, null without quota. */
export function quotaRatio(homeBytes: number, quotaBytes: number | null): number | null {
  return quotaBytes && quotaBytes > 0 ? homeBytes / quotaBytes : null;
}

/** Pure (tested): "1,2 GB" style size for German notices. */
export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("de-DE", { maximumFractionDigits: v >= 10 || i === 0 ? 0 : 1 })} ${units[i]}`;
}

/** Usage of the box home volume and core-side data (attachments, messages); cleanup; soft quota warnings. */
export class StorageService {
  /** Last box measurement per user (admin view, quota checks). */
  private lastBox = new Map<string, BoxStorageUsage>();
  private lastQuotaCheck = new Map<string, number>();

  constructor(private core: Core) {
    core.boxes.onState((box, online) => {
      if (online && !box.botId) void this.checkQuota(box.userId).catch(() => {});
    });
  }

  private async quotaBytes(): Promise<number | null> {
    const gb = (await this.core.settings.instance()).limits.boxDiskQuotaGb ?? 0;
    return gb > 0 ? gb * GB : null;
  }

  private async coreUsage(userId: string) {
    const [att] = await this.core.db
      .select({ n: count(), bytes: sql<string>`coalesce(sum(${attachments.size}), 0)` })
      .from(attachments)
      .where(eq(attachments.userId, userId));
    const [msg] = await this.core.database.rows<{ n: string | number; bytes: string | number }>(sql`
      select count(*) as n, coalesce(sum(octet_length(m.parts::text)), 0) as bytes
      from messages m join conversations c on c.id = m.conversation_id
      where c.user_id = ${userId}`);
    return {
      attachmentsBytes: Number(att?.bytes ?? 0),
      attachmentsCount: Number(att?.n ?? 0),
      messagesCount: Number(msg?.n ?? 0),
      messagesBytes: Number(msg?.bytes ?? 0),
    };
  }

  /** Task folders of finished tasks that ended more than 14 days ago (box paths). */
  private async oldTaskDirs(userId: string, box: BoxStorageUsage | null): Promise<{ paths: string[]; bytes: number }> {
    if (!box?.taskDirs.length) return { paths: [], bytes: 0 };
    const ids = box.taskDirs.map((t) => t.taskId);
    const rows = await this.core.db
      .select({ id: tasks.id, status: tasks.status, endedAt: tasks.endedAt, createdAt: tasks.createdAt })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), inArray(tasks.id, ids)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const cutoff = Date.now() - TASK_DIR_MAX_AGE_MS;
    let bytes = 0;
    const paths: string[] = [];
    for (const t of box.taskDirs) {
      const row = byId.get(t.taskId);
      // Unknown task ids (e.g. deleted tasks) are old leftovers too.
      const ended = row ? (row.endedAt ?? row.createdAt).getTime() : 0;
      if (row && (!FINISHED.includes(row.status) || ended > cutoff)) continue;
      paths.push(taskDir(t.botId, t.taskId));
      bytes += t.bytes;
    }
    return { paths, bytes };
  }

  private async boxUsage(userId: string): Promise<BoxStorageUsage> {
    const res = await this.core.boxes.callForUser(userId, "storage.usage", {}, 90_000, 20_000);
    this.lastBox.set(userId, res);
    return res;
  }

  async report(userId: string): Promise<StorageReport> {
    let box: BoxStorageUsage | null = null;
    let boxError: string | undefined;
    try {
      box = await this.boxUsage(userId);
    } catch (e) {
      boxError = e instanceof HttpError ? e.message : `Box nicht erreichbar: ${errorMessage(e)}`;
      box = this.lastBox.get(userId) ?? null;
    }
    const botRows = await this.core.db.select({ id: bots.id, name: bots.name }).from(bots).where(eq(bots.userId, userId));
    const large = await this.core.db
      .select()
      .from(attachments)
      .where(eq(attachments.userId, userId))
      .orderBy(desc(attachments.size))
      .limit(20);
    const old = await this.oldTaskDirs(userId, box);
    return {
      box,
      ...(boxError ? { boxError } : {}),
      botNames: Object.fromEntries(botRows.map((b) => [b.id, b.name])),
      core: await this.coreUsage(userId),
      largeAttachments: large.map((a) => ({ id: a.id, name: a.name, mime: a.mime, size: a.size, createdAt: a.createdAt.toISOString() })),
      cleanable: { ...(box?.cleanable ?? {}), tasks: old.bytes },
      quotaBytes: await this.quotaBytes(),
    };
  }

  async clean(userId: string, categories: CleanCategory[]): Promise<BoxCleanResult> {
    let taskDirs: string[] = [];
    if (categories.includes("tasks")) {
      const box = this.lastBox.get(userId) ?? (await this.boxUsage(userId));
      taskDirs = (await this.oldTaskDirs(userId, box)).paths;
    }
    const res = await this.core.boxes.callForUser(userId, "storage.clean", { categories, taskDirs }, 120_000, 20_000);
    this.lastBox.delete(userId);
    return res;
  }

  /** Delete one of the person's attachments (DB row + file). Old messages then show it as missing. */
  async deleteAttachment(userId: string, id: string): Promise<void> {
    const [row] = await this.core.db.select().from(attachments).where(and(eq(attachments.id, id), eq(attachments.userId, userId)));
    if (!row) throw notFound("Anhang");
    await this.core.db.delete(attachments).where(eq(attachments.id, id));
    const root = path.join(this.core.config.dataDir, "attachments");
    if (path.resolve(row.path).startsWith(path.resolve(root) + path.sep)) await fsp.rm(row.path, { force: true }).catch(() => {});
  }

  async admin(): Promise<AdminStorageReport> {
    const rows = await this.core.db.select({ id: users.id, name: users.name }).from(users).orderBy(users.name);
    const out: AdminStorageReport["users"] = [];
    let disk: AdminStorageReport["disk"] = null;
    await Promise.all(
      rows.map(async (u) => {
        let box = this.lastBox.get(u.id) ?? null;
        const row = await this.core.boxes.boxRow(u.id, null);
        // Measure online boxes that have no fresh value (< 10 min); never start offline boxes for this.
        if (this.core.boxes.isOnline(row.id) && (!box || Date.now() - Date.parse(box.measuredAt) > 10 * 60_000)) {
          box = await this.boxUsage(u.id).catch(() => box);
        }
        if (box) disk = box.disk;
        const core = await this.coreUsage(u.id);
        out.push({
          userId: u.id,
          userName: u.name,
          attachmentsBytes: core.attachmentsBytes,
          messagesCount: core.messagesCount,
          homeBytes: box?.homeBytes ?? null,
          measuredAt: box?.measuredAt ?? null,
        });
      }),
    );
    out.sort((a, b) => (b.homeBytes ?? 0) + b.attachmentsBytes - ((a.homeBytes ?? 0) + a.attachmentsBytes));
    return { users: out, disk, coreDataBytes: await dirBytes(this.core.config.dataDir), quotaBytes: await this.quotaBytes() };
  }

  /** Soft quota: warn (toast) at 90 %, at most every 6 hours per person. Never enforced. */
  async checkQuota(userId: string): Promise<void> {
    const quota = await this.quotaBytes();
    if (!quota) return;
    const last = this.lastQuotaCheck.get(userId) ?? 0;
    if (Date.now() - last < QUOTA_CHECK_INTERVAL_MS) return;
    this.lastQuotaCheck.set(userId, Date.now());
    const box = await this.boxUsage(userId);
    const ratio = quotaRatio(box.homeBytes, quota);
    if (ratio === null || ratio < 0.9) return;
    log.info(`box of ${userId} at ${Math.round(ratio * 100)} % of quota`);
    this.core.hub.publish(userId, {
      type: "toast",
      level: "warning",
      text: `Deine Box ist zu ${Math.round(ratio * 100)} % voll (${formatBytes(box.homeBytes)} von ${formatBytes(quota)}). Unter Einstellungen → Speicher kannst du aufräumen.`,
    });
  }
}

/** Recursive apparent size of a directory (core data dir; PGlite + attachments). */
async function dirBytes(dir: string): Promise<number> {
  let total = 0;
  const list = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of list) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirBytes(full);
    else if (e.isFile()) total += (await fsp.stat(full).catch(() => null))?.size ?? 0;
  }
  return total;
}
