import type { Campaign } from "@yourtal/contracts/campaign";
import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { Card, CardContent } from "@yourtal/ui/card";
import {
  describeQuestionCount,
  describeScoringRule,
} from "@/features/campaign/campaign-scoring-copy";
import { buildOpenViewSignupHref } from "@/features/open-view/open-view-signup-href";
import { formatKey } from "./public-format-keys";
import { getPublicTranslator } from "./public-i18n";
import { PublicFact } from "./public-fact";
import { PublicCtaLink } from "./public-cta-link";
import { computeCampaignRewardFacts } from "./public-reward-facts";
import type { PublicLocaleConfig } from "./public-locale";

export interface PublicCampaignContentProps {
  campaign: Campaign;
  /** This campaign's real `CampaignTerms.accuracyBonusPoints`, or `0` when the page had no terms to read (11.5.a: never a fabricated split). */
  accuracyBonusPoints: number;
  locale: PublicLocaleConfig;
  merchantHref: string;
  /** `/[locale]/c/[campaignId]/watch` — Open Viewing (YT-0432/11.2.b). Only ever rendered as a link when the campaign is live, has opted into Open Viewing, AND is rated all_ages; see `PublicCampaignLiveFacts`. */
  watchHref: string;
}

/**
 * The public campaign landing page's body (YT-0431). Mirrors the fact set
 * `CampaignEntryCard` (`apps/web/features/campaign/campaign-entry-card.tsx`)
 * shows a logged-in user — duration, data cost, base reward, accuracy
 * bonus, question count, scoring rule — reusing its pure formatters
 * (`campaign-format.ts`, `campaign-reward-split.ts`, `campaign-scoring-copy.ts`
 * via `public-reward-facts.ts`) rather than rebuilding them, per this
 * ticket's brief. What is different on purpose:
 *
 * - The primary action is still signing up, named honestly against the
 *   actual reward and duration (`public-reward-facts.ts`). A second,
 *   deliberately less prominent action — "watch without signing up" — now
 *   also exists, into Open Viewing (YT-0432, anonymous full playback,
 *   `/[locale]/c/[campaignId]/watch`): this page previously said that
 *   route "is not built yet"; it is, as of that ticket.
 * - A campaign that is not `status === "active"` still gets a real page
 *   (`public-campaign-data.ts`'s `listPublicCampaigns` keeps every status in
 *   `generateStaticParams`, docs/11-seo-aeo-geo.md §2.3's "never 404 a
 *   previously-indexed page" principle) but shows a plain notice instead of
 *   the reward facts and sign-up call to action, which would otherwise
 *   advertise a reward that is no longer obtainable — the CTA promise stays
 *   honest by not being shown at all rather than being shown stale.
 */
export function PublicCampaignContent({
  campaign,
  accuracyBonusPoints,
  locale,
  merchantHref,
  watchHref,
}: PublicCampaignContentProps) {
  const t = getPublicTranslator(locale.intlLocale);
  const isLive = campaign.status === "active";

  return (
    <Card>
      <CardContent className="flex flex-col gap-6 p-6">
        <header className="flex flex-col gap-1">
          <p className="text-xs uppercase tracking-wide text-fg-subtle">
            {t(formatKey("campaign.eyebrow", adFormatOf(campaign)))}
          </p>
          <a href={merchantHref} className="text-xs text-fg-subtle hover:underline">
            {campaign.merchantName}
          </a>
          <h1 className="text-xl font-semibold text-fg">{campaign.title}</h1>
          <p className="text-sm text-fg-muted">{campaign.synopsis}</p>
        </header>

        {isLive ? (
          <PublicCampaignLiveFacts
            campaign={campaign}
            accuracyBonusPoints={accuracyBonusPoints}
            locale={locale}
            watchHref={watchHref}
          />
        ) : (
          <p className="rounded-md bg-surface-raised px-3 py-2 text-sm text-fg-muted">
            {t("campaign.notLiveNotice")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

interface PublicCampaignLiveFactsProps {
  campaign: Campaign;
  accuracyBonusPoints: number;
  locale: PublicLocaleConfig;
  watchHref: string;
}

/** The reward facts, sign-up call to action, and Open Viewing link — only ever rendered for a currently live campaign. */
function PublicCampaignLiveFacts({
  campaign,
  accuracyBonusPoints,
  locale,
  watchHref,
}: PublicCampaignLiveFactsProps) {
  const t = getPublicTranslator(locale.intlLocale);
  const facts = computeCampaignRewardFacts(campaign, accuracyBonusPoints, locale);
  const format = adFormatOf(campaign);
  // 11.2.b: F8's own rule — only an opted-in, all_ages campaign ever plays
  // logged out. Every other live campaign shows its terms honestly but
  // offers no anonymous path, only a sign-in prompt.
  const openViewEligible = campaign.openViewing && campaign.audience === "all_ages";
  // 11.2.b: "sign-up returns to the same campaign" — the SAME returnTo
  // Open Viewing's own signup prompts build (`/watch/{campaignId}`, the
  // real in-app watch route since 11.5.a), reused for the PRIMARY sign-up
  // CTA too rather than a bare sign-up link that lands nowhere in
  // particular.
  const signupHref = buildOpenViewSignupHref(campaign.id);

  return (
    <>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PublicFact label={t("campaign.durationLabel")} value={facts.durationLabel} />
        <PublicFact label={t("campaign.dataCostLabel")} value={facts.dataCostLabel} />
        <PublicFact
          label={t("campaign.rewardLabel")}
          value={facts.baseRewardLabel}
          valueClassName="text-reward"
        />
        {facts.accuracyBonusLabel !== null ? (
          <PublicFact
            label={t("campaign.accuracyBonusLabel")}
            value={facts.accuracyBonusLabel}
            valueClassName="text-reward"
          />
        ) : null}
        <PublicFact
          label={t("campaign.questionsLabel")}
          value={describeQuestionCount(campaign.questionCount, locale.intlLocale)}
        />
        <PublicFact
          label={t("campaign.scoringLabel")}
          value={describeScoringRule(campaign.scoringRule, locale.intlLocale)}
        />
      </dl>

      <div className="flex flex-col gap-2 rounded-md bg-surface px-3 py-3">
        <p className="text-sm font-medium text-fg">{t("campaign.ctaHeading")}</p>
        <p className="text-sm text-fg-muted">
          {facts.accuracyBonusLabel === null
            ? t(formatKey("campaign.ctaBody", format), {
                duration: facts.durationLabel,
                reward: facts.baseRewardLabel,
              })
            : t(formatKey("campaign.ctaBodyWithBonus", format), {
                duration: facts.durationLabel,
                reward: facts.baseRewardLabel,
                bonus: facts.accuracyBonusLabel,
              })}
        </p>
      </div>

      <p className="text-xs text-fg-subtle">{t("campaign.honestyNote")}</p>

      <div className="flex flex-col items-start gap-2">
        <PublicCtaLink href={signupHref}>{t("campaign.ctaButton")}</PublicCtaLink>
        {openViewEligible ? (
          // Deliberately a plain, less prominent link, not a second
          // PublicCtaLink — signing up stays the one primary action per
          // YT-0411's "single primary action" rule; this is the honest
          // secondary path into Open Viewing (YT-0432), not an equally
          // weighted choice.
          <a
            href={watchHref}
            className="text-sm text-fg-muted underline decoration-dotted underline-offset-2 hover:text-fg"
          >
            {t(formatKey("campaign.watchAnonymouslyCta", format))}
          </a>
        ) : (
          <p className="text-sm text-fg-subtle">
            {t(formatKey("campaign.signInToWatchNote", format))}
          </p>
        )}
      </div>
    </>
  );
}
