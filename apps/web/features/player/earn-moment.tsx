import { PointsChip } from "@yourtal/ui/points-chip";
import { formatRewardCash, type CashAmount } from "@/features/campaign/campaign-reward-cash";
import { identityCheckKey, nonEarningReasonKey } from "./non-earning-reason";
import type { DeliveredItem } from "@yourtal/contracts/reward/delivered-item";
import { IDENTITY_CHECK_REQUIRED } from "@yourtal/contracts/identity/identity-check-code";
import type { IdentityCheckStep } from "@yourtal/contracts/identity/earning-check";
import { DemoBadgeView } from "@/features/shell/demo-badge";
import { getDemoTranslator } from "@/features/shell/demo-i18n";
import { GodDrawNote } from "./god-draw-note-lazy";
import { IdentityCheckPrompt } from "./identity-check-prompt";
import { REGION_TIME_ZONE } from "@/features/region/region-time-zone";
import type { PlayerT } from "./player-format-i18n";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

/** Plain `Intl`, not next-intl's `useFormatter` — this feature keeps zero next-intl calls (6.1.d). */
function formatUnlockDate(locale: SupportedLocale, iso: string): string {
  // A fixed zone per language (en-AU is Australia, id-ID is Indonesia), so server and browser agree.
  const timeZone = locale === "id-ID" ? REGION_TIME_ZONE.ID : REGION_TIME_ZONE.AU;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(new Date(iso));
}

export interface EarnMomentProps {
  points: number;
  unlockAt: string | null;
  locale: SupportedLocale;
  /** Cash the basket paid for this watch, led with when there is some; the points chip follows. */
  cash?: CashAmount | null | undefined;
  /** The rest of the basket this member holds from the campaign; the API sends it only when handovers are on. */
  delivered?: readonly DeliveredItem[] | undefined;
}

/**
 * The real earn moment (11.5.b), replacing `CompletionHandoff`'s provisional
 * "pending" copy for this route: by the time this renders, the server has
 * already judged the session complete and the ledger has already granted —
 * `pendingPoints`/`unlockAt` come straight from `POST .../complete`'s
 * response, not from a client tally.
 */
export function EarnMoment({ points, unlockAt, locale, cash, delivered }: EarnMomentProps) {
  const t = getPlayerTranslator(locale);
  const demoLabel = getDemoTranslator(locale)("badge");

  return (
    <div
      role="status"
      className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface-raised p-6 text-center"
    >
      {cash ? (
        <>
          <p className="font-display text-headline font-bold text-fg">
            {t("earn.cashEarned", { cash: formatRewardCash(cash, locale) })}
          </p>
          <DemoBadgeView label={demoLabel} />
        </>
      ) : null}
      <PointsChip
        value={points}
        prefix="+"
        size={cash ? "md" : "lg"}
        locale={locale}
        aria-label={t("earn.earnedAriaLabel", { points })}
      />
      {unlockAt ? (
        <p className="text-sm font-sans text-fg-muted">
          {t("earn.unlocks", { date: formatUnlockDate(locale, unlockAt) })}
        </p>
      ) : null}
      {delivered !== undefined && delivered.length > 0 ? (
        <div className="flex w-full flex-col items-center gap-2">
          <p className="text-sm font-sans font-medium text-fg">{t("earn.alsoGot")}</p>
          <ul className="m-0 flex list-none flex-col items-center gap-1.5 p-0">
            {delivered.map((item, index) => (
              <li
                key={`${item.kind}-${String(index)}`}
                className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm font-sans text-fg"
              >
                <span className="text-fg-muted">{t(`earn.itemKinds.${item.kind}`)}</span>
                <span className="font-medium">{item.title}</span>
                {item.quantity > 1 ? (
                  <span className="text-fg-muted">
                    {t("earn.itemQuantity", { quantity: item.quantity })}
                  </span>
                ) : null}
                {item.simulated ? <DemoBadgeView label={demoLabel} /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {/* WP5-T3: GOD's draw entry, or the ask to set an area; nothing while it is off. */}
      <GodDrawNote locale={locale} />
    </div>
  );
}

export interface NotEarningMomentProps {
  reason: string | null;
  /** 5.9.f: what the server says is still missing; unknown (empty) asks to verify the email. */
  identityCheck?: readonly IdentityCheckStep[];
  locale: SupportedLocale;
  /** Worded for an image or audio clip; a video uses the base catalogue. */
  t?: PlayerT;
}

/** Shown when the session completed but nothing was granted (already earned, an unfunded campaign, or a ledger refusal). */
export function NotEarningMoment({
  reason,
  identityCheck,
  locale,
  t: translate,
}: NotEarningMomentProps) {
  const t = translate ?? getPlayerTranslator(locale);
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-2 rounded-lg border border-border bg-surface-raised p-6 text-center"
    >
      <p className="text-sm font-sans text-fg-muted">
        {reason === null
          ? t("earn.notEarningGeneric")
          : t(
              `refusal.reasons.${
                reason === IDENTITY_CHECK_REQUIRED
                  ? identityCheckKey(identityCheck)
                  : nonEarningReasonKey(reason)
              }`,
            )}
      </p>
      {reason === IDENTITY_CHECK_REQUIRED ? (
        <IdentityCheckPrompt missing={identityCheck ?? []} locale={locale} />
      ) : null}
    </div>
  );
}
