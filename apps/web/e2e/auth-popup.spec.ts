import { expect, test, type Page } from "@playwright/test";

/**
 * GOD apps (2026-12-08): Log in and Sign up open the sign-in in a popup window and the page
 * finishes in place; a blocked popup or a small screen keeps the ordinary full-page link.
 * A finished sign-in ends on `/auth/popup-done`: the spec drives the window there itself.
 */

const SPAMBANK_SITE = "https://spambank.gaiada.com";

/** The popup's `returnTo`, and the click's id inside it. */
function popupReturn(url: string): { returnTo: string; pid: string } {
  const returnTo = new URL(url).searchParams.get("returnTo") ?? "";
  const pid = new URLSearchParams(returnTo.split("?")[1] ?? "").get("pid") ?? "";
  return { returnTo, pid };
}

/** Opens the done page in the window; the window closes under it, so its navigation never settles. */
async function finishInWindow(popup: Page, path: string) {
  await popup.goto(path, { waitUntil: "commit" }).catch(() => undefined);
}

async function blockPopups(page: Page) {
  await page.addInitScript(() => {
    window.open = () => null;
  });
}

test.describe("YourTal", () => {
  test("Log in opens a centred popup, and the page finishes in place", async ({ page }) => {
    await page.goto("/au");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.locator("header").getByRole("link", { name: "Log in", exact: true }).click(),
    ]);
    await popup.waitForURL(/\/login\?/);
    const { returnTo, pid } = popupReturn(popup.url());
    expect(returnTo.startsWith("/auth/popup-done?")).toBe(true);
    expect(pid).toMatch(/^[0-9a-f]{32}$/);

    // The page waits, inert, with a way back.
    const dialog = page.getByRole("dialog", { name: "Continue in the window that opened" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(page).toHaveURL(/\/au$/);

    // A forged answer from elsewhere is ignored.
    await page.evaluate((id) => {
      window.postMessage({ type: "god-auth-popup:done", pid: id, next: "/evil" }, "*");
    }, pid);
    await expect(dialog).toBeVisible();

    // The sign-in finishes in the window: it answers, is closed, and the page moves on.
    await Promise.all([popup.waitForEvent("close"), finishInWindow(popup, returnTo)]);
    await page.waitForURL(
      (url) => url.pathname === "/home" || url.searchParams.get("returnTo") === "/home",
    );
  });

  test("Sign up with popups blocked goes to the full page", async ({ page }) => {
    await blockPopups(page);
    await page.goto("/au");
    await page.locator("header").getByRole("link", { name: "Sign up to earn" }).click();
    await page.waitForURL(/\/register$/);
  });

  test("on a small screen it is the full page, never a popup", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/au");
    let popups = 0;
    page.on("popup", () => (popups += 1));
    await page.locator("header").getByRole("link", { name: "Sign up to earn" }).click();
    await page.waitForURL(/\/register$/);
    expect(popups).toBe(0);
  });

  test("a window closed early can be opened again or cancelled", async ({ page }) => {
    await page.goto("/au");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.locator("header").getByRole("link", { name: "Sign up to earn" }).click(),
    ]);
    await popup.waitForURL(/\/register\?/);
    await popup.close();
    const dialog = page.getByRole("dialog", { name: "The sign-in window was closed" });
    await expect(dialog).toBeVisible();
    const [again] = await Promise.all([
      page.waitForEvent("popup"),
      dialog.getByRole("button", { name: "Open it again" }).click(),
    ]);
    await again.waitForURL(/\/register\?/);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => again.isClosed()).toBe(true);
  });
});

test.describe("Spambank", () => {
  /** Spambank's website on its real origin, opening YourTal's sign-in the way the shared module does. */
  async function spambankSite(page: Page, base: string) {
    await page.route(`${SPAMBANK_SITE}/`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Spambank</title><a id="login" href="${base}/login?returnTo=%2Fmail">Log in</a>
<script>
const base = ${JSON.stringify(base)};
document.getElementById("login").addEventListener("click", (event) => {
  const pid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const done = "/auth/popup-done?" + new URLSearchParams({ pid, next: "/mail", site: "spambank" });
  const popup = window.open(base + "/login?" + new URLSearchParams({ returnTo: done, app: "spambank" }), "god-auth-" + pid, "popup=yes,width=480,height=700");
  if (!popup) return;
  event.preventDefault();
  window.addEventListener("message", (e) => {
    if (e.origin !== base || e.source !== popup || e.data?.pid !== pid) return;
    popup.close();
    document.title = "done:" + e.data.next;
  });
});
</script>`,
      }),
    );
    await page.goto(`${SPAMBANK_SITE}/`);
  }

  test("the popup shows both logos and hands the sign-in back to Spambank's site", async ({
    page,
    baseURL,
  }) => {
    await spambankSite(page, baseURL ?? "");
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.click("#login")]);
    await popup.waitForURL(/\/login\?/);
    await expect(
      popup.getByRole("heading", {
        level: 1,
        name: "Sign in to Spambank with your YourTal account",
      }),
    ).toBeVisible();
    await expect(popup.getByRole("img", { name: "Spambank and YourTal" })).toBeVisible();
    // Switching to sign-up keeps the brand.
    await expect(popup.getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      /app=spambank/,
    );

    const { returnTo } = popupReturn(popup.url());
    await Promise.all([popup.waitForEvent("close"), finishInWindow(popup, returnTo)]);
    await expect(page).toHaveTitle("done:/mail");
  });

  test("with popups blocked, the full-page sign-in is branded too", async ({ page, baseURL }) => {
    await blockPopups(page);
    await spambankSite(page, baseURL ?? "");
    await page.click("#login");
    await page.waitForURL(/\/login\?returnTo=%2Fmail$/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Sign in to Spambank with your YourTal account",
      }),
    ).toBeVisible();
    await expect(page.getByRole("img", { name: "Spambank and YourTal" })).toBeVisible();
  });

  test("an answer for an origin that is not a GOD site is never posted", async ({ page }) => {
    await page.goto("/auth/popup-done?pid=0123456789abcdef0123456789abcdef&next=%2Fmail&site=evil");
    // No opener, no listed origin: the window simply carries on to `next` (here, the sign-in for Mail).
    await page.waitForURL(/\/login\?returnTo=%2Fmail$/);
  });
});
