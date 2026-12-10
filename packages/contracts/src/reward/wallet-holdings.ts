import * as z from "zod";
import { minorUnitsSchema, pointsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { regionSchema } from "../region/region";
import { walletVoucherSchema } from "../wallet/wallet";
import { walletHoldingHandoverSchema } from "./holding-handover";
import { holdingKindSchema, type HoldingKind } from "./reward-instrument";

/**
 * `GET /api/wallet/holdings` (docs/16 X6): everything a member holds, in one
 * read, grouped by kind. Points come from the ledger, vouchers from the
 * voucher service, cash from the simulated cash ledger, and the rest from
 * `reward.holding`. `GET /api/wallet` keeps its own shape.
 */
export const holdingStateSchema = z.enum(["ready", "used", "expired", "void"]);
export type HoldingState = z.infer<typeof holdingStateSchema>;

export const walletHoldingSchema = z.object({
  holdingId: z.uuid(),
  kind: holdingKindSchema,
  title: z.string(),
  businessId: z.string().min(1),
  /** The business's own display name; absent when it could not be read. */
  businessName: z.string().optional(),
  quantity: z.number().int().min(1),
  state: holdingStateSchema,
  earnedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  campaignId: z.uuid().nullable(),
  /**
   * WP3: how this freebie, gift or prize may be received and the claim so far. Present only
   * while REWARD_HANDOVERS is on, and only on those three kinds.
   */
  handover: walletHoldingHandoverSchema.optional(),
});
export type WalletHolding = z.infer<typeof walletHoldingSchema>;

/** Simulated cash (X5). Absent from the response entirely when the simulation is off. */
export const walletCashSchema = z.object({
  simulated: z.literal(true),
  currency: currencySchema,
  availableMinor: minorUnitsSchema,
  /** Still in the trust tier's holdback, as points are. */
  pendingMinor: minorUnitsSchema,
  /** OD-3: whether the wallet may offer a top-up; absent reads as no. */
  topUpEnabled: z.boolean().optional(),
});
export type WalletCash = z.infer<typeof walletCashSchema>;

/** A business's own loyalty points, summed per programme over ready holdings. */
export const walletBusinessPointsSchema = z.object({
  businessId: z.string().min(1),
  businessName: z.string().optional(),
  programme: z.string(),
  points: pointsSchema,
  /** WP3-T7: the scheme's own word for its points ("stamps"); absent means "points". */
  pointsLabel: z.string().optional(),
  /**
   * WP3-T7: the account's number, issued by us and held in the avatar's name (OD-8). Never the
   * member's own loyalty number. Absent for points held before loyalty accounts existed.
   */
  memberRef: z.string().optional(),
  /** WP3-T7: true when the points sit on the demo partner ledger (nothing reaches a real scheme). */
  simulated: z.boolean().optional(),
});
export type WalletBusinessPoints = z.infer<typeof walletBusinessPointsSchema>;

export const walletHoldingsSchema = z.object({
  region: regionSchema,
  points: z.object({ availablePoints: pointsSchema, pendingPoints: pointsSchema }),
  cash: walletCashSchema.nullable(),
  vouchers: z.object({ items: z.array(walletVoucherSchema), hasMore: z.boolean() }),
  businessPoints: z.array(walletBusinessPointsSchema),
  freebies: z.array(walletHoldingSchema),
  prizes: z.array(walletHoldingSchema),
  entries: z.array(walletHoldingSchema),
  gifts: z.array(walletHoldingSchema),
});
export type WalletHoldings = z.infer<typeof walletHoldingsSchema>;

/** Which response group each holding kind lands in. */
export const HOLDING_GROUP: Readonly<
  Record<Exclude<HoldingKind, "business_points">, "freebies" | "prizes" | "entries" | "gifts">
> = {
  freebie: "freebies",
  prize: "prizes",
  competition_entry: "entries",
  instant_gift: "gifts",
};

export interface GroupedHoldings {
  readonly businessPoints: WalletBusinessPoints[];
  readonly freebies: WalletHolding[];
  readonly prizes: WalletHolding[];
  readonly entries: WalletHolding[];
  readonly gifts: WalletHolding[];
}

/**
 * One avatar-held loyalty account (WP3-T7, OD-8): our own member number for a business's scheme,
 * read back for the wallet. Never the member's own loyalty number.
 */
export interface LoyaltyAccountView {
  readonly businessId: string;
  /** The scheme's name, which is the basket line's title. */
  readonly programme: string;
  readonly pointsLabel: string;
  readonly memberRef: string;
}

/**
 * Splits holdings into the response's groups, newest first within each.
 * Business points are summed per business and programme, ready rows only:
 * used or lapsed points are not a balance. A scheme with a loyalty account also carries its
 * label and member number, and `simulated: true`.
 */
export function groupHoldings(
  holdings: readonly WalletHolding[],
  accounts: readonly LoyaltyAccountView[] = [],
): GroupedHoldings {
  const sorted = [...holdings].sort((a, b) => b.earnedAt.localeCompare(a.earnedAt));
  const lists: Record<"freebies" | "prizes" | "entries" | "gifts", WalletHolding[]> = {
    freebies: [],
    prizes: [],
    entries: [],
    gifts: [],
  };
  const totals = new Map<string, WalletBusinessPoints>();
  for (const holding of sorted) {
    if (holding.kind !== "business_points") {
      lists[HOLDING_GROUP[holding.kind]].push(holding);
      continue;
    }
    if (holding.state !== "ready") continue;
    const key = `${holding.businessId}\u0000${holding.title}`;
    const current = totals.get(key);
    const account = accounts.find(
      (row) => row.businessId === holding.businessId && row.programme === holding.title,
    );
    totals.set(key, {
      businessId: holding.businessId,
      ...(holding.businessName === undefined ? {} : { businessName: holding.businessName }),
      programme: holding.title,
      points: pointsSchema.parse((current?.points ?? 0) + holding.quantity),
      ...(account === undefined
        ? {}
        : { pointsLabel: account.pointsLabel, memberRef: account.memberRef, simulated: true }),
    });
  }
  return { businessPoints: [...totals.values()], ...lists };
}

/** One simulated cash ledger row, as the reader returns it. */
export interface CashSimEntry {
  readonly amountMinor: number;
  readonly availableAt: string;
}

/** Sums the simulated cash ledger into what is available now and what is still held back. */
export function cashBalanceOf(
  entries: readonly CashSimEntry[],
  nowMs: number,
): { availableMinor: number; pendingMinor: number } {
  let total = 0;
  let heldBack = 0;
  for (const entry of entries) {
    total += entry.amountMinor;
    if (entry.amountMinor > 0 && Date.parse(entry.availableAt) > nowMs)
      heldBack += entry.amountMinor;
  }
  // A reversal comes off the balance at once, held-back earnings first.
  const net = Math.max(0, total);
  const pendingMinor = Math.min(net, heldBack);
  return { availableMinor: net - pendingMinor, pendingMinor };
}
