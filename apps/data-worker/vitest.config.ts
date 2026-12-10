import { defineConfig } from "vitest/config";

// Integration files share one database: run them one after another.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], fileParallelism: false, environment: "node" },
});
