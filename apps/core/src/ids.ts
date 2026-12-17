import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ulid } from "ulid";

export type IdPrefix =
  | "usr" | "ses" | "acc" | "ver" | "bot" | "cnv" | "msg" | "tsk" | "apr" | "pol" | "mem" | "skl" | "rtn"
  | "job" | "box" | "scr" | "psh" | "aud" | "att" | "run" | "lgn" | "mcp" | "und" | "use" | "hss" | "ins" | "pky"
  | "ext" | "plg" | "eac" | "sug";

/** Prefixed, lexicographically sortable id, e.g. `bot_01J…`. */
export const newId = (prefix: IdPrefix) => `${prefix}_${ulid()}`;

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hmac = (secret: string, s: string) => createHmac("sha256", secret).update(s).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
