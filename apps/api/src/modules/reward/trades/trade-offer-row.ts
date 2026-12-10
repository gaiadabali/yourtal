import type { Region } from "@yourtal/contracts/region";
import type { TradeItemKind, TradeState } from "@yourtal/contracts/reward/trade";

export type OfferRow = {
  id: string;
  region: Region;
  from_user: string;
  to_user: string;
  item_kind: TradeItemKind;
  holding_id: string | null;
  voucher_id: string | null;
  item_title: string;
  currency: string | null;
  price_minor: string | null;
  state: TradeState;
  swap: boolean;
  created_at: Date;
  expires_at: Date;
  resolved_at: Date | null;
};

/** The holding the recipient put up against a swap (`reward.trade_counter`). */
export type CounterRow = {
  offer_id: string;
  counter_holding_id: string;
  counter_title: string;
  counter_kind: "prize" | "instant_gift" | "freebie";
};

/** An offer still waiting for a reply: `countered` is a swap the sender has yet to decide. */
export const OPEN_STATES = ["offered", "countered"] as const;
