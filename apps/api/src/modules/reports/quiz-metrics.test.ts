import { describe, expect, it } from "vitest";
import { buildQuestionFunnel, deriveAttemptMetrics } from "./quiz-metrics";
import type { AttemptAggregates, FunnelPositionStat } from "./quiz-metrics";
import { rollUpBrand } from "./brand-roll-up";

const agg = (over: Partial<AttemptAggregates> = {}): AttemptAggregates => ({
  people: 20,
  firstAsked: 100,
  firstCorrect: 62,
  bestRatioSum: 18.2,
  attempts: 30,
  retriedPeople: 10,
  ...over,
});

const stat = (position: number, reached: number, attempted = reached): FunnelPositionStat => ({
  position,
  reached,
  attempted,
  correct: Math.floor(attempted / 2),
  latencyMsSum: attempted * 4000,
});

describe("deriveAttemptMetrics", () => {
  it("computes first-try, best-try, attempts per person and retried share", () => {
    const m = deriveAttemptMetrics(agg(), 10);
    expect(m.firstAttemptAccuracy).toBeCloseTo(0.62);
    expect(m.bestAttemptAccuracy).toBeCloseTo(0.91);
    expect(m.attemptsPerPerson).toBe(1.5);
    expect(m.retriedShare).toBe(0.5);
  });

  it("hides everything below the floor, teen floor 20", () => {
    expect(deriveAttemptMetrics(agg({ people: 9 }), 10).firstAttemptAccuracy).toBeNull();
    expect(deriveAttemptMetrics(agg({ people: 19 }), 20).firstAttemptAccuracy).toBeNull();
    expect(deriveAttemptMetrics(agg({ people: 20 }), 20).firstAttemptAccuracy).not.toBeNull();
  });

  it("hides retry numbers while a few people retried, keeps first-try", () => {
    const m = deriveAttemptMetrics(agg({ retriedPeople: 3 }), 10);
    expect(m.firstAttemptAccuracy).not.toBeNull();
    expect(m.bestAttemptAccuracy).toBeNull();
    expect(m.attemptsPerPerson).toBeNull();
    expect(m.retriedShare).toBeNull();
  });

  it("hides only the share when a few people did not retry; zero retries stays visible", () => {
    const rest = deriveAttemptMetrics(agg({ retriedPeople: 15 }), 10);
    expect(rest.retriedShare).toBeNull();
    expect(rest.bestAttemptAccuracy).not.toBeNull();
    const none = deriveAttemptMetrics(agg({ retriedPeople: 0, attempts: 20 }), 10);
    expect(none.retriedShare).toBe(0);
    expect(none.attemptsPerPerson).toBe(1);
  });
});

describe("buildQuestionFunnel", () => {
  it("shows every cell when all positions clear the floor, with average time", () => {
    const rows = buildQuestionFunnel([stat(0, 30), stat(1, 20, 16)], 10);
    expect(rows[1]).toStrictEqual({
      position: 1,
      reached: 20,
      attempted: 16,
      correct: 8,
      averageTimeToAnswerMs: 4000,
    });
  });

  it("hides a row under the floor and, being alone, the next-smallest as well", () => {
    const rows = buildQuestionFunnel([stat(0, 30), stat(1, 25), stat(2, 4)], 10);
    expect(rows.map((r) => r.reached)).toStrictEqual([30, null, null]);
    expect(rows[1]?.attempted).toBeNull();
  });

  it("does not add a second hidden row when two are already hidden", () => {
    const rows = buildQuestionFunnel([stat(0, 30), stat(1, 3), stat(2, 4)], 10);
    expect(rows.map((r) => r.reached)).toStrictEqual([30, null, null]);
  });

  it("hides the answer cells, with their neighbour, when few answered in time", () => {
    const rows = buildQuestionFunnel([stat(0, 30, 28), stat(1, 25, 5), stat(2, 22, 20)], 10);
    expect(rows.map((r) => r.reached)).toStrictEqual([30, 25, 22]);
    expect(rows.map((r) => r.attempted)).toStrictEqual([28, null, null]);
    expect(rows[1]?.averageTimeToAnswerMs).toBeNull();
  });

  it("uses the teen floor of 20 per cell", () => {
    const rows = buildQuestionFunnel([stat(0, 30), stat(1, 19), stat(2, 25)], 20);
    expect(rows.map((r) => r.reached)).toStrictEqual([30, null, null]);
  });

  it("sorts by position", () => {
    expect(
      buildQuestionFunnel([stat(2, 20), stat(0, 20)], 10).map((r) => r.position),
    ).toStrictEqual([0, 2]);
  });
});

describe("rollUpBrand", () => {
  it("leaves out a campaign under its own floor, teen needing 20", () => {
    const report = rollUpBrand(
      [
        {
          audience: "all_ages",
          format: "video",
          aggregates: agg({ people: 12, retriedPeople: 0, attempts: 12 }),
        },
        { audience: "teen", format: "video", aggregates: agg({ people: 19 }) },
      ],
      true,
    );
    if (report.suppressed) throw new Error("expected a roll-up");
    expect(report.campaigns).toBe(1);
    expect(report.participants).toBe(12);
  });

  it("is suppressed with the teen floor when nothing qualifies and the business has a teen campaign", () => {
    expect(
      rollUpBrand(
        [{ audience: "all_ages", format: "video", aggregates: agg({ people: 4 }) }],
        true,
      ),
    ).toStrictEqual({
      suppressed: true,
      floor: 20,
    });
    expect(rollUpBrand([], false)).toStrictEqual({ suppressed: true, floor: 10 });
  });

  it("splits the roll-up by format, each from its own included campaigns", () => {
    const report = rollUpBrand(
      [
        { audience: "all_ages", format: "video", aggregates: agg() },
        { audience: "all_ages", format: "image", aggregates: agg({ firstCorrect: 38 }) },
        { audience: "all_ages", format: "image", aggregates: agg({ firstCorrect: 38 }) },
        { audience: "all_ages", format: "audio", aggregates: agg({ people: 4 }) },
      ],
      false,
    );
    if (report.suppressed) throw new Error("expected a roll-up");
    expect(report.campaigns).toBe(3);
    expect(report.byFormat?.map((row) => [row.format, row.campaigns, row.participants])).toEqual([
      ["video", 1, 20],
      ["image", 2, 40],
    ]);
    expect(report.byFormat?.[1]?.firstAttemptAccuracy).toBeCloseTo(0.38);
    // A Short is its own bucket.
    const withShort = rollUpBrand(
      [{ audience: "all_ages", format: "short", aggregates: agg() }],
      false,
    );
    if (withShort.suppressed) throw new Error("expected a roll-up");
    expect(withShort.byFormat?.map((row) => row.format)).toEqual(["short"]);
  });

  it("sums the included campaigns", () => {
    const report = rollUpBrand(
      [
        { audience: "all_ages", format: "video", aggregates: agg() },
        { audience: "all_ages", format: "video", aggregates: agg({ firstCorrect: 38 }) },
      ],
      false,
    );
    if (report.suppressed) throw new Error("expected a roll-up");
    expect(report.participants).toBe(40);
    expect(report.firstAttemptAccuracy).toBeCloseTo(0.5);
  });
});
