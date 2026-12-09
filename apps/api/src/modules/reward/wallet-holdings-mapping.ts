import type { Region } from "@yourtal/contracts/region";
import { basketCurrencyFor } from "@yourtal/contracts/reward/reward-basket";
import {
  cashBalanceOf,
  groupHoldings,
  walletHoldingsSchema,
  type WalletHolding,
  type WalletHoldings,
} from "@yourtal/contracts/reward/wallet-holdings";
import type { WalletVoucher } from "@yourtal/contracts/wallet/wallet";
import type { StoredCashEntry, StoredHolding } from "./persistence/holdings.repository";

export interface HoldingsSources {
  readonly region: Region;
  readonly points: { readonly availablePoints: number; readonly pendingPoints: number };
  readonly vouchers: readonly WalletVoucher[];
  readonly vouchersHasMore: boolean;
  readonly holdings: readonly StoredHolding[];
  /** Null when the cash simulation is off: the response then carries `cash: null`. */
  readonly cashEntries: readonly StoredCashEntry[] | null;
  /** OD-3: top-up is offered only when switched on. */
  readonly topUpEnabled?: boolean;
  readonly businessNames: ReadonlyMap<string, string>;
  readonly nowMs: number;
}

/**
 * docs/16 X6: one read model over the ledger, the voucher service, the
 * simulated cash ledger and `reward.holding`. Cash in another currency than
 * the region's cannot exist (the table refuses it); it is filtered anyway so
 * a sum never mixes currencies.
 */
export function toWalletHoldings(sources: HoldingsSources): WalletHoldings {
  const items: WalletHolding[] = sources.holdings.map((row) => {
    const businessName = sources.businessNames.get(row.businessId);
    return {
      holdingId: row.id,
      kind: row.kind,
      title: row.title,
      businessId: row.businessId,
      ...(businessName === undefined ? {} : { businessName }),
      quantity: row.quantity,
      state: row.state,
      earnedAt: row.earnedAt.toISOString(),
      expiresAt: row.expiresAt === null ? null : row.expiresAt.toISOString(),
      campaignId: row.campaignId,
    };
  });
  const currency = basketCurrencyFor(sources.region);
  const cash =
    sources.cashEntries === null
      ? null
      : {
          simulated: true,
          currency,
          topUpEnabled: sources.topUpEnabled === true,
          ...cashBalanceOf(
            sources.cashEntries
              .filter((entry) => entry.currency === currency)
              .map((entry) => ({
                amountMinor: entry.amountMinor,
                availableAt: entry.availableAt.toISOString(),
              })),
            sources.nowMs,
          ),
        };
  return walletHoldingsSchema.parse({
    region: sources.region,
    points: sources.points,
    cash,
    vouchers: { items: sources.vouchers, hasMore: sources.vouchersHasMore },
    ...groupHoldings(items),
  });
}
