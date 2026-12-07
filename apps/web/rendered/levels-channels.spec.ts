import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { gotoSettled } from "./settle";

/**
 * The profile-level and participation screens in a real browser, on the stand-in data at
 * `/lab/levels/*` (the same components the app renders, with an in-memory API). Axe at both
 * widths in both themes, plus what jsdom cannot see: the switches as the browser reports them,
 * the keyboard path, focus rings, and a download.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const VIEWPORTS = { "390": { width: 390, height: 844 }, "1280": { width: 1280, height: 900 } };

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`);
}

const SCREENS = [
  {
    name: "profile",
    url: "/lab/levels/profile",
    ready: (p: Page) => p.getByRole("switch", { name: "Use my spending categories" }),
  },
  {
    name: "profile before the GOD notice",
    url: "/lab/levels/profile?variant=no-god",
    ready: (p: Page) => p.getByText("Accept the GOD notice first"),
  },
  {
    name: "profile for a teen",
    url: "/lab/levels/profile?variant=teen",
    ready: (p: Page) => p.getByText("Profiles are for adults"),
  },
  {
    name: "redeem",
    url: "/lab/levels/redeem",
    ready: (p: Page) => p.getByLabel("Your code"),
  },
  {
    name: "studio targeting and codes",
    url: "/lab/levels/studio",
    ready: (p: Page) => p.getByRole("list", { name: "Code batches for this campaign" }),
  },
] as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [width, viewport] of Object.entries(VIEWPORTS)) {
    test.describe(`levels and channels at ${width}px, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      for (const screen of SCREENS) {
        test(`${screen.name} has no axe violations`, async ({ page }) => {
          await gotoSettled(page, screen.url);
          await expect(screen.ready(page)).toBeVisible();
          expect(await violations(page)).toStrictEqual([]);
        });
      }

      test("redeem: a refusal, then the success state, have no axe violations", async ({
        page,
      }) => {
        await gotoSettled(page, "/lab/levels/redeem");
        const input = page.getByLabel("Your code");
        await expect(async () => {
          await input.fill("AAAAA22222");
          await page.getByRole("button", { name: "Check code" }).click();
          await expect(page.getByText("That code has already been used.")).toBeVisible({
            timeout: 2_000,
          });
        }).toPass({ timeout: 20_000 });
        expect(await violations(page)).toStrictEqual([]);
        await input.fill("ABCDE23456");
        await page.getByRole("button", { name: "Check code" }).click();
        await expect(page.getByText("Code accepted")).toBeVisible();
        await expect(page.getByRole("link", { name: "Take the quiz" })).toBeVisible();
        expect(await violations(page)).toStrictEqual([]);
      });
    });
  }
}

test.describe("levels and channels behaviour", () => {
  test.use({ viewport: VIEWPORTS["390"] });

  test("a switch is a real switch, works from the keyboard, and shows a focus ring", async ({
    page,
  }) => {
    await gotoSettled(page, "/lab/levels/profile");
    const spending = page.getByRole("switch", { name: "Use my spending categories" });
    await expect(spending).toHaveAttribute("aria-checked", "false");
    await expect(async () => {
      await spending.focus();
      await page.keyboard.press("Enter");
      await expect(spending).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByText("Held now: Groceries, Travel")).toBeVisible();
    await expect(page.getByText("Level 3 of 4")).toBeVisible();
    await expect(page.getByText("Your level earns +20% points on campaign rewards.")).toBeVisible();
    const outline = await spending.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe("none");
  });

  test("switches are off limits until the GOD notice is accepted", async ({ page }) => {
    await gotoSettled(page, "/lab/levels/profile?variant=no-god");
    for (const name of [
      "Use my work group",
      "Use my spending categories",
      "Use my inbox interests",
    ]) {
      await expect(page.getByRole("switch", { name })).toBeDisabled();
    }
  });

  test("a teen sees a note and no controls", async ({ page }) => {
    await gotoSettled(page, "/lab/levels/profile?variant=teen");
    await expect(page.getByText(/Teen accounts are never profiled/)).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
  });

  test("the audience estimate says 'fewer than', never the small number", async ({ page }) => {
    await gotoSettled(page, "/lab/levels/studio");
    const estimate = page.getByTestId("audience-estimate");
    await expect(estimate).toContainText("About 3,900 members");
    await expect(async () => {
      await page.getByRole("button", { name: "Managers" }).click();
      await page.getByRole("button", { name: "Travel" }).click();
      await expect(estimate).toContainText("Fewer than 10 members", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(estimate).not.toContainText(/\b[1-9]\b members/);
  });

  test("a code batch exports once, as a file download", async ({ page }) => {
    await gotoSettled(page, "/lab/levels/studio");
    const exportButton = page.getByRole("button", { name: "Export CSV for Weekend insert" });
    await expect(async () => {
      await exportButton.click();
      await expect(page.getByText(/can be downloaded once/)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download now" }).click();
    expect((await download).suggestedFilename()).toBe("participation-codes.csv");
    await expect(page.getByText("Exported")).toBeVisible();
  });

  test("the redeem screen reads in Bahasa Indonesia when the language cookie says so", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      { name: "yt_locale", value: "id-ID", url: baseURL ?? "http://127.0.0.1" },
    ]);
    await gotoSettled(page, "/lab/levels/redeem");
    await expect(page.getByLabel("Kodemu")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cek kode" })).toBeVisible();
  });
});
