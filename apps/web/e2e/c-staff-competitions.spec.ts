import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { APIRequestContext, Browser, Page } from "@playwright/test";

/**
 * WP5-T4's Check, over a live api + web on this slot: an admin opens Staff > Competitions, records
 * and then revokes a permit for a real business; ops sees the list but no edit forms. Screenshots
 * at 390 and 1280 px, light and dark, each axe-checked. GOD's draw actions show only while
 * GOD_DRAW is on for the api, so they are covered by the render tests, not here.
 */
const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function apiBaseUrl(): string {
  const url = process.env["API_INTERNAL_URL"];
  if (url === undefined || url === "") throw new Error("source this worktree's .env first");
  return url;
}

interface LiveAccount {
  readonly email: string;
  readonly token: string;
}

async function registerAndLogIn(request: APIRequestContext, tag: string): Promise<LiveAccount> {
  const email = `c-staff-comp-${tag}-${Date.now()}@example.test`;
  const password = "c-staff-not-a-real-secret-1";
  const registered = await request.post(`${apiBaseUrl()}/api/auth/register`, {
    headers: { "idempotency-key": crypto.randomUUID() },
    data: {
      email,
      password,
      region: "AU",
      locale: "en-AU",
      displayName: "Staff Competitions E2E",
      dateOfBirth: "1990-01-01",
      timezone: "Australia/Sydney",
      acceptGodNotice: true,
    },
  });
  expect(registered.ok(), await registered.text()).toBeTruthy();
  const loggedIn = await request.post(`${apiBaseUrl()}/api/auth/login`, {
    data: { email, password },
  });
  expect(loggedIn.ok(), await loggedIn.text()).toBeTruthy();
  const body = (await loggedIn.json()) as { token: string };
  return { email, token: body.token };
}

function staffAdd(email: string, role: string): void {
  execFileSync("pnpm", ["staff:add", email, role], {
    cwd: REPO_ROOT,
    stdio: "pipe",
    shell: process.platform === "win32",
  });
}

async function pageAs(browser: Browser, baseURL: string, token: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addCookies([{ name: "yt_session", value: token, url: baseURL }]);
  return context.newPage();
}

async function expectAxeClean(page: Page): Promise<void> {
  const axe = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual(
    [],
  );
}

/** A real AU business, created through the real API, for the permit to name. */
async function createBusiness(request: APIRequestContext, owner: LiveAccount): Promise<string> {
  const created = await request.post(`${apiBaseUrl()}/api/businesses`, {
    headers: { cookie: `yt_session=${owner.token}`, "idempotency-key": crypto.randomUUID() },
    data: {
      legalName: "Staff Competitions E2E Pty Ltd",
      displayName: "Staff Competitions E2E Co",
      taxIdKind: "ABN",
      taxIdValue: "12345678902",
      addressState: "NSW",
      addressPostcode: "2000",
      roles: ["advertiser"],
      region: "AU",
      handle: `c-staff-comp-biz-${Date.now()}`,
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const body = (await created.json()) as { business: { id: string } };
  return body.business.id;
}

test.describe.serial("WP5-T4: staff competitions", () => {
  let admin: LiveAccount;
  let ops: LiveAccount;
  let businessId: string;

  test.beforeAll(async ({ request }) => {
    admin = await registerAndLogIn(request, "admin");
    ops = await registerAndLogIn(request, "ops");
    const owner = await registerAndLogIn(request, "owner");
    staffAdd(admin.email, "admin");
    staffAdd(ops.email, "ops");
    businessId = await createBusiness(request, owner);
  });

  test("an admin records, then revokes, a permit", async ({ browser, baseURL }) => {
    const page = await pageAs(browser, baseURL as string, admin.token);
    await page.goto("/staff/competitions");
    await expect(page.getByRole("heading", { level: 1, name: "Competitions" })).toBeVisible();
    await page.getByLabel("Business ID").fill(businessId);
    await page.getByLabel("Permit number").fill("NSW-E2E-1");
    await page.getByRole("button", { name: "Save permit" }).click();
    await expect(page.getByText("The permit was saved.")).toBeVisible();

    await page.getByLabel("Permit status").selectOption("revoked");
    await page.getByRole("button", { name: "Save permit" }).click();
    await expect(page.getByText("The permit was saved.")).toBeVisible();
    await page.close();
  });

  test("ops sees the list but no permit form", async ({ browser, baseURL }) => {
    const page = await pageAs(browser, baseURL as string, ops.token);
    const response = await page.goto("/staff/competitions");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Competitions" })).toBeVisible();
    await expect(page.getByLabel("Permit number")).toHaveCount(0);
    await page.close();
  });

  for (const width of [390, 1280]) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`competitions at ${String(width)}px, ${colorScheme}`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme });
        await context.addCookies([
          { name: "yt_session", value: admin.token, url: baseURL as string },
        ]);
        const page = await context.newPage();
        const response = await page.goto("/staff/competitions");
        expect(response?.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1, name: "Competitions" })).toBeVisible();
        await expectAxeClean(page);
        await page.screenshot({
          path: `test-results/c-staff-competitions-${String(width)}-${colorScheme}.png`,
          fullPage: true,
        });
        await context.close();
      });
    }
  }
});
