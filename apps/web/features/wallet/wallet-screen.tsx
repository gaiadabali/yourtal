import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import type { PublicListing } from "@yourtal/contracts/listing";
import type { Region } from "@yourtal/contracts/region";
import type { WalletSummary } from "@yourtal/contracts/wallet/wallet";
import type { WalletHistoryEntry } from "@yourtal/contracts/wallet/history";
import type { WalletGift } from "@yourtal/contracts/wallet/wallet-gift";
import type { WalletCash, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import type { WalletActivity } from "@yourtal/contracts/reward/wallet-activity";
import { StoreVoucherCard } from "@/features/store/store-voucher-card";
import type { WalletVoucherDetail } from "./wallet-data";
import { WalletEmptyState } from "./wallet-empty-state";
import type { SupportedLocale } from "./wallet-format";
import { WalletHero } from "./wallet-hero";
import { WalletHistory, type HistoryFilter } from "./wallet-history";
import { WalletVouchers, type VoucherTab } from "./wallet-vouchers";
import { WalletGiftInbox, WalletGiftsSection } from "./wallet-gifts";
import { WalletHoldingsSection } from "./wallet-holdings";
import type { HandoverAvatar } from "./handovers/handover-avatar";

export interface WalletView {
  readonly tab: VoucherTab;
  readonly history: HistoryFilter;
  readonly historyAfter: string | null;
}

export interface WalletScreenProps {
  balance: WalletSummary;
  vouchers: WalletVoucherDetail[];
  history: WalletHistoryEntry[];
  historyNextCursor: string | null;
  nextReward: PublicListing | null;
  affordable: readonly PublicListing[];
  /** 13.20.c. Omitted in older tests: no gifts. */
  gifts?: readonly WalletGift[];
  /** docs/16 X: every kind held. Omitted when the read failed. */
  holdings?: WalletHoldings | null;
  /** The history behind each holding. Omitted or null when the read failed. */
  activity?: WalletActivity | null;
  /** WP3: the avatar the post and email claim sheets show. Omitted or null when it could not be read. */
  handoverAvatar?: HandoverAvatar | null;
  /** The tender vouchers, streamed in by the page behind its own Suspense boundary. */
  tenderSection?: ReactNode;
  view: WalletView;
  region: Region;
  nowMs: number;
  locale: SupportedLocale;
}

function isWalletEmpty(
  balance: WalletSummary,
  vouchers: WalletVoucherDetail[],
  cash: WalletCash | null,
): boolean {
  return (
    (cash === null || (cash.availableMinor === 0 && cash.pendingMinor === 0)) &&
    balance.availablePoints === 0 &&
    balance.pendingPoints === 0 &&
    balance.expiringPoints === 0 &&
    vouchers.length === 0
  );
}

export function walletHref(view: WalletView): string {
  const params = new URLSearchParams();
  if (view.tab !== "active") params.set("vouchers", view.tab);
  if (view.history !== "all") params.set("history", view.history);
  if (view.historyAfter) params.set("after", view.historyAfter);
  const qs = params.toString();
  return qs === "" ? "/wallet" : `/wallet?${qs}`;
}

/**
 * 13.19: the wallet, most useful first: the balance and the next reward,
 * active vouchers, what the viewer can get now, then the history.
 */
export async function WalletScreen({
  balance,
  vouchers,
  history,
  historyNextCursor,
  nextReward,
  affordable,
  gifts = [],
  holdings = null,
  activity = null,
  handoverAvatar = null,
  tenderSection = null,
  view,
  region,
  nowMs,
  locale,
}: WalletScreenProps) {
  const t = await getTranslations("wallet");
  const cash = holdings?.cash ?? null;
  const empty = isWalletEmpty(balance, vouchers, cash) && gifts.length === 0;
  // Awaited as calls, not JSX, so a test can render this async tree.
  const [top, holdingsSection, inbox, giftSection, voucherSection, historySection] =
    await Promise.all([
      empty ? WalletEmptyState() : WalletHero({ balance, nextReward, locale, cash }),
      holdings
        ? WalletHoldingsSection({ holdings, locale, nowMs, activity, handoverAvatar })
        : null,
      WalletGiftInbox({ gifts, locale }),
      WalletGiftsSection({ gifts, locale }),
      empty
        ? null
        : WalletVouchers({
            vouchers,
            tab: view.tab,
            tabHref: (tab) => walletHref({ ...view, tab }),
            nowMs,
            locale,
            gifts,
          }),
      empty && history.length === 0
        ? null
        : WalletHistory({
            entries: history,
            filter: view.history,
            filterHref: (filter) => walletHref({ ...view, history: filter, historyAfter: null }),
            olderHref: historyNextCursor
              ? walletHref({ ...view, historyAfter: historyNextCursor })
              : null,
            region,
            locale,
            nowMs,
          }),
    ]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-gutter-sm py-6 md:px-gutter-md">
      <h1 className="font-display text-headline font-bold text-fg">{t("screen.title")}</h1>
      {top}
      {holdingsSection}
      {tenderSection}
      {inbox}
      {voucherSection}
      {giftSection}

      {affordable.length > 0 ? (
        <section aria-labelledby="wallet-affordable" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="wallet-affordable" className="font-display text-headline font-bold text-fg">
              {t("overview.affordable")}
            </h2>
            <a
              href={`/store?max=${String(balance.availablePoints)}&sort=points_desc`}
              className="text-label font-sans font-semibold text-accent-text hover:underline"
            >
              {t("overview.seeAllAffordable")}
            </a>
          </div>
          <ul className="flex snap-x gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]">
            {affordable.map((listing) => (
              <li key={listing.id} className="w-48 shrink-0 snap-start sm:w-56">
                <StoreVoucherCard listing={listing} locale={locale} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {historySection}
    </div>
  );
}
