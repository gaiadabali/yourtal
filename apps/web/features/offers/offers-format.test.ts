import { describe, expect, it } from "vitest";
import { parseTypedAmount } from "./offers-amount";
import { formatMinor, formatWhen, shortHash } from "./offers-format";

describe("offers-format", () => {
  it("formats an amount in the data's own currency", () => {
    expect(formatMinor(9900, "AUD", "en-AU")).toBe("AUD $99.00");
    expect(formatMinor(150000, "IDR", "id-ID")).toMatch(/^Rp\s?150\.000$/);
  });

  it("formats a date on the region's clock, not the server's", () => {
    // 04:00 UTC is 15:00 in Sydney (AEDT) and 11:00 in Jakarta.
    expect(formatWhen("2026-12-07T04:00:00.000Z", "en-AU", "AU")).toMatch(/7 Dec 2026.*3:00\s?pm/i);
    expect(formatWhen("2026-12-07T04:00:00.000Z", "en-AU", "ID")).toMatch(
      /7 Dec 2026.*11:00\s?am/i,
    );
  });

  it("shortens a 64-character hash to something readable", () => {
    expect(shortHash("a".repeat(64))).toBe("aaaaaaaaaa…aaaaaa");
    expect(shortHash("abc")).toBe("abc");
  });
});

describe("parseTypedAmount", () => {
  it("reads AUD as dollars and cents", () => {
    expect(parseTypedAmount("12.50", "AUD")).toBe(1250);
    expect(parseTypedAmount("80", "AUD")).toBe(8000);
    expect(parseTypedAmount("1,200.5", "AUD")).toBe(120050);
    expect(parseTypedAmount("12.345", "AUD")).toBeNull();
  });

  it("reads IDR as whole rupiah, accepting a dot as a thousands separator", () => {
    expect(parseTypedAmount("500000", "IDR")).toBe(500000);
    expect(parseTypedAmount("500.000", "IDR")).toBe(500000);
    expect(parseTypedAmount("12.5", "IDR")).toBe(125);
    expect(parseTypedAmount("abc", "IDR")).toBeNull();
  });

  it("refuses nothing, zero and negatives", () => {
    expect(parseTypedAmount("", "AUD")).toBeNull();
    expect(parseTypedAmount("0", "AUD")).toBeNull();
    expect(parseTypedAmount("-5", "AUD")).toBeNull();
  });
});
