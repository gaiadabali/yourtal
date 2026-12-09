import { describe, expect, it } from "vitest";
import { upliftMinor } from "@yourtal/contracts/reward/partner-outlet";
import {
  formatMinor,
  outletLabelBase,
  outletWorth,
  parseMajorToMinor,
  upliftPreviewMinor,
} from "./wallet-money";

describe("parseMajorToMinor", () => {
  it("turns dollars into cents", () => {
    expect(parseMajorToMinor("12.50", "AUD")).toBe(1250);
    expect(parseMajorToMinor(" 5 ", "AUD")).toBe(500);
    expect(parseMajorToMinor("0.05", "AUD")).toBe(5);
    expect(parseMajorToMinor("1,250.5", "AUD")).toBe(125_050);
  });

  it("treats separators in Rupiah as thousands, never decimals", () => {
    expect(parseMajorToMinor("50.000", "IDR")).toBe(50_000);
    expect(parseMajorToMinor("1,250,000", "IDR")).toBe(1_250_000);
  });

  it("refuses what is not an exact, positive amount", () => {
    for (const bad of ["", "abc", "-5", "0", "0.00", "1.234", "1e3", "5.", ".5"]) {
      expect(parseMajorToMinor(bad, "AUD"), bad).toBeNull();
    }
    expect(parseMajorToMinor("9".repeat(20), "IDR")).toBeNull();
  });
});

describe("outlet uplift", () => {
  it("matches the contract's rule", () => {
    for (const [cash, bps, budget] of [
      [1_000, 10_000, 5_000],
      [1_000, 10_000, 300],
      [333, 2_500, 1_000],
      [999, 0, 1_000],
      [1_000, 20_000, 9_999],
    ] as const) {
      expect(upliftPreviewMinor(cash, bps, budget)).toBe(upliftMinor(cash, bps, budget));
    }
  });

  it("words 'worth up to' for each region's base amount", () => {
    expect(outletLabelBase("AUD")).toBe(100);
    expect(outletWorth(10_000, "AUD", "en-AU")).toEqual({ base: "AUD $1", worth: "AUD $2" });
    expect(outletWorth(5_000, "AUD", "en-AU")).toEqual({ base: "AUD $1", worth: "AUD $1.50" });
    const idr = outletWorth(10_000, "IDR", "id-ID");
    expect(idr.base.replace(/\s/g, " ")).toMatch(/^Rp\s?10\.000$/);
    expect(idr.worth.replace(/\s/g, " ")).toMatch(/^Rp\s?20\.000$/);
  });
});

describe("formatMinor", () => {
  it("frames cash in AUD $ for AUD and Rp for IDR", () => {
    expect(formatMinor(1250, "AUD", "en-AU")).toBe("AUD $12.50");
    expect(formatMinor(50_000, "IDR", "id-ID").replace(/\s/g, " ")).toMatch(/^Rp\s?50\.000$/);
  });
});
