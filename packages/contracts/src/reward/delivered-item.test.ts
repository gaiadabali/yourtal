import { describe, expect, it } from "vitest";
import { deliveredItemSchema, deliveredItemsFrom } from "./delivered-item";

describe("deliveredItemsFrom", () => {
  it("orders by basket line and merges activated vouchers", () => {
    const items = deliveredItemsFrom(
      [
        { lineNo: 3, kind: "freebie", title: "Free flat white", quantity: 2, demoDraw: false },
        { lineNo: 1, kind: "instant_gift", title: "Tote bag", quantity: 1, demoDraw: false },
      ],
      [{ lineNo: 2, title: "10% off" }],
    );
    expect(items.map((item) => item.kind)).toEqual(["instant_gift", "voucher", "freebie"]);
    expect(items[2]).toEqual({
      kind: "freebie",
      title: "Free flat white",
      quantity: 2,
      simulated: false,
    });
  });

  it("marks only an entry in a demo draw as simulated", () => {
    const items = deliveredItemsFrom(
      [
        { lineNo: 1, kind: "competition_entry", title: "Summer draw", quantity: 1, demoDraw: true },
        { lineNo: 2, kind: "prize", title: "Hamper", quantity: 1, demoDraw: true },
      ],
      [],
    );
    expect(items.map((item) => item.simulated)).toEqual([true, false]);
    for (const item of items) expect(deliveredItemSchema.safeParse(item).success).toBe(true);
  });

  it("is empty for nothing held", () => {
    expect(deliveredItemsFrom([], [])).toEqual([]);
  });
});
