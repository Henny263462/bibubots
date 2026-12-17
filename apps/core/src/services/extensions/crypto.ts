import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for extension credentials (OAuth tokens, API keys) at rest.
 * The key is derived from the instance auth secret, so a DB dump alone does not reveal them.
 * Format: "v1:" + base64(iv | tag | ciphertext).
 */
export class SecretBox {
  private key: Buffer;

  constructor(secret: string) {
    this.key = createHash("sha256").update(`bibubots-extensions:${secret}`).digest();
  }

  seal(value: unknown): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return `v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
  }

  open<T>(sealed: string | null | undefined): T | null {
    if (!sealed?.startsWith("v1:")) return null;
    try {
      const raw = Buffer.from(sealed.slice(3), "base64");
      const decipher = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }
}
