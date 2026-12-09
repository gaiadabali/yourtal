import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import type { WalletHolding, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import type { WalletActivity } from "@yourtal/contracts/reward/wallet-activity";
import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import { DemoBadge } from "@/features/shell/demo-badge";
import { HoldingHandover } from "./handovers/holding-handover";
import type { HandoverAvatar } from "./handovers/handover-avatar";
import { formatShortDate, type SupportedLocale } from "./wallet-format";
import { HoldingHistory, type HistoryKind } from "./wallet-holding-history";
import { formatMinor } from "./wallet-money";

export interface WalletHoldingsSectionProps {
  holdings: WalletHoldings;
  locale: SupportedLocale;
  nowMs: number;
  /** `GET /api/wallet/activity`; null when it could not be read (no history is drawn). */
  activity?: WalletActivity | null;
  /** WP3: the member's own avatar, for the post and email claim sheets; null when it could not be read. */
  handoverAvatar?: HandoverAvatar | null;
}

type Group = "freebies" | "prizes" | "entries" | "gifts";
const GROUPS: readonly Group[] = ["freebies", "prizes", "entries", "gifts"];
const HISTORY_KIND: Record<Group, HistoryKind> = {
  freebies: "freebie",
  prizes: "prize",
  entries: "competition_entry",
  gifts: "instant_gift",
};
const MORE_HREF = {
  outlets: "/wallet/outlets",
  trades: "/wallet/trades",
  prizeVault: "/wallet/prizes",
} as const;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-4">
      <h3 className="text-body font-sans font-semibold text-fg">{title}</h3>
      {children}
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-body-sm font-sans text-fg-muted">{text}</p>;
}

/**
 * docs/16 X: every kind the member can hold, one card each, with its own
 * empty state. Cash shows only while the simulation is on (non-null).
 */
export async function WalletHoldingsSection({
  holdings,
  locale,
  nowMs,
  activity = null,
  handoverAvatar = null,
}: WalletHoldingsSectionProps) {
  const t = await getTranslations("wallet");
  const number = new Intl.NumberFormat(locale);
  const pts = (n: number) => formatPointsIn(locale, asDisplayPoints(n));
  const { cash, vouchers } = holdings;
  const money = (n: number) => (cash ? formatMinor(n, cash.currency, locale) : "");
  const moreLinks: readonly (keyof typeof MORE_HREF)[] = cash
    ? ["outlets", "trades", "prizeVault"]
    : ["trades", "prizeVault"];
  const history = (kind: HistoryKind) => (
    <HoldingHistory kind={kind} activity={activity} t={t} locale={locale} nowMs={nowMs} />
  );

  const item = (h: WalletHolding) => (
    <li key={h.holdingId} className="flex flex-col text-body-sm font-sans">
      <span className="font-semibold text-fg">
        {h.title}
        {h.quantity > 1 ? ` ${t("holdings.quantity", { count: number.format(h.quantity) })}` : ""}
      </span>
      <span className="text-fg-muted">
        {[
          h.businessName ? t("holdings.from", { business: h.businessName }) : null,
          h.state === "ready"
            ? h.expiresAt
              ? t("holdings.useBy", { date: formatShortDate(h.expiresAt, locale, nowMs) })
              : null
            : t(`holdings.state.${h.state}`),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {h.handover ? (
        <HoldingHandover
          holdingId={h.holdingId}
          title={h.title}
          usable={h.state === "ready"}
          handover={h.handover}
          avatar={handoverAvatar}
        />
      ) : null}
    </li>
  );

  return (
    <section aria-labelledby="wallet-holdings" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="wallet-holdings" className="font-display text-headline font-bold text-fg">
          {t("holdings.heading")}
        </h2>
        <p className="max-w-prose text-body font-sans text-fg-muted">{t("holdings.intro")}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cash ? (
          <Card title={t("holdings.cash")}>
            <p className="text-body font-sans text-fg">{money(cash.availableMinor)}</p>
            <DemoBadge />
            {cash.pendingMinor > 0 ? (
              <Empty text={t("holdings.onHold", { amount: money(cash.pendingMinor) })} />
            ) : null}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {cash.topUpEnabled === true ? (
                <a
                  href="/wallet/cash?do=top_up"
                  className="text-label font-sans font-semibold text-accent-text hover:underline"
                >
                  {t("holdings.topUp")}
                </a>
              ) : null}
              <a
                href="/wallet/cash?do=cash_out"
                className="text-label font-sans font-semibold text-accent-text hover:underline"
              >
                {t("holdings.cashOut")}
              </a>
            </div>
            {history("cash")}
          </Card>
        ) : null}

        <Card title={t("holdings.points")}>
          <p className="text-body font-sans text-fg">{pts(holdings.points.availablePoints)}</p>
          {holdings.points.pendingPoints > 0 ? (
            <Empty text={t("holdings.onHold", { amount: pts(holdings.points.pendingPoints) })} />
          ) : null}
          <a
            href="#wallet-history"
            className="w-fit text-label font-sans font-semibold text-accent-text hover:underline"
          >
            {t("holdings.seePointsHistory")}
          </a>
        </Card>

        <Card title={t("holdings.vouchers")}>
          {vouchers.items.length === 0 ? (
            <Empty text={t("holdings.empty.vouchers")} />
          ) : (
            <>
              <p className="text-body font-sans text-fg">
                {t(vouchers.hasMore ? "holdings.voucherCountMore" : "holdings.voucherCount", {
                  count: number.format(vouchers.items.length),
                })}
              </p>
              <a
                href="#wallet-vouchers"
                className="text-label font-sans font-semibold text-accent-text hover:underline"
              >
                {t("holdings.seeVouchers")}
              </a>
            </>
          )}
          {history("voucher")}
        </Card>

        <Card title={t("holdings.businessPoints")}>
          {holdings.businessPoints.length === 0 ? (
            <Empty text={t("holdings.empty.businessPoints")} />
          ) : (
            <ul className="flex flex-col gap-1">
              {holdings.businessPoints.map((b) => (
                <li
                  key={`${b.businessId}:${b.programme}`}
                  className="flex flex-col gap-0.5 text-body-sm font-sans"
                >
                  <span className="font-semibold text-fg">
                    {t("holdings.pointsRow", {
                      business: b.businessName ?? b.programme,
                      label: b.pointsLabel ?? t("holdings.pointsLabelDefault"),
                      points: number.format(b.points),
                    })}
                  </span>
                  {b.businessName && b.businessName !== b.programme ? (
                    <span className="text-fg-muted">{b.programme}</span>
                  ) : null}
                  {b.memberRef ? (
                    // OD-8: our number for the avatar. No input or link here asks for the member's own.
                    <span className="text-fg-muted">
                      {t("holdings.memberNumber", { ref: b.memberRef })}
                    </span>
                  ) : null}
                  {b.simulated === true ? <DemoBadge caption="loyalty" /> : null}
                </li>
              ))}
            </ul>
          )}
          {history("business_points")}
        </Card>

        {GROUPS.map((group) => (
          <Card key={group} title={t(`holdings.${group}`)}>
            {holdings[group].length === 0 ? (
              <Empty text={t(`holdings.empty.${group}`)} />
            ) : (
              <ul className="flex flex-col gap-2">{holdings[group].map(item)}</ul>
            )}
            {history(HISTORY_KIND[group])}
          </Card>
        ))}
      </ul>
      <ul className="grid gap-3 sm:grid-cols-3">
        {moreLinks.map((key) => (
          <li
            key={key}
            className="flex flex-col gap-1 rounded-card border border-border-subtle bg-surface p-4"
          >
            <a
              href={MORE_HREF[key]}
              className="text-body font-sans font-semibold text-accent-text hover:underline"
            >
              {t(`holdings.more.${key}.title`)}
            </a>
            <p className="text-body-sm font-sans text-fg-muted">{t(`holdings.more.${key}.body`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
