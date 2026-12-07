import type { WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import type { TradeItemKind } from "@yourtal/contracts/reward/trade";

export interface TradeItemOption {
  /** `kind:id`, the select's value. */
  key: string;
  kind: TradeItemKind;
  /** A `reward.holding` id, or the voucher id for a voucher. */
  id: string;
  title: string;
}

/**
 * What a member could put in an offer: ready prizes, instant gifts and freebies, and vouchers still
 * usable. The API has the last word (`item_not_tradeable`); this only keeps the list sensible.
 */
export function tradeableItems(holdings: WalletHoldings): TradeItemOption[] {
  const fromHoldings = (kind: TradeItemKind, rows: WalletHoldings["prizes"]): TradeItemOption[] =>
    rows
      .filter((row) => row.state === "ready")
      .map((row) => ({
        key: `${kind}:${row.holdingId}`,
        kind,
        id: row.holdingId,
        title: row.title,
      }));
  const vouchers: TradeItemOption[] = holdings.vouchers.items
    .filter((v) => v.status === undefined || v.status === "active")
    .map((v) => ({
      key: `voucher:${v.voucherId}`,
      kind: "voucher" as const,
      id: v.voucherId,
      title: v.title ?? v.merchantName ?? "",
    }))
    .filter((v) => v.title !== "");
  return [
    ...vouchers,
    ...fromHoldings("prize", holdings.prizes),
    ...fromHoldings("instant_gift", holdings.gifts),
    ...fromHoldings("freebie", holdings.freebies),
  ];
}
