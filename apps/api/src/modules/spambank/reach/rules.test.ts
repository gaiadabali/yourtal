import { describe, expect, it } from "vitest";
import {
  canMoveInvoice,
  canMovePayment,
  checkPrice,
  flooredCount,
  formatPrice,
  newInvoiceRef,
  payable,
  reachPayPage,
  reachSig,
  reachesThreshold,
  verifyReachSig,
  walletCreditRef,
} from "./rules";
import type { PriceRule } from "./rules";
import { SimulatedReachPaymentProvider } from "./simulated-payments";

const AU: PriceRule = {
  currency: "AUD",
  defaultMinor: 100,
  minMinor: 10,
  maxMinor: 10_000,
  invoiceTtlHours: 168,
  blockThreshold: 25,
  privacyFloor: 10,
  votesPerDay: 20,
};

describe("pay-to-reach rules", () => {
  it("keeps a member's price inside the region's bounds, whole minor units only", () => {
    expect(checkPrice(AU, 100)).toEqual({ ok: true, amountMinor: 100 });
    expect(checkPrice(AU, 9)).toEqual({ ok: false, code: "below_minimum" });
    expect(checkPrice(AU, 10_001)).toEqual({ ok: false, code: "above_maximum" });
    expect(checkPrice(AU, 1.5)).toEqual({ ok: false, code: "not_whole" });
  });

  it("only ever moves an invoice out of open, and a payment out of pending", () => {
    expect(canMoveInvoice("open", "paid")).toBe(true);
    expect(canMoveInvoice("open", "expired")).toBe(true);
    expect(canMoveInvoice("open", "void")).toBe(true);
    for (const from of ["paid", "expired", "void"] as const) {
      for (const to of ["open", "paid", "expired", "void"] as const) {
        expect(canMoveInvoice(from, to)).toBe(false);
      }
    }
    expect(canMovePayment("pending", "succeeded")).toBe(true);
    expect(canMovePayment("pending", "failed")).toBe(true);
    expect(canMovePayment("succeeded", "failed")).toBe(false);
    expect(canMovePayment("failed", "succeeded")).toBe(false);
  });

  it("treats an open invoice past its expiry as expired", () => {
    const now = new Date("2026-12-07T00:00:00Z");
    expect(payable({ status: "open", expiresAt: new Date("2026-12-08T00:00:00Z") }, now)).toBe(
      "payable",
    );
    expect(payable({ status: "open", expiresAt: now }, now)).toBe("expired");
    expect(payable({ status: "paid", expiresAt: now }, now)).toBe("paid");
    expect(payable({ status: "void", expiresAt: now }, now)).toBe("void");
  });

  it("never shows a count below the privacy floor, and never a floor below 10", () => {
    expect(flooredCount(9, 10)).toBeNull();
    expect(flooredCount(10, 10)).toBe(10);
    expect(flooredCount(9, 3)).toBeNull();
    expect(flooredCount(12, 3)).toBe(12);
  });

  it("blocks at the threshold, never below the floor of 10", () => {
    expect(reachesThreshold(24, AU)).toBe(false);
    expect(reachesThreshold(25, AU)).toBe(true);
    expect(reachesThreshold(9, { blockThreshold: 2, privacyFloor: 2 })).toBe(false);
    expect(reachesThreshold(10, { blockThreshold: 2, privacyFloor: 2 })).toBe(true);
  });

  it("makes SB- references without look-alike characters", () => {
    for (let i = 0; i < 200; i += 1) expect(newInvoiceRef()).toMatch(/^SB-[A-HJ-NP-Z2-9]{10}$/);
  });

  it("signs pay links per domain, never interchangeable with the opt-out", () => {
    const key = "k".repeat(32);
    const sig = reachSig(key, "megamart.com.au");
    expect(verifyReachSig(key, "megamart.com.au", sig)).toBe(true);
    expect(verifyReachSig(key, "other.com.au", sig)).toBe(false);
    expect(verifyReachSig(key, "megamart.com.au", "x".repeat(22))).toBe(false);
    expect(verifyReachSig(key, "megamart.com.au", "short")).toBe(false);
    expect(reachPayPage("https://yourtal.gaiada.com", key, "megamart.com.au")).toBe(
      `https://yourtal.gaiada.com/spambank/pay/megamart.com.au/${sig}`,
    );
  });

  it("writes prices without floats", () => {
    expect(formatPrice("AUD", 100)).toBe("AUD $1.00");
    expect(formatPrice("AUD", 1_234_505)).toBe("AUD $12,345.05");
    expect(formatPrice("IDR", 10_000)).toBe("Rp10.000");
  });

  it("credits the wallet once per invoice", () => {
    expect(walletCreditRef("abc")).toBe("spambank-reach:abc");
  });
});

describe("SimulatedReachPaymentProvider", () => {
  it("is refused in production", () => {
    expect(() => new SimulatedReachPaymentProvider("production")).toThrow(/refused/);
  });

  it("charges whole positive amounts only", async () => {
    const provider = new SimulatedReachPaymentProvider("staging");
    expect(provider.name).toBe("simulated");
    const base = { paymentId: "p", currency: "AUD" as const, reference: "SB-AAAAAAAAAA" };
    await expect(provider.charge({ ...base, amountMinor: 100 })).resolves.toEqual({ ok: true });
    await expect(provider.charge({ ...base, amountMinor: 0 })).resolves.toEqual({
      ok: false,
      code: "invalid_amount",
    });
  });
});
