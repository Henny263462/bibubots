import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { AttachmentInfo } from "@bibubots/shared";
import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { Core } from "../core.js";
import { attachments } from "../db/schema.js";
import { newId } from "../ids.js";
import { HttpError, notFound } from "../util.js";
import type { AppEnv } from "./helpers.js";

/** Multipart upload and authenticated download of attachments (stored under DATA_DIR/attachments/<userId>/). */
export function registerFileRoutes(app: Hono<AppEnv>, core: Core) {
  app.post("/api/attachments", async (c) => {
    const user = await core.resolveUser(c.req.raw.headers);
    if (!user) throw new HttpError(401, "Bitte melde dich an.");
    const max = core.config.attachmentMaxMb * 1024 * 1024;
    const len = Number(c.req.header("content-length") ?? 0);
    if (len > max + 64 * 1024) throw new HttpError(413, `Die Datei ist zu groß (max. ${core.config.attachmentMaxMb} MB).`);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!file || typeof file === "string") throw new HttpError(400, "Feld „file“ fehlt.");
    if (file.size > max) throw new HttpError(413, `Die Datei ist zu groß (max. ${core.config.attachmentMaxMb} MB).`);
    const id = newId("att");
    const dir = path.join(core.config.dataDir, "attachments", user.id);
    await fsp.mkdir(dir, { recursive: true });
    const target = path.join(dir, id);
    await fsp.writeFile(target, Buffer.from(await file.arrayBuffer()));
    const name = (file.name || "datei").slice(0, 200);
    const mime = file.type || "application/octet-stream";
    await core.db.insert(attachments).values({ id, userId: user.id, name, mime, size: file.size, path: target });
    const out: AttachmentInfo = { id, name, mime, size: file.size };
    return c.json(out);
  });

  app.get("/api/attachments/:id", async (c) => {
    // Cookie, bearer header, or ?token=<bearer> (mobile opens files in the system browser).
    const headers = new Headers(c.req.raw.headers);
    const token = c.req.query("token");
    if (token && !headers.get("authorization")) headers.set("authorization", `Bearer ${token}`);
    const user = await core.resolveUser(headers);
    if (!user) throw new HttpError(401, "Bitte melde dich an.");
    const [row] = await core.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.id, c.req.param("id")), eq(attachments.userId, user.id)));
    if (!row) throw notFound("Anhang");
    try {
      await fsp.access(row.path);
    } catch {
      throw notFound("Anhang");
    }
    const inline = /^(image|audio|video)\//.test(row.mime) || row.mime === "application/pdf";
    const stream = Readable.toWeb(fs.createReadStream(row.path)) as unknown as ReadableStream;
    return new Response(stream, {
      headers: {
        "content-type": row.mime,
        "content-length": String(row.size),
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        "cache-control": "private, max-age=86400",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
        // Files can come from bots (e.g. an SVG): never let them run scripts in the app origin.
        ...(row.mime === "application/pdf" ? {} : { "content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'" }),
      },
    });
  });
}
