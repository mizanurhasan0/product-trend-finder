import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM envelope for source credentials: `v1.<iv>.<tag>.<ciphertext>` (base64url).
 * The key is 32 random bytes, base64-encoded, supplied via CREDENTIAL_ENCRYPTION_KEY.
 * Rotating keys requires re-encrypting rows (key_version column reserved for that).
 */
export const CREDENTIAL_KEY_VERSION = 1;

export function parseEncryptionKey(base64: string | undefined): Buffer {
  if (!base64) throw new Error("CREDENTIAL_ENCRYPTION_KEY is not set");
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32)
    throw new Error("CREDENTIAL_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return key;
}

export function encryptJson(value: unknown, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    data.toString("base64url"),
  ].join(".");
}

export function decryptJson<T = unknown>(payload: string, key: Buffer): T {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported credential payload");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const plain = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
  return JSON.parse(plain.toString("utf8")) as T;
}
