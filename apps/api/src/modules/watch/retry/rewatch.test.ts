import { describe, expect, it } from "vitest";
import { lastFullRewatchAt, rewatchWindowStart, type RecordedCoverage } from "./rewatch";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 10, minute));
const span = (fromSecond: number, toSecond: number, minute: number): RecordedCoverage => ({
  fromSecond,
  toSecond,
  recordedAt: at(minute),
});

const completedAt = at(10);
const duration = 60;

describe("lastFullRewatchAt", () => {
  it("never counts the first watch, which ends at the first completion", () => {
    expect(lastFullRewatchAt([span(0, 60, 5)], [completedAt], duration)).toBeNull();
  });

  it("finds a full rewatch after the last failed retry", () => {
    const retries = [at(20), at(21), at(22)];
    const coverage = [span(0, 60, 5), span(0, 30, 25), span(30, 60, 26)];
    expect(lastFullRewatchAt(coverage, [completedAt, ...retries], duration)).toEqual(at(26));
  });

  it("does not stitch a rewatch together across a retry", () => {
    const coverage = [span(0, 60, 5), span(0, 30, 21), span(30, 60, 23)];
    expect(lastFullRewatchAt(coverage, [completedAt, at(20), at(22)], duration)).toBeNull();
  });

  it("keeps an older full rewatch when the newest window is only partly watched", () => {
    const coverage = [span(0, 60, 5), span(0, 60, 15), span(0, 20, 25)];
    expect(lastFullRewatchAt(coverage, [completedAt, at(20)], duration)).toEqual(at(15));
  });

  it("is null for a partial rewatch", () => {
    expect(lastFullRewatchAt([span(0, 59, 30)], [completedAt], duration)).toBeNull();
  });
});

describe("rewatchWindowStart", () => {
  it("is the latest boundary, or null with none", () => {
    expect(rewatchWindowStart([completedAt, at(22), at(21)])).toEqual(at(22));
    expect(rewatchWindowStart([])).toBeNull();
  });
});
