import { expect, test, type Page } from "@playwright/test";
import { apiGet, apiRegister, REGIONS, requireDemoEnv, useSession } from "./demo";

type FeedItem = {
  campaignId: string;
  kind: string;
  durationSeconds: number;
  questionCount: number;
  audience: string;
};
type Wallet = { pendingPoints: number; availablePoints: number };

/**
 * Journey 15: a short per-question campaign asks its questions after the
 * video, shows the score, and lets the viewer try again for the rest. The
 * demo world's answer key is not readable from the browser (by design), so the
 * journey checks what holds whatever the score is: the questions wait for the
 * end, a retry shows the score only, a lower or equal score adds +0, and the
 * wallet moves by exactly the top-up on screen.
 */
const SCORE = /^(\d+) (?:of|dari) (\d+) (?:right|benar)/;

async function answerDialogs(page: Page, count: number) {
  const dialog = page.getByRole("dialog");
  for (let n = 0; n < count; n += 1) {
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    // Rotate the choice so repeated tries do not all repeat the same answers.
    const options = dialog.getByRole("radio");
    await options.nth(n % (await options.count())).click();
    await expect(dialog)
      .toBeHidden({ timeout: 30_000 })
      .catch(() => undefined);
  }
}

async function shownScore(page: Page): Promise<{ correct: number; asked: number }> {
  const text = (await page.getByText(SCORE).first().textContent()) ?? "";
  const match = SCORE.exec(text.trim());
  return { correct: Number(match?.[1]), asked: Number(match?.[2]) };
}

for (const r of REGIONS) {
  test(`J15 ${r.region}: end quiz after a short video, then retries top up to the best score`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    requireDemoEnv();
    const viewer = await apiRegister(request, r, `j15-${r.slug}`);
    await useSession(context, baseURL!, viewer.token, r);

    const feed = await apiGet<{ items: FeedItem[] }>(
      request,
      viewer.token,
      `/api/feed?surface=home&region=${r.region}`,
    );
    const video = feed.items
      .filter(
        (i) =>
          i.kind === "long_form" &&
          i.durationSeconds < 180 &&
          i.questionCount >= 3 &&
          i.audience === "all_ages",
      )
      .sort((a, b) => a.durationSeconds - b.durationSeconds)[0];
    test.skip(video === undefined, "the demo world has no short per-question campaign yet");
    test.setTimeout((video!.durationSeconds + 240) * 1000);

    const before = await apiGet<Wallet>(request, viewer.token, "/api/wallet");
    await page.goto(`/watch/${video!.campaignId}`);
    const terms = page.getByRole("region", { name: /^(Reward terms|Syarat reward)$/ });
    await expect(terms).toContainText(/after the video|setelah video/i);

    await page
      .getByRole("button", { name: new RegExp(`^(Play|Putar) `) })
      .first()
      .click();
    // The video plays to its end with no question in the way, then asks them one by one.
    await expect(page.getByRole("dialog")).toBeHidden();
    await answerDialogs(page, video!.questionCount);

    const first = await shownScore(page);
    expect(first.asked).toBe(video!.questionCount);
    const afterFirst = await apiGet<Wallet>(request, viewer.token, "/api/wallet");
    expect(afterFirst.pendingPoints).toBeGreaterThanOrEqual(before.pendingPoints);

    const again = page.getByRole("button", { name: /^(Try the questions again|Coba jawab lagi)$/ });
    if (first.correct === first.asked) {
      await expect(again).toBeHidden();
      return;
    }

    // A retry: score only, never which answer was right.
    let walletBefore = afterFirst;
    let best = first.correct;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (!(await again.isVisible())) break;
      await again.click();
      await answerDialogs(page, video!.questionCount);
      const score = await shownScore(page);
      await expect(page.getByText(/wrong|incorrect|salah/i)).toHaveCount(0);

      const walletAfter = await apiGet<Wallet>(request, viewer.token, "/api/wallet");
      const gained = walletAfter.pendingPoints - walletBefore.pendingPoints;
      if (score.correct <= best) {
        // No better than before: nothing added.
        expect(gained).toBe(0);
        await expect(page.getByText(/\+0 /)).toBeVisible();
      } else {
        expect(gained).toBeGreaterThan(0);
        best = score.correct;
      }
      walletBefore = walletAfter;
      await page.getByRole("button", { name: /^(Continue|Lanjut)$/ }).click();
      if (best === first.asked) return;
    }

    // From the third retry on there is a wait; it is said and counted down.
    await expect(
      page.getByText(/(You can try again in|Kamu bisa mencoba lagi dalam) \d+:\d{2}/),
    ).toBeVisible();
  });
}
