import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";

let cachedKey: Buffer | null = null;

/**
 * Returns the AES-256 key from SETTINGS_ENC_KEY, validating it is present and
 * exactly 32 bytes. Throws a clear, actionable error otherwise — a missing or
 * malformed key must fail loudly rather than corrupt data silently.
 */
export function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;

  const raw = process.env.SETTINGS_ENC_KEY;
  if (!raw) {
    throw new Error(
      "SETTINGS_ENC_KEY is not set. Generate one with `openssl rand -base64 32` and add it to your environment.",
    );
  }

  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(
      `SETTINGS_ENC_KEY must decode to 32 bytes, but got ${key.length}. Generate a valid key with \`openssl rand -base64 32\`.`,
    );
  }

  cachedKey = key;
  return key;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString("base64");
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const d = createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}
