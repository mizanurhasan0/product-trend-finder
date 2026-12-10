import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { SourcesService } from "./sources.service.js";

/** The guard runs before any database access, so stub dependencies are enough. */
function service(nodeEnv: string) {
  const config = { get: (k: string) => (k === "NODE_ENV" ? nodeEnv : undefined) };
  return new SourcesService(
    {} as never,
    {} as never,
    new Map() as never,
    {} as never,
    config as never,
  );
}

describe("demo sources in production", () => {
  it("cannot be enabled", async () => {
    await expect(
      service("production").upsert({ key: "demo_trends", status: "enabled" }, "u1"),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it("cannot receive imports", async () => {
    await expect(
      service("production").importDataset(
        "demo_marketplace",
        { country: "BD", format: "json", content: "[]" },
        "u1",
      ),
    ).rejects.toThrow(/development and demos only/);
  });
});
