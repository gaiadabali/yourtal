import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";

/**
 * Trading between members (docs/16 AA5): a member offers a voucher, prize or
 * instant gift to another member, named by avatar only, as a transfer or for
 * a cash price. The other member accepts or declines; every step is audited.
 * Neither side ever sees the other's real name or contacts, only the avatar.
 */
export const TRADE_ITEM_KINDS = ["voucher", "prize", "instant_gift", "freebie"] as const;
export const tradeItemKindSchema = z.enum(TRADE_ITEM_KINDS);
export type TradeItemKind = z.infer<typeof tradeItemKindSchema>;

export const tradeStateSchema = z.enum([
  "offered",
  "countered",
  "accepted",
  "declined",
  "cancelled",
  "expired",
]);
export type TradeState = z.infer<typeof tradeStateSchema>;

export const TRADE_OFFER_DAYS = 7;

/** What a swap can be: never a voucher (it keeps its one-hop gift rule). */
export const SWAP_ITEM_KINDS = ["prize", "instant_gift", "freebie"] as const;
export const swapItemKindSchema = z.enum(SWAP_ITEM_KINDS);

export const createTradeOfferSchema = z.object({
  itemKind: tradeItemKindSchema,
  /** A `reward.holding` id, or a voucher id for a voucher. */
  itemId: z.uuid(),
  recipientAvatarName: z.string().trim().min(3).max(60),
  /** Null: a transfer. A price: a sale for cash, in the region's currency. */
  priceMinor: minorUnitsSchema.nullable(),
  /** True: a swap, one prize, instant gift or freebie for one of the recipient's. Needs no price. */
  swap: z.boolean().default(false),
});
export type CreateTradeOffer = z.infer<typeof createTradeOfferSchema>;

/** The recipient's answer to a swap: one of their own holdings. */
export const counterTradeOfferSchema = z.object({
  holdingId: z.uuid(),
});
export type CounterTradeOffer = z.infer<typeof counterTradeOfferSchema>;

export const tradeOfferViewSchema = z.object({
  offerId: z.uuid(),
  direction: z.enum(["sent", "received"]),
  itemKind: tradeItemKindSchema,
  itemTitle: z.string(),
  /** The other side, by avatar name only. */
  counterpartAvatar: z.string(),
  price: z.object({ currency: currencySchema, amountMinor: minorUnitsSchema }).nullable(),
  state: tradeStateSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  /** True for a sale: the price is paid in demo cash. A giveaway moves no money. */
  simulated: z.boolean(),
  /** True for a swap: no money moves, so it is never marked as demo. */
  swap: z.boolean(),
  /** What the recipient put up against the offered item; set once they have answered. Never a user id. */
  counter: z.object({ title: z.string(), kind: swapItemKindSchema }).nullable(),
});
export type TradeOfferView = z.infer<typeof tradeOfferViewSchema>;

export const tradeAuditEventSchema = z.object({
  event: z.enum([
    "offered",
    "countered",
    "accepted",
    "declined",
    "cancelled",
    "expired",
    "delivered",
  ]),
  /** Avatar name of whoever acted; "YourTal" for the system. */
  actor: z.string(),
  at: z.iso.datetime(),
});
export type TradeAuditEvent = z.infer<typeof tradeAuditEventSchema>;

export const tradeOfferListSchema = z.object({
  /** TRADE_SWAP: the web reads the flag from here, never from its own env. */
  swapEnabled: z.boolean(),
  offers: z.array(tradeOfferViewSchema.extend({ audit: z.array(tradeAuditEventSchema) })),
});
export type TradeOfferList = z.infer<typeof tradeOfferListSchema>;

export type TradeRefusal =
  | "recipient_not_found"
  | "trade_to_self"
  | "item_not_tradeable"
  | "item_already_offered"
  | "price_needs_cash"
  | "insufficient_cash"
  | "not_open"
  | "terms_not_accepted"
  | "swap_off"
  | "swap_not_possible"
  | "item_in_handover";
