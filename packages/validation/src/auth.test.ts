import { describe, expect, it } from "vitest";
import { createCategorySchema, loginSchema, registerSchema } from "./index.js";

describe("auth schemas", () => {
  it("normalises email and applies the default locale", () => {
    const r = registerSchema.parse({
      email: "  Ada@Example.COM ",
      password: "correct horse battery",
      name: "Ada",
    });
    expect(r.email).toBe("ada@example.com");
    expect(r.locale).toBe("en");
  });
  it("rejects short passwords and bad emails", () => {
    expect(() => registerSchema.parse({ email: "a@b.co", password: "short", name: "A" })).toThrow();
    expect(() => loginSchema.parse({ email: "nope", password: "x" })).toThrow();
  });
});

describe("catalog schemas", () => {
  it("only allows url-safe slugs", () => {
    expect(() => createCategorySchema.parse({ slug: "Bad Slug", nameEn: "x" })).toThrow();
    expect(createCategorySchema.parse({ slug: "home-kitchen", nameEn: "Home" }).sortOrder).toBe(0);
  });
});

import { collectSchema, credentialsSchema, importSchema } from "./admin.js";

describe("admin schemas", () => {
  it("normalises collection requests", () => {
    const c = collectSchema.parse({
      country: "bd",
      keywords: ["power bank"],
      startDate: "2026-01-01",
      endDate: "2026-02-01",
    });
    expect(c.country).toBe("BD");
    expect(() => collectSchema.parse({ country: "BD", keywords: [] })).toThrow();
    expect(() =>
      collectSchema.parse({
        country: "BD",
        keywords: ["x"],
        startDate: "2026-03-01",
        endDate: "2026-02-01",
      }),
    ).toThrow();
  });
  it("caps import size and requires a format", () => {
    expect(() => importSchema.parse({ country: "BD", format: "xml", content: "x" })).toThrow();
    expect(() =>
      importSchema.parse({ country: "BD", format: "csv", content: "x".repeat(10_000_001) }),
    ).toThrow();
  });
  it("defaults the credential label", () => {
    expect(credentialsSchema.parse({ values: { apiKey: "k" } }).label).toBe("default");
  });
});
