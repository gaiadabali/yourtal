import { randomUUID } from "node:crypto";
import { errAsync, okAsync } from "neverthrow";
import type { Question } from "@yourtal/contracts/question/question";
import type { GrantTopUpRequest, TopUp } from "@yourtal/contracts/ledger-internal/rewards";
import { ledgerError, type LedgerErrorCode } from "@yourtal/contracts/ledger-internal/ledger-error";
import type { HoldRequest } from "@yourtal/contracts/ledger-internal/funding";
import { toPoints } from "@yourtal/contracts/money";
import { DEFAULT_QUIZ_RETRY_POLICY } from "@yourtal/contracts/watch/quiz-retry";
import { questionShare } from "@yourtal/contracts/watch/reward-for-completion";
import type {
  FirstAttemptInput,
  OpenRetryInput,
  QuizAttemptRepository,
  QuizAttemptRow,
  TopUpState,
} from "../quiz-attempt.repository";
import type { ScoredRetryAnswer } from "../retry-questions";

/** A multiple-choice question whose third option is right. */
export function multipleChoice(campaignId: string, index: number): Question {
  const options = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  return {
    id: randomUUID(),
    campaignId,
    type: "multiple_choice",
    prompt: `Question ${String(index)}?`,
    timerSeconds: 30,
    answerableAfterSeconds: 0,
    options: options.map((id, n) => ({ id, label: `Option ${String(n)}` })),
    correctOptionId: options[2] ?? "",
  };
}

/** `watch.quiz_attempt` in memory, with the same once-only rules the table and its indexes enforce. */
export class InMemoryQuizAttempts implements QuizAttemptRepository {
  readonly rows: QuizAttemptRow[] = [];
  readonly holds = new Map<string, string | null>();
  readonly responses: { attemptId: string; answer: ScoredRetryAnswer }[] = [];
  retriesElsewhere = 0;

  recordFirstAttempt(input: FirstAttemptInput): Promise<void> {
    if (!this.rows.some((row) => row.sessionId === input.sessionId && row.attemptNo === 1)) {
      this.rows.push({
        id: randomUUID(),
        sessionId: input.sessionId,
        userId: input.userId,
        campaignId: input.campaignId,
        termsVersion: input.termsVersion,
        attemptNo: 1,
        kind: "in_content",
        questionIds: [],
        asked: input.asked,
        correct: Math.min(input.correct, input.asked),
        startedAt: input.startedAt,
        expiresAt: null,
        submittedAt: input.submittedAt,
        abandoned: false,
        paidPoints: input.paidPoints,
        topUpState: "none",
        topUpRefusal: null,
      });
    }
    return Promise.resolve();
  }

  listForSession(sessionId: string): Promise<QuizAttemptRow[]> {
    return Promise.resolve(
      this.rows
        .filter((row) => row.sessionId === sessionId)
        .sort((a, b) => a.attemptNo - b.attemptNo)
        .map((row) => ({ ...row })),
    );
  }

  retriesStartedSince(userId: string, since: Date): Promise<number> {
    const here = this.rows.filter(
      (row) => row.userId === userId && row.kind === "retry" && row.startedAt > since,
    ).length;
    return Promise.resolve(here + this.retriesElsewhere);
  }

  openRetry(input: OpenRetryInput): Promise<boolean> {
    const clash = this.rows.some(
      (row) =>
        row.sessionId === input.sessionId &&
        (row.attemptNo === input.attemptNo || (row.kind === "retry" && row.submittedAt === null)),
    );
    if (clash) return Promise.resolve(false);
    this.rows.push({
      ...input,
      kind: "retry",
      asked: input.questionIds.length,
      correct: null,
      submittedAt: null,
      abandoned: false,
      paidPoints: null,
      topUpState: null,
      topUpRefusal: null,
    });
    return Promise.resolve(true);
  }

  closeAbandoned(attemptId: string, at: Date): Promise<void> {
    this.update(attemptId, (row) =>
      row.submittedAt === null
        ? {
            ...row,
            submittedAt: at,
            correct: 0,
            abandoned: true,
            topUpState: "none",
            paidPoints: 0,
          }
        : row,
    );
    return Promise.resolve();
  }

  submitRetry(
    attemptId: string,
    sessionId: string,
    scored: { readonly correct: number; readonly answers: readonly ScoredRetryAnswer[] },
    submittedAt: Date,
  ): Promise<boolean> {
    const row = this.rows.find((r) => r.id === attemptId && r.sessionId === sessionId);
    if (row?.kind !== "retry" || row.submittedAt !== null) return Promise.resolve(false);
    this.update(attemptId, (r) => ({ ...r, submittedAt, correct: scored.correct }));
    for (const answer of scored.answers) this.responses.push({ attemptId, answer });
    return Promise.resolve(true);
  }

  recordTopUp(
    attemptId: string,
    outcome: { paidPoints: number; state: TopUpState; refusal: string | null },
  ): Promise<void> {
    this.update(attemptId, (row) => ({
      ...row,
      paidPoints: outcome.paidPoints,
      topUpState: outcome.state,
      topUpRefusal: outcome.refusal,
    }));
    return Promise.resolve();
  }

  reserveHoldFor(sessionId: string): Promise<string | null> {
    return Promise.resolve(this.holds.get(sessionId) ?? null);
  }

  setReserveHold(sessionId: string, holdId: string | null): Promise<void> {
    this.holds.set(sessionId, holdId);
    return Promise.resolve();
  }

  private update(attemptId: string, change: (row: QuizAttemptRow) => QuizAttemptRow): void {
    const index = this.rows.findIndex((row) => row.id === attemptId);
    const row = this.rows[index];
    if (row !== undefined) this.rows[index] = change(row);
  }
}

interface Earning {
  max: number;
  questionCount: number;
  paid: number;
  best: number;
}

/**
 * The ledger's top-up rules in memory (services/ledger reward/topup.go): a
 * replay of a key answers the first result, a retry is paid exactly
 * share(new) - paid, never above the reward, and nothing for no improvement.
 */
export class InMemoryTopUpLedger {
  readonly earnings = new Map<string, Earning>();
  readonly byKey = new Map<string, TopUp>();
  readonly holds: HoldRequest[] = [];
  readonly topUpCalls: GrantTopUpRequest[] = [];
  refuseWith: LedgerErrorCode | null = null;
  policy: unknown = DEFAULT_QUIZ_RETRY_POLICY;

  open(userId: string, campaignId: string, earning: Earning): void {
    this.earnings.set(`${userId}:${campaignId}`, earning);
  }

  getSettings() {
    return Promise.resolve([{ key: "quiz_retry_policy", value: this.policy }]);
  }

  hold(request: HoldRequest) {
    this.holds.push(request);
    return okAsync({
      holdId: `hold:${request.sagaId}`,
      allocationId: request.allocationId,
      points: request.points,
      sagaId: request.sagaId,
      state: "held" as const,
    });
  }

  grantTopUp(request: GrantTopUpRequest) {
    this.topUpCalls.push(request);
    if (this.refuseWith !== null) return errAsync(ledgerError(this.refuseWith, "refused in test"));
    const prior = this.byKey.get(request.idempotencyKey);
    if (prior !== undefined) return okAsync(prior);
    const earning = this.earnings.get(`${request.userId}:${request.campaignId}`);
    if (earning === undefined) return errAsync(ledgerError("refused", "no first grant"));
    const { correct } = request.attestation;
    const delta = questionShare(earning.max, earning.questionCount, correct) - earning.paid;
    const improved = correct > earning.best && delta > 0;
    if (improved) {
      earning.paid += delta;
      earning.best = correct;
    }
    const result: TopUp = {
      grantId: improved ? randomUUID() : null,
      userId: request.userId,
      region: request.region,
      points: toPoints(improved ? delta : 0),
      bestCorrect: earning.best,
      paidPoints: toPoints(earning.paid),
      maxPoints: toPoints(earning.max),
      unlockAt: improved ? new Date().toISOString() : null,
    };
    if (improved) this.byKey.set(request.idempotencyKey, result);
    return okAsync(result);
  }
}
