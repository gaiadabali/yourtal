import { sql } from "drizzle-orm";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { isUniqueViolation } from "../question/question-answer.repository";
import type { ScoredRetryAnswer } from "./retry-questions";

export const QUIZ_ATTEMPT_REPOSITORY = Symbol("QUIZ_ATTEMPT_REPOSITORY");

export type TopUpState = "none" | "granted" | "refused";

/** One `watch.quiz_attempt` row: attempt 1 is the in-content checkpoints, 2+ are retries. */
export interface QuizAttemptRow {
  readonly id: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly campaignId: string;
  readonly termsVersion: number;
  readonly attemptNo: number;
  readonly kind: "in_content" | "retry";
  readonly questionIds: readonly string[];
  readonly asked: number;
  readonly correct: number | null;
  readonly startedAt: Date;
  readonly expiresAt: Date | null;
  readonly submittedAt: Date | null;
  readonly abandoned: boolean;
  readonly paidPoints: number | null;
  readonly topUpState: TopUpState | null;
  readonly topUpRefusal: string | null;
}

export interface FirstAttemptInput {
  readonly sessionId: string;
  readonly userId: string;
  readonly campaignId: string;
  readonly termsVersion: number;
  readonly asked: number;
  readonly correct: number;
  readonly startedAt: Date;
  readonly submittedAt: Date;
  readonly paidPoints: number;
}

export interface OpenRetryInput {
  readonly id: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly campaignId: string;
  readonly termsVersion: number;
  readonly attemptNo: number;
  readonly questionIds: readonly string[];
  readonly startedAt: Date;
  readonly expiresAt: Date;
}

export interface QuizAttemptRepository {
  /** Attempt 1, written once when the first grant lands; a repeat is a no-op. */
  recordFirstAttempt(input: FirstAttemptInput): Promise<void>;
  listForSession(sessionId: string): Promise<QuizAttemptRow[]>;
  /** Retries this person started since `since`, across every campaign (the daily cap). */
  retriesStartedSince(userId: string, since: Date): Promise<number>;
  /** false when another start won the race (one open retry per session, one row per number). */
  openRetry(input: OpenRetryInput): Promise<boolean>;
  /** An open retry left to run out: closed as a score of 0. */
  closeAbandoned(attemptId: string, at: Date): Promise<void>;
  /**
   * Scores an open retry exactly once: the conditional close, its responses
   * (with attempt and position) and the per-question retry counters commit
   * together. false when it was already submitted (a concurrent submit won).
   */
  submitRetry(
    attemptId: string,
    sessionId: string,
    scored: { readonly correct: number; readonly answers: readonly ScoredRetryAnswer[] },
    submittedAt: Date,
    latencyMs: number,
  ): Promise<boolean>;
  recordTopUp(
    attemptId: string,
    outcome: { paidPoints: number; state: TopUpState; refusal: string | null },
  ): Promise<void>;
  reserveHoldFor(sessionId: string): Promise<string | null>;
  setReserveHold(sessionId: string, holdId: string | null): Promise<void>;
}

type Row = {
  id: string;
  session_id: string;
  user_id: string;
  campaign_id: string;
  terms_version: number;
  attempt_no: number;
  kind: "in_content" | "retry";
  question_ids: string[] | null;
  asked: number;
  correct: number | null;
  started_at: string | Date;
  expires_at: string | Date | null;
  submitted_at: string | Date | null;
  abandoned: boolean;
  paid_points: string | number | null;
  topup_state: TopUpState | null;
  topup_refusal: string | null;
};

const at = (value: string | Date | null): Date | null => (value === null ? null : new Date(value));

function toRow(row: Row): QuizAttemptRow {
  return {
    id: row.id,
    sessionId: row.session_id,
    userId: row.user_id,
    campaignId: row.campaign_id,
    termsVersion: row.terms_version,
    attemptNo: row.attempt_no,
    kind: row.kind,
    questionIds: row.question_ids ?? [],
    asked: row.asked,
    correct: row.correct,
    startedAt: new Date(row.started_at),
    expiresAt: at(row.expires_at),
    submittedAt: at(row.submitted_at),
    abandoned: row.abandoned,
    paidPoints: row.paid_points === null ? null : Number(row.paid_points),
    topUpState: row.topup_state,
    topUpRefusal: row.topup_refusal,
  };
}

/** A Postgres array literal; drizzle's `sql` would otherwise expand a JS array into a list. */
function uuidArray(ids: readonly string[]) {
  return sql`${`{${ids.join(",")}}`}::uuid[]`;
}

export class DrizzleQuizAttemptRepository implements QuizAttemptRepository {
  constructor(private readonly db: AppDb) {}

  async recordFirstAttempt(input: FirstAttemptInput): Promise<void> {
    await this.db.execute(sql`
      INSERT INTO watch.quiz_attempt
        (id, session_id, user_id, campaign_id, terms_version, attempt_no, kind,
         asked, correct, started_at, submitted_at, paid_points, topup_state)
      VALUES (gen_random_uuid(), ${input.sessionId}, ${input.userId}, ${input.campaignId},
              ${input.termsVersion}, 1, 'in_content', ${input.asked},
              ${Math.min(input.correct, input.asked)}, ${input.startedAt}, ${input.submittedAt},
              ${input.paidPoints}, 'none')
      ON CONFLICT (session_id, attempt_no) DO NOTHING
    `);
  }

  async listForSession(sessionId: string): Promise<QuizAttemptRow[]> {
    const result = await this.db.execute<Row>(sql`
      SELECT id, session_id, user_id, campaign_id, terms_version, attempt_no, kind,
             array_to_json(question_ids) AS question_ids, asked, correct, started_at,
             expires_at, submitted_at, abandoned, paid_points, topup_state, topup_refusal
        FROM watch.quiz_attempt
       WHERE session_id = ${sessionId}
       ORDER BY attempt_no
    `);
    return result.rows.map(toRow);
  }

  async retriesStartedSince(userId: string, since: Date): Promise<number> {
    const result = await this.db.execute<{ n: string | number }>(sql`
      SELECT count(*) AS n FROM watch.quiz_attempt
       WHERE user_id = ${userId} AND kind = 'retry' AND started_at > ${since}
    `);
    return Number(result.rows[0]?.n ?? 0);
  }

  async openRetry(input: OpenRetryInput): Promise<boolean> {
    try {
      await this.db.execute(sql`
        INSERT INTO watch.quiz_attempt
          (id, session_id, user_id, campaign_id, terms_version, attempt_no, kind,
           question_ids, asked, started_at, expires_at)
        VALUES (${input.id}, ${input.sessionId}, ${input.userId}, ${input.campaignId},
                ${input.termsVersion}, ${input.attemptNo}, 'retry', ${uuidArray(input.questionIds)},
                ${input.questionIds.length}, ${input.startedAt}, ${input.expiresAt})
      `);
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async closeAbandoned(attemptId: string, closedAt: Date): Promise<void> {
    await this.db.execute(sql`
      UPDATE watch.quiz_attempt
         SET submitted_at = ${closedAt}, correct = 0, abandoned = true, topup_state = 'none',
             paid_points = 0
       WHERE id = ${attemptId} AND submitted_at IS NULL
    `);
  }

  async submitRetry(
    attemptId: string,
    sessionId: string,
    scored: { readonly correct: number; readonly answers: readonly ScoredRetryAnswer[] },
    submittedAt: Date,
    latencyMs: number,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const closed = await tx.execute<{ id: string }>(sql`
        UPDATE watch.quiz_attempt SET submitted_at = ${submittedAt}, correct = ${scored.correct}
         WHERE id = ${attemptId} AND session_id = ${sessionId} AND kind = 'retry'
           AND submitted_at IS NULL
        RETURNING id
      `);
      if (closed.rows[0] === undefined) return false;
      for (const answer of scored.answers) {
        if (answer.selectedOptionId !== null || answer.answeredBool !== null) {
          await tx.execute(sql`
            INSERT INTO campaign.question_response
              (session_id, question_id, selected_option_id, answered_bool, was_correct,
               latency_ms, attempt_id, position)
            VALUES (${sessionId}, ${answer.question.id}, ${answer.selectedOptionId},
                    ${answer.answeredBool}, ${answer.wasCorrect}, ${Math.max(0, Math.round(latencyMs))},
                    ${attemptId}, ${answer.position})
          `);
        }
        // Retries never move times_asked/times_correct: the leak detector
        // and the brand headline read those, and they stay first-attempt only.
        await tx.execute(sql`
          UPDATE campaign.question
             SET retry_asked = retry_asked + 1,
                 retry_correct = retry_correct + ${answer.wasCorrect ? 1 : 0}
           WHERE id = ${answer.question.id}
        `);
      }
      return true;
    });
  }

  async recordTopUp(
    attemptId: string,
    outcome: { paidPoints: number; state: TopUpState; refusal: string | null },
  ): Promise<void> {
    await this.db.execute(sql`
      UPDATE watch.quiz_attempt
         SET paid_points = ${outcome.paidPoints}, topup_state = ${outcome.state},
             topup_refusal = ${outcome.refusal}
       WHERE id = ${attemptId}
    `);
  }

  async reserveHoldFor(sessionId: string): Promise<string | null> {
    const result = await this.db.execute<{ retry_reserve_hold_id: string | null }>(sql`
      SELECT retry_reserve_hold_id FROM watch.session WHERE id = ${sessionId}
    `);
    return result.rows[0]?.retry_reserve_hold_id ?? null;
  }

  async setReserveHold(sessionId: string, holdId: string | null): Promise<void> {
    await this.db.execute(sql`
      UPDATE watch.session SET retry_reserve_hold_id = ${holdId} WHERE id = ${sessionId}
    `);
  }
}
