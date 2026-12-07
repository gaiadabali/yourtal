import { isFullyWatched, type CoverageInterval } from "@yourtal/contracts/watch/coverage";

export interface RecordedCoverage extends CoverageInterval {
  readonly recordedAt: Date;
}

/**
 * When this viewer last watched the whole video again, or null.
 *
 * The rewatch gate (owner decision 2026-12-04) asks for a full re-watch of
 * the SAME session after failed retries. Coverage is append-only and keeps
 * when each span was recorded, so a rewatch is a full cover made only of
 * spans recorded between two retry submissions (or after the last one).
 * Spans either side of a boundary never combine: watching half before a
 * retry and half after is not a rewatch.
 */
export function lastFullRewatchAt(
  coverage: readonly RecordedCoverage[],
  /** When the first attempt completed, then each retry's submission. */
  boundaries: readonly Date[],
  durationSeconds: number,
): Date | null {
  const edges = [...boundaries].map((at) => at.getTime()).sort((a, b) => a - b);
  for (let index = edges.length - 1; index >= 0; index -= 1) {
    const from = edges[index] ?? 0;
    const to = edges[index + 1] ?? Number.POSITIVE_INFINITY;
    const spans = coverage.filter((span) => {
      const at = span.recordedAt.getTime();
      return at > from && at <= to;
    });
    if (spans.length > 0 && isFullyWatched(spans, durationSeconds)) {
      return new Date(Math.max(...spans.map((span) => span.recordedAt.getTime())));
    }
  }
  return null;
}

/** Where a rewatch now in progress began: the latest boundary. */
export function rewatchWindowStart(boundaries: readonly Date[]): Date | null {
  if (boundaries.length === 0) return null;
  return new Date(Math.max(...boundaries.map((at) => at.getTime())));
}
