import { defineConfig } from "@playwright/test";

/**
 * Browser end-to-end tests. They run against an already running stack (web, API, worker, analytics),
 * e.g. `pnpm dev` plus `pnpm demo:load` for data. Not part of `pnpm check`.
 *
 *   E2E_BASE_URL=http://localhost:3100 pnpm --filter @gpi/web e2e
 *
 * Uses the locally installed Google Chrome (channel "chrome"), so no browser download is needed.
 * Admin tests run only when E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD are set.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    {
      name: "mobile",
      use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
});
