import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson, parseEncryptionKey } from "./crypto.js";

const key = randomBytes(32);

describe("credential encryption", () => {
  it("round-trips and never contains the plaintext", () => {
    const enc = encryptJson({ apiKey: "AIza-secret" }, key);
    expect(enc).not.toContain("AIza");
    expect(decryptJson<{ apiKey: string }>(enc, key).apiKey).toBe("AIza-secret");
  });
  it("uses a fresh IV each time", () => {
    expect(encryptJson({ a: 1 }, key)).not.toBe(encryptJson({ a: 1 }, key));
  });
  it("fails on tampering and on the wrong key", () => {
    const enc = encryptJson({ a: 1 }, key);
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptJson(parts.join("."), key)).toThrow();
    expect(() => decryptJson(enc, randomBytes(32))).toThrow();
  });
  it("validates the key", () => {
    expect(() => parseEncryptionKey(undefined)).toThrow();
    expect(() => parseEncryptionKey(Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseEncryptionKey(key.toString("base64"))).toHaveLength(32);
  });
});
