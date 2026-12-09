import { describe, expect, it } from "vitest";
import { staffCashOutQuerySchema, staffCashOutRowSchema } from "./cash-outs";

const ROW = {
  requestId: "11111111-1111-4111-8111-111111111111",
  userId: "member-one",
  currency: "AUD",
  amountMinor: 5000,
  state: "paid",
  payoutStatus: "paid",
  failureCode: null,
  accountLast4: "0456",
};

describe("staffCashOutRowSchema", () => {
  it("accepts exactly the eight fields", () => {
    expect(staffCashOutRowSchema.parse(ROW)).toEqual(ROW);
    expect(Object.keys(staffCashOutRowSchema.shape).sort()).toEqual(Object.keys(ROW).sort());
  });

  it("rejects anything beyond them", () => {
    expect(staffCashOutRowSchema.safeParse({ ...ROW, region: "AU" }).success).toBe(false);
    expect(staffCashOutRowSchema.safeParse({ ...ROW, accountRef: "acct_1" }).success).toBe(false);
  });

  it("allows null payout fields (the book rail) and rejects a bad last4", () => {
    expect(
      staffCashOutRowSchema.safeParse({
        ...ROW,
        payoutStatus: null,
        failureCode: null,
        accountLast4: null,
      }).success,
    ).toBe(true);
    expect(staffCashOutRowSchema.safeParse({ ...ROW, accountLast4: "12345" }).success).toBe(false);
  });
});

describe("staffCashOutQuerySchema", () => {
  it("takes a known request state or none, and refuses the rest", () => {
    expect(staffCashOutQuerySchema.safeParse({}).success).toBe(true);
    expect(staffCashOutQuerySchema.safeParse({ state: "pending" }).success).toBe(true);
    expect(staffCashOutQuerySchema.safeParse({ state: "failed" }).success).toBe(false);
  });
});
