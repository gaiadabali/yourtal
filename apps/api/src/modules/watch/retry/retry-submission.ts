import { Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import type { Region } from "@yourtal/contracts/region";
import type { DeliveredItem } from "@yourtal/contracts/reward/delivered-item";
import type { Currency } from "@yourtal/contracts/money/currency";
import { basketCurrencyFor } from "@yourtal/contracts/reward/reward-basket";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import type { QuizRetryResult, QuizRetrySubmit } from "@yourtal/contracts/watch/quiz-retry";
import { LEDGER_INTERNAL_CLIENT } from "../../../shared/ledger-client/ledger-internal-client";
import type { LedgerInternalClient } from "../../../shared/ledger-client/ledger-internal-client";
import { signTopUpAttestation } from "../../../shared/ledger-client/reward-attestation";
import { EARNING_IDENTITY_CHECK } from "../../auth/earning-check/earning-identity-check";
import type { EarningIdentityCheck } from "../../auth/earning-check/earning-identity-check";
import { BASKET_DELIVERY, type BasketDeliveryPort } from "../basket-delivery-port";
import { describeLedgerRefusal } from "../ledger-refusal";
import { QUESTION_BANK_REPOSITORY } from "../question/question-bank.repository";
import type { QuestionBankRepository } from "../question/question-bank.repository";
import { REWARD_ATTESTATION_SECRET } from "../reward-attestation-secret";
import { clampTrustTier } from "../trust-tier";
import { QUIZ_ATTEMPT_REPOSITORY } from "./quiz-attempt.repository";
import type { QuizAttemptRepository, QuizAttemptRow } from "./quiz-attempt.repository";
import { QuizRetryService } from "./quiz-retry.service";
import { RetryReserve } from "./retry-reserve";
import { scoreRetry } from "./retry-questions";
import { bestPaidCorrect } from "./retry-status";

export interface Payee {
  readonly region: Region;
  readonly trustTier: number;
}

const IDENTITY_REFUSAL = "Finish checking your account to earn points for this.";

/** The cash the first grant's basket paid, in the region's own currency. */
export interface CashEarned {
  readonly amountMinor: number;
  readonly currency: Currency;
}

interface TopUpOutcome {
  readonly unlockAt: string | null;
}

/**
 * Scoring a submitted retry and paying it (owner decision 2026-12-04).
 *
 * Exactly-once, in layers: `submitRetry` closes the attempt with a
 * conditional update, so only one submission scores it; the ledger call is
 * keyed `watch-topup:{attemptId}` and signed over the STORED submission, so
 * a concurrent or repeated submit replays the same grant; and the ledger
 * pays only `share(new) - paid` under its own row lock, never above R.
 * The answer is the score alone, never which answers were right.
 */
@Injectable()
export class RetrySubmission {
  constructor(
    @Inject(QUIZ_ATTEMPT_REPOSITORY) private readonly attempts: QuizAttemptRepository,
    @Inject(QUESTION_BANK_REPOSITORY) private readonly bank: QuestionBankRepository,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
    @Inject(EARNING_IDENTITY_CHECK) private readonly identityCheck: EarningIdentityCheck,
    @Inject(REWARD_ATTESTATION_SECRET) private readonly attestationSecret: string,
    private readonly retries: QuizRetryService,
    private readonly reserve: RetryReserve,
    @Optional() @Inject(BASKET_DELIVERY) private readonly basket?: BasketDeliveryPort,
  ) {}

  /**
   * After the first grant: attempt 1 (every scoring rule, so reports count
   * first attempts the same way), and for `per_question` the retry reserve.
   * Answers with the cash the basket paid for this score, or null when none.
   */
  async afterFirstGrant(input: {
    readonly session: WatchSession;
    readonly terms: CampaignTerms;
    readonly region: Region;
    readonly completedAt: Date;
    readonly paidPoints: number;
  }): Promise<CashEarned | null> {
    const { session, terms } = input;
    await this.attempts.recordFirstAttempt({
      sessionId: session.id,
      userId: session.userId,
      campaignId: session.campaignId,
      termsVersion: session.termsVersion,
      asked: session.questionsAsked,
      correct: session.questionsCorrect,
      startedAt: new Date(session.startedAt),
      submittedAt: input.completedAt,
      paidPoints: input.paidPoints,
    });
    // docs/16 AA1: the basket's cash and items for attempt 1's score.
    const delivered = await this.basket?.deliverSafely({
      userId: session.userId,
      region: input.region,
      campaignId: session.campaignId,
      scoringRule: terms.scoringRule,
      asked: session.questionsAsked,
      correct: session.questionsCorrect,
    });
    const cashMinor = delivered?.cashMinor ?? 0;
    const cash: CashEarned | null =
      cashMinor > 0 ? { amountMinor: cashMinor, currency: basketCurrencyFor(input.region) } : null;
    if (terms.scoringRule !== "per_question") return cash;
    if ((await this.attempts.reserveHoldFor(session.id)) !== null) return cash;
    await this.reserve.place({
      session: { ...session, completedAt: input.completedAt.toISOString() },
      terms,
      region: input.region,
      bestCorrect: session.questionsCorrect,
      step: 1,
      now: input.completedAt,
    });
    return cash;
  }

  /** What the member holds from this campaign (WP3-T2); the same list on every call, delivers nothing. */
  async heldItems(userId: string, campaignId: string): Promise<readonly DeliveredItem[]> {
    return (await this.basket?.heldItems(userId, campaignId)) ?? [];
  }

  async submit(
    session: WatchSession,
    terms: CampaignTerms,
    payee: Payee,
    attemptId: string,
    body: QuizRetrySubmit,
    now: Date,
  ): Promise<QuizRetryResult> {
    let attempts = await this.retries.closeExpired(session.id, now);
    const attempt = attempts.find((row) => row.id === attemptId && row.kind === "retry");
    if (attempt === undefined) throw new NotFoundException("No such retry on this session.");

    if (attempt.submittedAt === null) {
      const bank = await this.bank.askableBank(session.campaignId);
      const scored = scoreRetry(attempt.questionIds, bank, body);
      const elapsedMs = Math.max(0, now.getTime() - attempt.startedAt.getTime());
      // A whole retry arrives at once: each answer gets its share of the time taken.
      const latencyMs = elapsedMs / Math.max(1, scored.asked);
      await this.attempts.submitRetry(attemptId, session.id, scored, now, latencyMs);
      attempts = await this.attempts.listForSession(session.id);
    }
    const closed = attempts.find((row) => row.id === attemptId);
    if (closed?.submittedAt == null || closed.correct === null) {
      throw new NotFoundException("No such retry on this session.");
    }

    // Also recovers a submission whose top-up never got recorded (a crash,
    // or a concurrent submit still paying): the same key replays.
    let outcome: TopUpOutcome = { unlockAt: null };
    if (closed.topUpState === null) {
      const prior = attempts.filter((row) => row.id !== closed.id);
      outcome = await this.payTopUp(session, terms, payee, closed, prior, now);
      attempts = await this.attempts.listForSession(session.id);
    }
    const final = attempts.find((row) => row.id === attemptId) ?? closed;
    const status = await this.retries.statusFrom(session, terms, payee.region, attempts, now);
    return {
      attemptNo: final.attemptNo,
      asked: final.asked,
      correct: final.correct ?? 0,
      bestCorrect: status.bestCorrect,
      toppedUpPoints: final.topUpState === "granted" ? (final.paidPoints ?? 0) : 0,
      topUpRefusal: final.topUpState === "refused" ? final.topUpRefusal : null,
      unlockAt: outcome.unlockAt,
      status,
    };
  }

  /**
   * A submitted retry whose top-up was never recorded (the process stopped
   * mid-payment): replayed under the same key, so the ledger answers the
   * grant it already made, or makes it once. Run before status and start.
   */
  async recoverUnrecorded(
    session: WatchSession,
    terms: CampaignTerms,
    payee: Payee,
    now: Date,
  ): Promise<void> {
    const attempts = await this.attempts.listForSession(session.id);
    for (const attempt of attempts) {
      if (attempt.kind !== "retry" || attempt.submittedAt === null) continue;
      if (attempt.topUpState !== null) continue;
      const prior = attempts.filter(
        (row) => row.attemptNo < attempt.attemptNo || row.topUpState === "granted",
      );
      await this.payTopUp(session, terms, payee, attempt, prior, now);
    }
  }

  private async payTopUp(
    session: WatchSession,
    terms: CampaignTerms,
    payee: Payee,
    attempt: QuizAttemptRow,
    prior: readonly QuizAttemptRow[],
    now: Date,
  ): Promise<TopUpOutcome> {
    const none = { unlockAt: null };
    const correct = attempt.correct ?? 0;
    if (attempt.abandoned || attempt.submittedAt === null || correct <= bestPaidCorrect(prior)) {
      await this.attempts.recordTopUp(attempt.id, { paidPoints: 0, state: "none", refusal: null });
      return none;
    }
    // F126 again at the top-up, as at the first grant.
    const identity = await this.identityCheck.verdictFor(session.userId, payee.region);
    if (!identity.mayEarn) {
      await this.attempts.recordTopUp(attempt.id, {
        paidPoints: 0,
        state: "refused",
        refusal: IDENTITY_REFUSAL,
      });
      return none;
    }

    // docs/16 AA1: a better score tops up basket cash and issues lines it now clears,
    // whatever the points top-up below answers (non-cash keeps going).
    await this.basket?.deliverSafely({
      userId: session.userId,
      region: payee.region,
      campaignId: session.campaignId,
      scoringRule: terms.scoringRule,
      asked: attempt.asked,
      correct,
    });
    const holdId = await this.attempts.reserveHoldFor(session.id);
    const toppedUp = await this.ledger.grantTopUp({
      campaignId: session.campaignId,
      userId: session.userId,
      region: payee.region,
      trustTier: clampTrustTier(payee.trustTier),
      idempotencyKey: `watch-topup:${attempt.id}`,
      ...(holdId === null ? {} : { holdId }),
      attestation: signTopUpAttestation(this.attestationSecret, {
        attemptId: attempt.id,
        sessionId: session.id,
        userId: session.userId,
        campaignId: session.campaignId,
        termsVersion: session.termsVersion,
        submittedAt: attempt.submittedAt,
        asked: attempt.asked,
        correct,
      }),
    });
    if (toppedUp.isErr()) {
      await this.attempts.recordTopUp(attempt.id, {
        paidPoints: 0,
        state: "refused",
        refusal: describeLedgerRefusal(toppedUp.error),
      });
      return none;
    }
    const paid = toppedUp.value;
    if (paid.grantId === null) {
      // The ledger's running total was already at or above this score.
      await this.attempts.recordTopUp(attempt.id, { paidPoints: 0, state: "none", refusal: null });
      return none;
    }
    await this.attempts.recordTopUp(attempt.id, {
      paidPoints: paid.points,
      state: "granted",
      refusal: null,
    });
    // The top-up consumed the reserve; hold what is still unpaid.
    await this.reserve.place({
      session,
      terms,
      region: payee.region,
      bestCorrect: paid.bestCorrect,
      step: attempt.attemptNo,
      now,
    });
    return { unlockAt: paid.unlockAt };
  }
}
