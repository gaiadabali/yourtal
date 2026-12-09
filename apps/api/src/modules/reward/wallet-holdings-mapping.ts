import type { Region } from "@yourtal/contracts/region";
import type { WalletHoldingHandover } from "@yourtal/contracts/reward/holding-handover";
import { basketCurrencyFor } from "@yourtal/contracts/reward/reward-basket";
import {
  cashBalanceOf,
  groupHoldings,
  walletHoldingsSchema,
  type LoyaltyAccountView,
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
  /** WP3-T7: the member's loyalty accounts; absent reads as none. */
  readonly loyaltyAccounts?: readonly LoyaltyAccountView[];
  /** WP3: per holding id, how it may be used; absent while REWARD_HANDOVERS is off (no `handover` key). */
  readonly handovers?: ReadonlyMap<string, WalletHoldingHandover>;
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
    const handover = handoverOf(sources.handovers, row);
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
      ...(handover === undefined ? {} : { handover }),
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
    ...groupHoldings(items, sources.loyaltyAccounts),
  });
}

const HANDOVER_KINDS: ReadonlySet<string> = new Set(["freebie", "instant_gift", "prize"]);

/** Only a freebie, gift or prize carries one; an item with nothing recorded reads as counter only. */
function handoverOf(
  handovers: ReadonlyMap<string, WalletHoldingHandover> | undefined,
  row: StoredHolding,
): WalletHoldingHandover | undefined {
  if (handovers === undefined || !HANDOVER_KINDS.has(row.kind)) return undefined;
  return handovers.get(row.id) ?? { methods: ["counter"], claim: null };
}
