import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import type { WalletHolding, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import {
  asDisplayIdr,
  asDisplayPoints,
  formatMoney,
  formatPointsIn,
} from "@yourtal/contracts/money/format";
import { formatShortDate, type SupportedLocale } from "./wallet-format";

export interface WalletHoldingsSectionProps {
  holdings: WalletHoldings;
  locale: SupportedLocale;
  nowMs: number;
}

type Group = "freebies" | "prizes" | "entries" | "gifts";
const GROUPS: readonly Group[] = ["freebies", "prizes", "entries", "gifts"];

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
}: WalletHoldingsSectionProps) {
  const t = await getTranslations("wallet");
  const number = new Intl.NumberFormat(locale);
  const pts = (n: number) => formatPointsIn(locale, asDisplayPoints(n));
  const { cash, vouchers } = holdings;
  const money = (n: number) => (cash ? formatMoney(asDisplayIdr(n), cash.currency) : "");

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
        <Card title={t("holdings.points")}>
          <p className="text-body font-sans text-fg">{pts(holdings.points.availablePoints)}</p>
          {holdings.points.pendingPoints > 0 ? (
            <Empty text={t("holdings.onHold", { amount: pts(holdings.points.pendingPoints) })} />
          ) : null}
        </Card>

        {cash ? (
          <Card title={t("holdings.cash")}>
            <span className="w-fit rounded-full bg-canvas px-2 text-caption font-sans font-bold text-fg-muted">
              {t("holdings.cashTest")}
            </span>
            {cash.availableMinor === 0 && cash.pendingMinor === 0 ? (
              <Empty text={t("holdings.empty.cash")} />
            ) : (
              <>
                <p className="text-body font-sans text-fg">{money(cash.availableMinor)}</p>
                {cash.pendingMinor > 0 ? (
                  <Empty text={t("holdings.onHold", { amount: money(cash.pendingMinor) })} />
                ) : null}
              </>
            )}
          </Card>
        ) : null}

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
        </Card>

        <Card title={t("holdings.businessPoints")}>
          {holdings.businessPoints.length === 0 ? (
            <Empty text={t("holdings.empty.businessPoints")} />
          ) : (
            <ul className="flex flex-col gap-1">
              {holdings.businessPoints.map((b) => (
                <li key={`${b.businessId}:${b.programme}`} className="text-body-sm font-sans">
                  <span className="font-semibold text-fg">{number.format(b.points)}</span>{" "}
                  <span className="text-fg-muted">
                    {b.businessName ? `${b.programme} · ${b.businessName}` : b.programme}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {GROUPS.map((group) => (
          <Card key={group} title={t(`holdings.${group}`)}>
            {holdings[group].length === 0 ? (
              <Empty text={t(`holdings.empty.${group}`)} />
            ) : (
              <ul className="flex flex-col gap-2">{holdings[group].map(item)}</ul>
            )}
          </Card>
        ))}
      </ul>
    </section>
  );
}
