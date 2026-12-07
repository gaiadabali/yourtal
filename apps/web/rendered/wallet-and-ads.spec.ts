import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { gotoSettled } from "./settle";

/**
 * Wallet holdings with the cash card and history, the avatar card on /me, the image and audio
 * players (watch page start screen and Open Viewing), and the Studio basket deposit panel and
 * format picker: laid out and axe-clean at a phone and a desktop width. Each lab page renders
 * the real component with fixtures and starts no session.
 */
const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;

const SCREENS = [
  { name: "wallet holdings with cash card and history", url: "/lab/wallet", id: "wallet-holdings" },
  { name: "avatar card", url: "/lab/avatar", id: "avatar-card" },
  { name: "image player", url: "/lab/static-ad", id: "image-player" },
  { name: "audio player", url: "/lab/static-ad", id: "audio-player" },
  { name: "image player, open viewing", url: "/lab/static-ad", id: "image-open-view" },
  { name: "audio player, open viewing", url: "/lab/static-ad", id: "audio-open-view" },
  { name: "Studio basket deposit panel", url: "/lab/studio", id: "studio-basket" },
  { name: "Studio format picker", url: "/lab/studio", id: "studio-format-picker" },
] as const;

async function noSidewaysScroll(page: Page, width: number) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport });

    for (const screen of SCREENS) {
      test(`${screen.name} fits the page and has no axe violations`, async ({ page }) => {
        await gotoSettled(page, screen.url);
        const section = page.getByTestId(screen.id);
        await expect(section).toBeVisible();
        const box = await section.boundingBox();
        expect(box, "has a layout box").not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        await noSidewaysScroll(page, viewport.width);
        const { violations } = await new AxeBuilder({ page })
          .include(`[data-testid="${screen.id}"]`)
          .withTags(WCAG_AA)
          .analyze();
        expect(violations, JSON.stringify(violations.map((v) => v.id))).toEqual([]);
      });
    }
  });
}

test("the wallet's cash card offers top up and cash out and says nothing about testing", async ({
  page,
}) => {
  await gotoSettled(page, "/lab/wallet");
  const holdings = page.getByTestId("wallet-holdings");
  await expect(holdings.getByRole("link", { name: "Top up" })).toBeVisible();
  await expect(holdings.getByRole("link", { name: "Cash out" })).toBeVisible();
  await expect(holdings).not.toContainText(/simulat|demo|test balance/i);
});

test("the image and audio players never call it a video", async ({ page }) => {
  await gotoSettled(page, "/lab/static-ad");
  for (const id of ["image-player", "audio-player", "image-open-view", "audio-open-view"]) {
    await expect(page.getByTestId(id)).not.toContainText(/video/i);
  }
  await expect(page.getByTestId("audio-open-view").getByText("Transcript")).toBeVisible();
  await expect(
    page.getByTestId("image-open-view").getByRole("img", { name: /barista/i }),
  ).toBeVisible();
});
