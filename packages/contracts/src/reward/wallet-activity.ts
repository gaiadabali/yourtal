import * as z from "zod";
import { currencySchema } from "../money/money-value";
import { cashEntryKindSchema } from "./wallet-cash";

/**
 * `GET /api/wallet/activity` (docs/16 AA3): the history behind every holding
 * in one list, newest first. Cash lines are signed amounts; the other kinds
 * are events on one item (earned, sent, received, claimed, used, lapsed).
 * Points history stays on the points page, which already has it.
 */
export const HOLDING_EVENTS = [
  "earned",
  "sent",
  "received",
  "claim_started",
  "claimed",
  "used",
  "expired",
] as const;
export const holdingEventSchema = z.enum(HOLDING_EVENTS);
export type HoldingEvent = z.infer<typeof holdingEventSchema>;

export const walletActivityItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cash"),
    kind: cashEntryKindSchema,
    currency: currencySchema,
    amountMinor: z.number().int(),
    label: z.string().optional(),
    at: z.iso.datetime(),
  }),
  z.object({
    type: z.literal("item"),
    itemKind: z.enum([
      "business_points",
      "freebie",
      "prize",
      "competition_entry",
      "instant_gift",
      "voucher",
    ]),
    event: holdingEventSchema,
    title: z.string(),
    quantity: z.number().int().min(1),
    /** The other member, by avatar name, for a trade. */
    counterpartAvatar: z.string().optional(),
    at: z.iso.datetime(),
  }),
]);
export type WalletActivityItem = z.infer<typeof walletActivityItemSchema>;

export const walletActivitySchema = z.object({ items: z.array(walletActivityItemSchema) });
export type WalletActivity = z.infer<typeof walletActivitySchema>;
