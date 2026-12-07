import { describe, expect, it } from "vitest";
import {
  checkPriceInput,
  minorToInput,
  newIdempotencyKey,
  parsePriceInput,
  votesDisplay,
} from "./reach-format";

const AUD = { currency: "AUD", minMinor: 50, maxMinor: 5000 } as const;
const IDR = { currency: "IDR", minMinor: 500, maxMinor: 50_000 } as const;

describe("minor and major units", () => {
  it("shows AUD cents as dollars and IDR as whole rupiah", () => {
    expect(minorToInput(250, "AUD")).toBe("2.50");
    expect(minorToInput(5, "AUD")).toBe("0.05");
    expect(minorToInput(1500, "IDR")).toBe("1500");
  });

  it("parses a typed amount to integer minor units without floats", () => {
    expect(parsePriceInput("2.50", "AUD")).toBe(250);
    expect(parsePriceInput("2,5", "AUD")).toBe(250);
    expect(parsePriceInput("3", "AUD")).toBe(300);
    expect(parsePriceInput("$0.29", "AUD")).toBe(29);
    // 1.15 * 100 is 114.99999999999999 as a float; the digits are split instead.
    expect(parsePriceInput("1.15", "AUD")).toBe(115);
    expect(parsePriceInput("1500", "IDR")).toBe(1500);
    expect(parsePriceInput("Rp 1.500", "IDR")).toBe(1500);
  });

  it("refuses what is not an amount", () => {
    for (const bad of ["", "abc", "-1", "1.234", "1.2.3", "1e3"]) {
      expect(parsePriceInput(bad, "AUD"), bad).toBeNull();
    }
    expect(parsePriceInput("12.5", "IDR")).toBe(125);
    expect(parsePriceInput("12x", "IDR")).toBeNull();
  });

  it("round-trips through the text a person edits", () => {
    for (const minor of [1, 99, 100, 12345]) {
      expect(parsePriceInput(minorToInput(minor, "AUD"), "AUD")).toBe(minor);
    }
    expect(parsePriceInput(minorToInput(7500, "IDR"), "IDR")).toBe(7500);
  });
});

describe("price bounds", () => {
  it("accepts a price inside the range", () => {
    expect(checkPriceInput("1.00", AUD)).toEqual({ ok: true, amountMinor: 100 });
    expect(checkPriceInput("500", IDR)).toEqual({ ok: true, amountMinor: 500 });
  });

  it("names the way a price is out of range", () => {
    expect(checkPriceInput("0.10", AUD)).toEqual({ ok: false, problem: "below" });
    expect(checkPriceInput("80", AUD)).toEqual({ ok: false, problem: "above" });
    expect(checkPriceInput("nope", AUD)).toEqual({ ok: false, problem: "invalid" });
  });
});

describe("floored vote counts", () => {
  it("never shows a number below the privacy floor", () => {
    expect(votesDisplay(null, 10)).toEqual({ kind: "floored", floor: 10 });
    expect(votesDisplay(7, 10)).toEqual({ kind: "floored", floor: 10 });
  });

  it("shows the count once it reaches the floor", () => {
    expect(votesDisplay(10, 10)).toEqual({ kind: "count", count: 10 });
    expect(votesDisplay(42, 10)).toEqual({ kind: "count", count: 42 });
  });
});

describe("idempotency keys", () => {
  it("are 32 url-safe characters and differ each time", () => {
    const a = newIdempotencyKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(a).toHaveLength(32);
    expect(newIdempotencyKey()).not.toBe(a);
  });
});
