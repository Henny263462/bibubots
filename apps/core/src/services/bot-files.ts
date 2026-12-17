import fsp from "node:fs/promises";
import path from "node:path";
import posix from "node:path/posix";
import { BOX_FILE_CHUNK, BOX_HOME, botDir, type MessagePart } from "@bibubots/shared";
import { mimeOf } from "../box/mime.js";
import type { Core } from "../core.js";
import { attachments } from "../db/schema.js";
import { newId } from "../ids.js";
import type { BotRow } from "./serialize.js";

export type AttachmentPart = Extract<MessagePart, { type: "attachment" }>;

/** Absolute box path for a path a bot gives (relative to its working directory). Pure (tested). */
export function resolveBotPath(botId: string, p: string): string {
  const raw = p.trim();
  if (!raw || raw.includes("\0")) throw new Error("Ungültiger Pfad.");
  const abs = posix.normalize(raw.startsWith("/") ? raw : `${botDir(botId)}/${raw.replace(/^~\//, "")}`);
  if (abs !== BOX_HOME && !abs.startsWith(`${BOX_HOME}/`)) throw new Error(`„${p}“ liegt außerhalb der Box (${BOX_HOME}).`);
  return abs;
}

/**
 * Copies files a bot wants to attach out of its box into core's attachment store, so they stay in
 * the chat even when the box file changes or the box is gone.
 */
export async function importBotFiles(core: Core, bot: BotRow, paths: string[]): Promise<AttachmentPart[]> {
  const max = core.config.attachmentMaxMb * 1024 * 1024;
  const out: AttachmentPart[] = [];
  for (const p of paths) {
    const boxPath = resolveBotPath(bot.id, p);
    const st = await core.boxes.callForBot(bot, "files.stat", { path: boxPath }, 15_000).catch(() => null);
    if (!st) throw new Error(`Datei „${p}“ nicht gefunden.`);
    if (st.dir) throw new Error(`„${p}“ ist ein Ordner. Pack ihn vorher z. B. als ZIP.`);
    if (st.size > max) throw new Error(`„${st.name}“ ist zu groß (max. ${core.config.attachmentMaxMb} MB).`);
    const chunks: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const r = await core.boxes.callForBot(bot, "files.readChunk", { path: boxPath, offset, length: BOX_FILE_CHUNK }, 60_000);
      const buf = Buffer.from(r.base64, "base64");
      if (buf.length) chunks.push(buf);
      offset += buf.length;
      if (offset > max) throw new Error(`„${st.name}“ ist zu groß (max. ${core.config.attachmentMaxMb} MB).`);
      if (r.eof || buf.length === 0) break;
    }
    const data = Buffer.concat(chunks);
    const id = newId("att");
    const dir = path.join(core.config.dataDir, "attachments", bot.userId);
    await fsp.mkdir(dir, { recursive: true });
    const target = path.join(dir, id);
    await fsp.writeFile(target, data);
    const name = st.name.slice(0, 200) || "datei";
    const mime = mimeOf(name);
    await core.db.insert(attachments).values({ id, userId: bot.userId, name, mime, size: data.length, path: target });
    out.push({ type: "attachment", attachmentId: id, name, mime, size: data.length });
  }
  return out;
}
