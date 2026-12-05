import { describe, expect, it } from "vitest";
import { getStudioTranslator } from "../studio-i18n";
import { computeMinBankSize, describeBankSize, evaluateBankSize } from "./question-bank-rules";

const t = getStudioTranslator("en-AU");

describe("computeMinBankSize", () => {
  it("is 3x the asked count (the anti-sharing rule)", () => {
    expect(computeMinBankSize(3)).toBe(9);
    expect(computeMinBankSize(5)).toBe(15);
    expect(computeMinBankSize(10)).toBe(30);
  });
});

describe("evaluateBankSize", () => {
  it("fails an under-sized bank and explains exactly how many more are needed", () => {
    const result = evaluateBankSize(5, 11); // asks 5, needs 15
    expect(result.requiredBankSize).toBe(15);
    expect(result.meetsRequirement).toBe(false);
    expect(describeBankSize(result, t)).toContain("Add 4 more");
    expect(describeBankSize(result, getStudioTranslator("id-ID"))).toContain("Tambahkan 4 lagi");
  });

  it("scales with the author's count", () => {
    expect(evaluateBankSize(3, 9).meetsRequirement).toBe(true);
    expect(evaluateBankSize(10, 29).meetsRequirement).toBe(false);
    expect(evaluateBankSize(10, 30).meetsRequirement).toBe(true);
  });

  it("passes a bank above the minimum, and says so", () => {
    const result = evaluateBankSize(5, 20);
    expect(result.kind).toBe("ok");
    expect(describeBankSize(result, t)).toContain("5 questions");
  });

  it("never says a short video asks no question", () => {
    expect(describeBankSize(evaluateBankSize(3, 0), t)).not.toMatch(/under a minute|no question/i);
  });
});
