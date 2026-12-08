import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gotoSettled } from "./settle";

/**
 * docs/16 AC: help, terms and privacy say YourTal is 18+ only, in both regions, and
 * describe no under-18 mode. Laid out and axe-clean at a phone and a desktop width.
 */
const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;
const PAGES = ["/au/help", "/au/terms", "/au/privacy", "/id/help", "/id/terms", "/id/privacy"];

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport });

    for (const url of PAGES) {
      test(`${url} says 18 and over, fits the page and has no axe violations`, async ({ page }) => {
        await gotoSettled(page, url);
        const main = page.locator("main");
        await expect(main).toContainText("18");
        await expect(main).not.toContainText(/teen|guardian|parental|remaja|wali\b/i);
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
        expect(violations, JSON.stringify(violations.map((v) => v.id))).toEqual([]);
      });
    }
  });
}
