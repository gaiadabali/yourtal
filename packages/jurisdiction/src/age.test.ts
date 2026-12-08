import { describe, expect, it } from "vitest";
import { ageYearsFrom, isAdultAge } from "./age";

describe("ageYearsFrom", () => {
  it("counts a birthday that already happened this year", () => {
    expect(ageYearsFrom("2008-01-01", new Date("2026-09-25T00:00:00Z"))).toBe(18);
  });

  it("does not count a birthday that has not happened yet this year", () => {
    expect(ageYearsFrom("2008-12-31", new Date("2026-09-25T00:00:00Z"))).toBe(17);
  });

  it("counts a birthday that is exactly today", () => {
    expect(ageYearsFrom("2013-09-25", new Date("2026-09-25T00:00:00Z"))).toBe(13);
  });
});

describe("isAdultAge", () => {
  it("is false under 18", () => {
    expect(isAdultAge(13)).toBe(false);
    expect(isAdultAge(17)).toBe(false);
  });

  it("is true for 18+", () => {
    expect(isAdultAge(18)).toBe(true);
    expect(isAdultAge(99)).toBe(true);
  });
});
