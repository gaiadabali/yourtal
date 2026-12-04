import type { AttemptMetrics, QuestionFunnelRow } from "@yourtal/contracts/report";

/** Per-campaign sums over people who made a first attempt (never a per-user row). */
export interface AttemptAggregates {
  readonly people: number;
  /** First attempt only. */
  readonly firstAsked: number;
  readonly firstCorrect: number;
  /** Sum over people of their best attempt's correct / asked. */
  readonly bestRatioSum: number;
  /** All counted attempts, the first included. */
  readonly attempts: number;
  /** People with at least one retry. */
  readonly retriedPeople: number;
}

export interface FunnelPositionStat {
  readonly position: number;
  readonly reached: number;
  readonly attempted: number;
  readonly correct: number;
  readonly latencyMsSum: number;
}

export const NO_ATTEMPT_METRICS: AttemptMetrics = {
  firstAttemptAccuracy: null,
  bestAttemptAccuracy: null,
  attemptsPerPerson: null,
  retriedShare: null,
};

/**
 * The retry numbers describe the retry group by difference from the rest, so
 * they are hidden while that group is a handful of people. Zero retries is
 * not a group, so it stays visible.
 */
export function deriveAttemptMetrics(agg: AttemptAggregates, floor: number): AttemptMetrics {
  if (agg.people < floor) return NO_ATTEMPT_METRICS;
  const retried = agg.retriedPeople;
  const retriedGroupSmall = retried > 0 && retried < floor;
  const restSmall = agg.people - retried > 0 && agg.people - retried < floor;
  return {
    firstAttemptAccuracy: agg.firstAsked === 0 ? null : agg.firstCorrect / agg.firstAsked,
    bestAttemptAccuracy: retriedGroupSmall ? null : agg.bestRatioSum / agg.people,
    attemptsPerPerson: retriedGroupSmall ? null : agg.attempts / agg.people,
    retriedShare: retriedGroupSmall || restSmall ? null : retried / agg.people,
  };
}

/** Indexes to hide: everything under the floor, plus the next-smallest if exactly one is hidden. */
function hiddenIndexes(values: readonly number[], floor: number): Set<number> {
  const hidden = new Set<number>();
  values.forEach((value, index) => {
    if (value < floor) hidden.add(index);
  });
  if (hidden.size === 1) {
    let next = -1;
    values.forEach((value, index) => {
      if (!hidden.has(index) && (next === -1 || value < (values[next] ?? Infinity))) next = index;
    });
    if (next !== -1) hidden.add(next);
  }
  return hidden;
}

/**
 * Per-cell floor with complementary suppression, on two populations:
 * `reached` hides a whole row; `attempted` hides the answer cells. In each,
 * a lone hidden cell takes the next-smallest with it.
 */
export function buildQuestionFunnel(
  stats: readonly FunnelPositionStat[],
  floor: number,
): QuestionFunnelRow[] {
  const sorted = [...stats].sort((a, b) => a.position - b.position);
  const reachedHidden = hiddenIndexes(
    sorted.map((s) => s.reached),
    floor,
  );
  const visible = sorted.filter((_, index) => !reachedHidden.has(index));
  const attemptedHidden = hiddenIndexes(
    visible.map((s) => s.attempted),
    floor,
  );
  const answerHidden = new Set([...attemptedHidden].map((index) => visible[index]?.position ?? -1));
  return sorted.map((s, index): QuestionFunnelRow => {
    if (reachedHidden.has(index)) {
      return {
        position: s.position,
        reached: null,
        attempted: null,
        correct: null,
        averageTimeToAnswerMs: null,
      };
    }
    if (answerHidden.has(s.position)) {
      return {
        position: s.position,
        reached: s.reached,
        attempted: null,
        correct: null,
        averageTimeToAnswerMs: null,
      };
    }
    return {
      position: s.position,
      reached: s.reached,
      attempted: s.attempted,
      correct: s.correct,
      averageTimeToAnswerMs: s.attempted === 0 ? null : Math.round(s.latencyMsSum / s.attempted),
    };
  });
}
