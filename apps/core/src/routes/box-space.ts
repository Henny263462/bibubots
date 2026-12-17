import { BOX_FILE_CHUNK, MAX_BOX_TERMINALS } from "@bibubots/shared";
import type { Hono } from "hono";
import path from "node:path/posix";
import { BoxSpace, normBoxPath } from "../box/boxspace.js";
import type { Core } from "../core.js";
import { randomToken } from "../ids.js";
import { HttpError } from "../util.js";
import { registerBoxSpaceWs } from "./box-space-ws.js";
import { defineRoute, type AppEnv } from "./helpers.js";

const ok = { ok: true as const };
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  zip: "application/zip",
  json: "application/json",
};

/**
 * Content type and disposition for a box file. Inline only for previewable types; everything else
 * inline is served as plain text so user files (HTML, JS) never run in the app origin. Pure (tested).
 */
export function downloadHeaders(name: string, inline: boolean): Record<string, string> {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const mime = MIME[ext] ?? "application/octet-stream";
  const media = /^(image|audio|video)\//.test(mime) || mime === "application/pdf";
  const type = inline ? (media ? mime : "text/plain; charset=utf-8") : mime;
  const h: Record<string, string> = {
    "content-type": type,
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    "cache-control": "private, no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  };
  // Chrome refuses to render PDFs in a sandboxed document; everything else is locked down.
  if (mime !== "application/pdf") h["content-security-policy"] = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'";
  return h;
}

async function userFrom(core: Core, req: { raw: Request; query(n: string): string | undefined }) {
  const headers = new Headers(req.raw.headers);
  const token = req.query("token");
  if (token && !headers.get("authorization")) headers.set("authorization", `Bearer ${token}`);
  const user = await core.resolveUser(headers);
  if (!user) throw new HttpError(401, "Bitte melde dich an.");
  return user;
}

/** "Box" page: file browser, search, up/download, desktop and terminals of the person's own box. */
export function registerBoxSpaceRoutes(app: Hono<AppEnv>, core: Core) {
  const space = new BoxSpace(core);
  const route = <K extends Parameters<typeof defineRoute>[2]>(key: K, handler: Parameters<typeof defineRoute<K>>[3]) =>
    defineRoute(app, core, key, handler);
  const call = core.boxes.callForUser.bind(core.boxes);

  // ------------------------------------------------------------ files
  route("GET /api/box/files", async ({ user, query }) =>
    call(user.id, "files.browse", { path: normBoxPath(query.path), hidden: query.hidden === "1" }, 20_000),
  );
  route("GET /api/box/files/stat", async ({ user, query }) => call(user.id, "files.stat", { path: normBoxPath(query.path) }, 15_000));
  route("GET /api/box/files/search", async ({ user, query }) =>
    call(user.id, "files.search", { path: normBoxPath(query.path), query: query.q, mode: query.mode, hidden: query.hidden === "1", limit: 200 }, 20_000),
  );
  route("POST /api/box/files/mkdir", async ({ user, body }) => call(user.id, "files.mkdir", { path: normBoxPath(body.path) }, 15_000));
  route("POST /api/box/files/rename", async ({ user, body }) => call(user.id, "files.rename", { path: normBoxPath(body.path), name: body.name }, 15_000));
  route("POST /api/box/files/move", async ({ user, body }) => {
    await call(user.id, "files.move", { paths: body.paths.map(normBoxPath), toDir: normBoxPath(body.toDir) }, 60_000);
    return ok;
  });
  route("POST /api/box/files/delete", async ({ user, body }) => {
    const paths = body.paths.map(normBoxPath);
    if (paths.some((p) => path.dirname(p) === "/home")) throw new HttpError(400, "Der Box-Ordner selbst kann nicht gelöscht werden.");
    await call(user.id, "files.delete", { paths }, 120_000);
    return ok;
  });

  app.get("/api/box/files/download", async (c) => {
    const user = await userFrom(core, c.req);
    const p = normBoxPath(c.req.query("path"));
    const inline = c.req.query("inline") === "1";
    const box = await space.box(user.id);
    const st = await core.boxes.call(box.id, "files.stat", { path: p }, 15_000);
    if (st.dir) throw new HttpError(400, "Ordner können nicht heruntergeladen werden.");
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        try {
          const r = await core.boxes.call(box.id, "files.readChunk", { path: p, offset, length: BOX_FILE_CHUNK }, 60_000);
          const buf = Buffer.from(r.base64, "base64");
          offset += buf.length;
          if (buf.length) ctrl.enqueue(new Uint8Array(buf));
          if (r.eof || buf.length === 0) ctrl.close();
        } catch (e) {
          ctrl.error(e);
        }
      },
    });
    return new Response(stream, { headers: { ...downloadHeaders(st.name, inline), "content-length": String(st.size) } });
  });

  app.post("/api/box/files/upload", async (c) => {
    const user = await userFrom(core, c.req);
    const target = normBoxPath(c.req.query("path"));
    const overwrite = c.req.query("overwrite") === "1";
    const name = path.basename(target);
    const len = Number(c.req.header("content-length") ?? 0);
    if (len > MAX_UPLOAD_BYTES) throw new HttpError(413, "Die Datei ist zu groß (max. 1 GB).");
    const box = await space.box(user.id);
    const existing = await core.boxes.call(box.id, "files.stat", { path: target }, 15_000).catch(() => null);
    const exists = existing !== null;
    if (existing?.dir) throw new HttpError(409, `Ein Ordner „${name}“ existiert bereits.`);
    if (exists && !overwrite) throw new HttpError(409, `„${name}“ existiert bereits.`);
    // Write to a hidden temp file next to the target, then rename: no half files on errors.
    const tmpName = `.${name.slice(0, 80)}.upload-${randomToken(6)}`;
    const tmp = `${path.dirname(target)}/${tmpName}`;
    const reader = c.req.raw.body?.getReader();
    let total = 0;
    let first = true;
    let parts: Buffer[] = [];
    let size = 0;
    const send = async (buf: Buffer) => {
      await core.boxes.call(box.id, "files.writeChunk", { path: tmp, base64: buf.toString("base64"), append: !first }, 60_000);
      first = false;
    };
    try {
      for (;;) {
        const r = reader ? await reader.read() : { done: true as const, value: undefined };
        if (r.done) break;
        total += r.value.byteLength;
        if (total > MAX_UPLOAD_BYTES) throw new HttpError(413, "Die Datei ist zu groß (max. 1 GB).");
        parts.push(Buffer.from(r.value));
        size += r.value.byteLength;
        while (size >= BOX_FILE_CHUNK) {
          const all = Buffer.concat(parts);
          await send(all.subarray(0, BOX_FILE_CHUNK));
          const rest = all.subarray(BOX_FILE_CHUNK);
          parts = rest.length ? [rest] : [];
          size = rest.length;
        }
      }
      if (size > 0 || first) await send(Buffer.concat(parts));
      if (exists) await core.boxes.call(box.id, "files.delete", { paths: [target] }, 60_000);
      const entry = await core.boxes.call(box.id, "files.rename", { path: tmp, name }, 15_000);
      return c.json(entry);
    } catch (e) {
      await core.boxes.call(box.id, "files.delete", { paths: [tmp] }, 15_000).catch(() => undefined);
      throw e;
    }
  });

  // ------------------------------------------------------------ desktop
  route("POST /api/box/desktop", async ({ user, body }) => {
    const box = await space.box(user.id);
    const info = await core.boxes.call(
      box.id,
      "desktop.ensure",
      { ...(body.width ? { width: body.width } : {}), ...(body.height ? { height: body.height } : {}) },
      45_000,
    );
    return { vncPath: "/api/box/desktop/vnc", width: info.width, height: info.height };
  });
  route("DELETE /api/box/desktop", async ({ user }) => {
    const box = await core.boxes.boxRow(user.id, null);
    if (core.boxes.isOnline(box.id)) await core.boxes.call(box.id, "desktop.stop", {}, 20_000);
    return ok;
  });

  // ------------------------------------------------------------ terminals
  route("GET /api/box/terminals", async ({ user }) => ({ terminals: space.list(user.id), max: MAX_BOX_TERMINALS }));
  route("POST /api/box/terminals", async ({ user, body }) => space.open(user.id, body.cols, body.rows));
  route("DELETE /api/box/terminals/:id", async ({ user, params }) => {
    await space.close(user.id, params.id!);
    return ok;
  });

  registerBoxSpaceWs(app, core, space);
  return space;
}
