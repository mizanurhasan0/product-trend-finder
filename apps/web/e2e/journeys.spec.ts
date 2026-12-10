import { expect, test, type Browser, type Page } from "@playwright/test";

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const password = `E2e-${unique()}-pass`;

async function register(page: Page) {
  const email = `e2e-${unique()}@gpi.test`;
  await page.goto("/register");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  return email;
}

/** Opens the first scored product from the products list (needs data, e.g. `pnpm demo:load`). */
async function openFirstProduct(page: Page) {
  await page.goto("/products");
  const link = page.locator('main a[href^="/products/"]').first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}/);
  return page.url().split("/products/")[1]!.split(/[?#]/)[0]!;
}

// The API allows 10 credential requests per minute per client, so the journeys share one account
// (registered once per viewport) instead of registering in every test.
let session: string | undefined;
async function signedIn(browser: Browser): Promise<Page> {
  if (!session) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await register(p);
    session = JSON.stringify(await ctx.storageState());
    await ctx.close();
  }
  const ctx = await browser.newContext({ storageState: JSON.parse(session) });
  return ctx.newPage();
}

test.describe("user journeys", () => {
  test("registration, logout and login", async ({ page }) => {
    const email = await register(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Profile" }).click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("product research: search, detail, competitors and pricing", async ({ browser }) => {
    const page = await signedIn(browser);
    const id = await openFirstProduct(page);
    await expect(page.getByRole("heading", { name: /score breakdown/i })).toBeVisible();
    await page.goto(`/competitors?product=${id}`);
    await expect(page.getByText(/listings/i).first()).toBeVisible();
    // Competitor sales and revenue are never shown.
    await expect(page.getByText(/competitor sales and revenue are never shown/i)).toBeVisible();
    await page.goto(`/pricing?product=${id}`);
    await expect(page.getByText("Median").first()).toBeVisible();
  });

  test("trending products grid and category tabs", async ({ browser, isMobile }) => {
    const page = await signedIn(browser);
    await page.goto("/dashboard");
    const grid = page.locator("section", { has: page.locator("#trending-products") });
    await expect(grid.locator('a[href^="/products/"]').first()).toBeVisible();
    await grid.getByRole("link", { name: "View all" }).click();
    await expect(page).toHaveURL(/trend=rising/);
    // On phones the sidebar is inside the closed menu drawer.
    if (!isMobile)
      await expect(page.getByRole("link", { name: "Trending products" })).toHaveAttribute(
        "aria-current",
        "page",
      );

    await page.goto("/products");
    const tabs = page.getByRole("navigation", { name: "Category" });
    const tab = tabs.getByRole("button").nth(1);
    const label = (await tab.textContent())!.replace(/[\d\s]+$/, "");
    await tab.click();
    await expect(page).toHaveURL(/category=/);
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    // Every listed product belongs to the selected category.
    const items = page.locator("main ul.space-y-3 > li");
    await expect(items.first()).toBeVisible();
    for (const text of await items.allTextContents()) expect(text).toContain(label);
  });

  test("profit calculation is live and can be saved", async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto("/profit");
    await page.getByLabel("Selling price per unit").fill("1000");
    await page.getByLabel("Purchase price per unit").fill("400");
    await page.getByLabel("Shipping per unit").fill("50");
    await page.getByLabel("Customs / import per unit").fill("30");
    await page.getByLabel("Packaging per unit").fill("20");
    await page.getByLabel("Delivery per unit").fill("60");
    await page.getByLabel("Marketing budget (total)").fill("10000");
    await page.getByLabel("Payment gateway fee (%)").fill("2");
    await page.getByLabel("Return loss allowance (%)").fill("3");
    await page.getByLabel("Quantity (units in the batch)").fill("100");
    await expect(page.getByText("৳ 290.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Save calculation" }).click();
    await expect(page.getByRole("button", { name: /saved to your history/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Load" }).first()).toBeVisible();
  });

  test("save a product and create an alert", async ({ browser }) => {
    const page = await signedIn(browser);
    const id = await openFirstProduct(page);
    const save = page.getByRole("button", { name: /^(Save|Saved)$/ });
    if ((await save.getAttribute("aria-pressed")) !== "true") await save.click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    await page.goto("/saved");
    await expect(page.locator(`main a[href="/products/${id}"]`)).toBeVisible();

    await page.goto(`/alerts?product=${id}`);
    await page.getByLabel("Name").fill("E2E alert");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText("E2E alert")).toBeVisible();
    // The worker evaluates the new alert within seconds.
    await expect(page.getByText(/condition met|not met|no data yet/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("reports: generation is unavailable, not faked, when no AI provider is configured", async ({
    browser,
  }) => {
    test.skip(process.env.E2E_AI_ENABLED === "true", "an AI provider is configured");
    const page = await signedIn(browser);
    await page.goto("/reports");
    await expect(page.getByText("AI is not configured")).toBeVisible();
    // The product page offers no "Generate report" button either.
    await openFirstProduct(page);
    await expect(page.getByRole("button", { name: /generate report/i })).toHaveCount(0);
  });

  test("admin pages are forbidden to normal users", async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto("/admin/users");
    await expect(page.getByText("You do not have permission to view this page.")).toBeVisible();
  });
});

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("admin operations", () => {
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, "set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD");

  test("overview, users, monitoring and audit", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ADMIN_EMAIL!);
    await page.getByLabel("Password").fill(ADMIN_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Admin overview" })).toBeVisible();
    await page.goto("/admin/users");
    await expect(page.getByRole("table")).toBeVisible();
    await page.goto("/admin/monitoring");
    await expect(page.getByText(/queues/i).first()).toBeVisible();
    await page.goto("/admin/audit");
    await expect(page.getByRole("table")).toBeVisible();
  });
});
