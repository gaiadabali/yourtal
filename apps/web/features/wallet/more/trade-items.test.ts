import { describe, expect, it } from "vitest";
import type { WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import { tradeableItems } from "./trade-items";

const holding = (id: string, title: string, state = "ready") => ({
  holdingId: id,
  title,
  state,
});

describe("tradeableItems", () => {
  it("offers ready prizes, gifts, freebies and usable vouchers, and nothing used or lapsed", () => {
    const holdings = {
      vouchers: {
        items: [
          { voucherId: "v-1", title: "Coffee voucher", status: "active" },
          { voucherId: "v-2", title: "Old voucher", status: "expired" },
          { voucherId: "v-3", merchantName: "Bean Co" },
        ],
        hasMore: false,
      },
      prizes: [holding("p-1", "Weekend away"), holding("p-2", "Done prize", "used")],
      gifts: [holding("g-1", "Free dessert")],
      freebies: [holding("f-1", "Free coffee"), holding("f-2", "Gone", "expired")],
    } as unknown as WalletHoldings;
    expect(tradeableItems(holdings).map((i) => [i.kind, i.id, i.title])).toEqual([
      ["voucher", "v-1", "Coffee voucher"],
      ["voucher", "v-3", "Bean Co"],
      ["prize", "p-1", "Weekend away"],
      ["instant_gift", "g-1", "Free dessert"],
      ["freebie", "f-1", "Free coffee"],
    ]);
  });
});
