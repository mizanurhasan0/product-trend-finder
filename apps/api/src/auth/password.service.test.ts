import { describe, expect, it } from "vitest";
import { PasswordService } from "./password.service.js";

describe("PasswordService", () => {
  const svc = new PasswordService();
  it("hashes with argon2id and verifies", async () => {
    const hash = await svc.hash("correct horse battery");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await svc.verify(hash, "correct horse battery")).toBe(true);
    expect(await svc.verify(hash, "wrong password!!")).toBe(false);
  });
  it("salts every hash", async () => {
    expect(await svc.hash("same password 123")).not.toBe(await svc.hash("same password 123"));
  });
  it("treats a malformed hash as a failed verification, not an exception", async () => {
    expect(await svc.verify("not-a-hash", "x")).toBe(false);
  });
});
