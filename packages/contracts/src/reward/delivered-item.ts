import * as z from "zod";
import { basketLineKindSchema } from "./reward-instrument";

/**
 * WP3-T2: one line of the basket a member holds from a campaign, as the finish screen lists it.
 * `simulated` is true only for an entry in a demo draw (a staging-simulation competition); the
 * web marks that row with the Demo badge.
 */
export const deliveredItemSchema = z.object({
  kind: basketLineKindSchema,
  title: z.string().min(1).max(80),
  quantity: z.number().int().min(1),
  simulated: z.boolean(),
});
export type DeliveredItem = z.infer<typeof deliveredItemSchema>;

export interface HeldRow {
  readonly lineNo: number;
  readonly kind: Exclude<DeliveredItem["kind"], "voucher">;
  readonly title: string;
  readonly quantity: number;
  /** The row is an entry in a competition that runs as a staging simulation. */
  readonly demoDraw: boolean;
}

export interface IssuedVoucherRow {
  readonly lineNo: number;
  readonly title: string;
}

/**
 * What a member holds from one campaign, in basket-line order. Reads held state, not what was just
 * issued, so a replayed completion lists the same lines. A voucher counts only once activated
 * (the caller passes only those); points are listed as the business points line they are.
 */
export function deliveredItemsFrom(
  held: readonly HeldRow[],
  vouchers: readonly IssuedVoucherRow[],
): DeliveredItem[] {
  const rows: { lineNo: number; item: DeliveredItem }[] = [
    ...held.map((row) => ({
      lineNo: row.lineNo,
      item: {
        kind: row.kind,
        title: row.title,
        quantity: row.quantity,
        simulated: row.kind === "competition_entry" && row.demoDraw,
      },
    })),
    ...vouchers.map((row) => ({
      lineNo: row.lineNo,
      item: { kind: "voucher" as const, title: row.title, quantity: 1, simulated: false },
    })),
  ];
  return rows.sort((a, b) => a.lineNo - b.lineNo).map((row) => row.item);
}
