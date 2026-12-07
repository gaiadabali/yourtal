import { describe, expect, it } from "vitest";
import {
  applyUplift,
  pointsForCompletion,
  questionShare,
  topUpPoints,
} from "./reward-for-completion";
import type { ScoringRule } from "./reward-for-completion";
import vectors from "./reward-vectors.json" with { type: "json" };

const RULES: readonly ScoringRule[] = ["base_only", "base_plus_accuracy_bonus", "per_question"];

describe("pointsForCompletion", () => {
  it("pays only the base under base_only, whatever the score", () => {
    const terms = {
      rewardPoints: 500,
      accuracyBonusPoints: 200,
      scoringRule: "base_only" as const,
    };
    expect(pointsForCompletion(terms, 3, 3)).toBe(500);
    expect(pointsForCompletion(terms, 3, 0)).toBe(500);
  });

  it("pays the bonus only on a perfect score under base_plus_accuracy_bonus", () => {
    const terms = {
      rewardPoints: 500,
      accuracyBonusPoints: 200,
      scoringRule: "base_plus_accuracy_bonus" as const,
    };
    expect(pointsForCompletion(terms, 3, 3)).toBe(700);
    expect(pointsForCompletion(terms, 3, 2)).toBe(500);
  });

  it("a Quick campaign with no questions still gets its base under either rule", () => {
    const terms = { rewardPoints: 150, accuracyBonusPoints: 0, scoringRule: "base_only" as const };
    expect(pointsForCompletion(terms, 0, 0)).toBe(150);
  });

  it("pays no bonus when no question was asked, as the ledger computes it", () => {
    const terms = {
      rewardPoints: 8,
      accuracyBonusPoints: 2,
      scoringRule: "base_plus_accuracy_bonus" as const,
    };
    expect(pointsForCompletion(terms, 0, 0)).toBe(8);
  });

  it("per_question pays each correct answer its share, and the first-attempt bonus only for a perfect first attempt", () => {
    const terms = {
      rewardPoints: 100,
      accuracyBonusPoints: 40,
      scoringRule: "per_question" as const,
    };
    expect(pointsForCompletion(terms, 5, 0)).toBe(0);
    expect(pointsForCompletion(terms, 5, 3)).toBe(60);
    expect(pointsForCompletion(terms, 3, 1)).toBe(33);
    expect(pointsForCompletion(terms, 3, 2)).toBe(66);
    expect(pointsForCompletion(terms, 3, 3)).toBe(140);
  });
});

describe("questionShare", () => {
  it("floors each share and pays exactly R for a perfect score", () => {
    expect(questionShare(100, 3, 1)).toBe(33);
    expect(questionShare(100, 3, 3)).toBe(100);
    expect(questionShare(7, 3, 2)).toBe(4);
  });

  it("clamps the score to 0..N and pays nothing with no questions", () => {
    expect(questionShare(100, 5, 9)).toBe(100);
    expect(questionShare(100, 5, -2)).toBe(0);
    expect(questionShare(100, 0, 0)).toBe(0);
  });

  it("is exact for large rewards, where float division could round up", () => {
    expect(questionShare(2 ** 50 - 1, 10, 9)).toBe(Math.floor(((2 ** 50 - 1) * 9) / 10));
    expect(questionShare(999_999_999, 7, 6)).toBe(857_142_856);
  });
});

describe("topUpPoints", () => {
  // The money property: any run of attempts pays share(best) in total, never more than R.
  it("sums to the share of the best score across every attempt order", () => {
    for (const reward of [1, 7, 100, 999]) {
      for (let count = 3; count <= 10; count += 1) {
        for (let seed = 0; seed < 200; seed += 1) {
          const scores = Array.from(
            { length: 1 + (seed % 8) },
            (_, index) => (seed * 31 + index * 17) % (count + 1),
          );
          let best = scores[0] ?? 0;
          let paid = questionShare(reward, count, best);
          for (const score of scores.slice(1)) {
            const delta = topUpPoints(reward, count, best, score);
            expect(delta).toBeGreaterThanOrEqual(0);
            paid += delta;
            best = Math.max(best, score);
          }
          expect(paid).toBe(questionShare(reward, count, best));
          expect(paid).toBeLessThanOrEqual(reward);
        }
      }
    }
  });

  it("pays nothing for an equal or lower score", () => {
    expect(topUpPoints(100, 5, 3, 3)).toBe(0);
    expect(topUpPoints(100, 5, 4, 2)).toBe(0);
    expect(topUpPoints(100, 5, 3, 5)).toBe(40);
  });
});

describe("the vectors services/ledger also runs", () => {
  it("completion", () => {
    for (const vector of vectors.completion) {
      const scoringRule = RULES.find((rule) => rule === vector.rule);
      if (scoringRule === undefined) throw new Error(`unknown rule ${vector.rule}`);
      const terms = {
        rewardPoints: vector.rewardPoints,
        accuracyBonusPoints: vector.accuracyBonusPoints,
        scoringRule,
      };
      expect(pointsForCompletion(terms, vector.asked, vector.correct), JSON.stringify(vector)).toBe(
        vector.points,
      );
    }
  });

  it("uplift", () => {
    expect(vectors.uplift.length).toBeGreaterThan(0);
    for (const vector of vectors.uplift) {
      expect(applyUplift(vector.points, vector.upliftBps), JSON.stringify(vector)).toBe(
        vector.uplifted,
      );
    }
  });

  it("top-up", () => {
    for (const vector of vectors.topUp) {
      expect(
        topUpPoints(
          vector.rewardPoints,
          vector.questionCount,
          vector.priorBestCorrect,
          vector.correct,
        ),
        JSON.stringify(vector),
      ).toBe(vector.points);
    }
  });
});
