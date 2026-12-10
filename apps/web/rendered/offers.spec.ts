import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { gotoSettled } from "./settle";

/**
 * Competitions, the tender and the discount library (docs/16 AB): the member screens and the two
 * Studio pages, on fixture data at `/lab/offers/<screen>` (no API). Axe at WCAG 2.1 AA, 390 and
 * 1280 px, light and dark, plus the facts the unit tests cannot see in a real browser.
 *
 * Set OFFERS_SHOTS=<dir> to also write the screenshots there.
 */

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const VIEWPORTS = { "390": { width: 390, height: 844 }, "1280": { width: 1280, height: 900 } };
const SHOTS = process.env["OFFERS_SHOTS"];

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`);
}

const SCREENS = [
  { name: "competitions", ready: (p: Page) => p.getByRole("heading", { name: "Open now" }) },
  {
    name: "competition",
    ready: (p: Page) => p.getByRole("button", { name: "Enter with my avatar" }),
  },
  {
    name: "competition-email",
    ready: (p: Page) => p.getByText("The business will contact your avatar by email."),
  },
  {
    name: "competition-won",
    ready: (p: Page) => p.getByText("You won. Your prize is in your wallet."),
  },
  {
    name: "tenders",
    ready: (p: Page) => p.getByRole("link", { name: "Running shoes, size 10" }).first(),
  },
  {
    name: "tender",
    ready: (p: Page) => p.getByRole("button", { name: "Accept this offer" }).first(),
  },
  {
    name: "tender-accepted",
    ready: (p: Page) => p.getByText("Demo voucher: no payment is taken").first(),
  },
  { name: "tender-new", ready: (p: Page) => p.getByRole("button", { name: "Post tender" }) },
  { name: "library", ready: (p: Page) => p.getByText("Worth AUD $50.00").first() },
  {
    name: "library-empty",
    ready: (p: Page) => p.getByRole("heading", { name: "What are you about to buy?" }),
  },
  {
    name: "library-none",
    ready: (p: Page) => p.getByRole("heading", { name: /No coupons match/ }),
  },
  {
    name: "studio-competitions",
    ready: (p: Page) => p.getByRole("button", { name: "Create competition" }),
  },
  {
    name: "studio-competitions-closed",
    ready: (p: Page) => p.getByText("Competitions need a permit before they can run here."),
  },
  {
    name: "studio-tenders",
    ready: (p: Page) => p.getByRole("button", { name: "Send offer" }).first(),
  },
] as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [width, viewport] of Object.entries(VIEWPORTS)) {
    test.describe(`offers at ${width}px, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      for (const screen of SCREENS) {
        test(`${screen.name} has no axe violations`, async ({ page }) => {
          await gotoSettled(page, `/lab/offers/${screen.name}`);
          await expect(screen.ready(page)).toBeVisible();
          expect(await violations(page)).toStrictEqual([]);
          await shot(page, `${screen.name}-${width}-${colorScheme}`);
        });
      }
    });
  }
}

test.describe("offers behaviour", () => {
  test.use({ viewport: VIEWPORTS["1280"] });

  test("the entry form shows demo labels on simulated phone and P.O. Box", async ({ page }) => {
    await gotoSettled(page, "/lab/offers/competition");
    await expect(page.getByTestId("entry-avatar-name")).toHaveText("Brave Otter");
    // Two contact badges in the entry form, one more for the demo draw.
    await expect(page.getByText("Demo", { exact: true })).toHaveCount(3);
    await expect(
      page
        .getByText("Demo draw. The winner is picked the same way, but it runs without a permit.")
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId("seed-commitment")).toBeVisible();
  });

  test("the tender asks before accepting an offer", async ({ page }) => {
    await gotoSettled(page, "/lab/offers/tender");
    await page.getByRole("button", { name: "Accept this offer" }).first().click();
    await expect(page.getByText(/Accept Stride Sports's offer of/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Yes, accept" })).toBeVisible();
    await page.getByRole("button", { name: "Not yet" }).click();
    await expect(page.getByRole("button", { name: "Yes, accept" })).toHaveCount(0);
  });

  test("reads in Bahasa Indonesia when the language cookie says so", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      { name: "yt_locale", value: "id-ID", url: baseURL ?? "http://127.0.0.1" },
    ]);
    await gotoSettled(page, "/lab/offers/competition");
    await expect(page.getByRole("button", { name: "Ikut dengan avatarku" })).toBeVisible();
  });
});
