import type { Hono } from "hono";
import type { Core } from "../core.js";
import { HttpError } from "../util.js";
import { defineRoute, type AppEnv } from "./helpers.js";

/** Harness installs, storage management and usage (contracts in packages/shared/src/storage.ts). */
export function registerStorageRoutes(app: Hono<AppEnv>, core: Core) {
  const route = <K extends Parameters<typeof defineRoute>[2]>(
    key: K,
    handler: Parameters<typeof defineRoute<K>>[3],
    opts?: { admin?: boolean; public?: boolean },
  ) => defineRoute(app, core, key, handler, opts);

  // ------------------------------------------------------------ harness installs
  route("POST /api/harness/:id/install", async ({ user, params }) => ({ installId: await core.installs.start(user.id, params.id!, "install") }));
  route("DELETE /api/harness/:id/install", async ({ user, params }) => ({
    installId: await core.installs.start(user.id, params.id!, "uninstall"),
  }));

  // ------------------------------------------------------------ storage
  route("GET /api/storage", async ({ user }) => core.storage.report(user.id));
  route("POST /api/storage/clean", async ({ user, body }) => core.storage.clean(user.id, body.categories));
  route("DELETE /api/attachments/:id", async ({ user, params }) => {
    await core.storage.deleteAttachment(user.id, params.id!);
    return { ok: true as const };
  });
  route("GET /api/admin/storage", async () => core.storage.admin(), { admin: true });

  // ------------------------------------------------------------ usage
  route("GET /api/usage", async ({ user, query }) => {
    if (query.userId && query.userId !== user.id && user.role !== "admin") throw new HttpError(403, "Nur für Admins.");
    return core.usage.report(query.userId ?? user.id, query.range, query.tz);
  });
}
