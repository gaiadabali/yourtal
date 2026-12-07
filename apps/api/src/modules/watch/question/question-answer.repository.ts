import { eq, sql } from "drizzle-orm";
import type { Question } from "@yourtal/contracts/question/question";
import { isMachineRegular, timingSignals } from "@yourtal/contracts/question/response-signals";
import { CHECKPOINT_ANSWER_TIMER_MS } from "@yourtal/contracts/watch/checkpoint-token";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { watchSessions } from "../persistence/schema/watch.table";

export const QUESTION_ANSWER_REPOSITORY = Symbol("QUESTION_ANSWER_REPOSITORY");

export interface AnswerQuestionInput {
  readonly sessionId: string;
  /** The scoring form — carries the key, never sent to a client. */
  readonly question: Question;
  readonly selectedOptionId: string | null;
  readonly answeredBool: boolean | null;
  /** Server-measured, from issuance to receipt. Never the client's own timing. */
  readonly latencyMs: number;
  /** 5.2.d: a timeout scores wrong regardless of the answer. */
  readonly timedOut: boolean;
  /** The checkpoint's position in the first attempt; feeds the campaign's per-position funnel. */
  readonly position?: number;
}

/**
 * Scores an answer server-side and writes it, all in one place. 5.2.d,
 * EW-04, EW-09.
 *
 * Writes THREE things in one transaction: the response itself
 * (`campaign.question_response`, INSERT-only for `yourtal_app` by design —
 * 20260921233000's header explains why), the campaign's own aggregate
 * counters (`campaign.question`, which the app CAN read and update — this
 * is the "stored against the campaign, never per-user" half), and this
 * SESSION's running `questions_asked`/`questions_correct` — the counters
 * `WatchController.complete` actually reads, because it cannot read
 * `question_response` back (EW-09's point: the answered-once record lives
 * in a table that is never pruned, and is never re-SELECTed either).
 */
export interface QuestionAnswerRepository {
  recordAnswer(input: AnswerQuestionInput): Promise<{ wasCorrect: boolean }>;
}

export class DrizzleQuestionAnswerRepository implements QuestionAnswerRepository {
  constructor(private readonly db: AppDb) {}

  async recordAnswer(input: AnswerQuestionInput): Promise<{ wasCorrect: boolean }> {
    const correctAgainstKey = scoreAgainstKey(
      input.question,
      input.selectedOptionId,
      input.answeredBool,
    );
    // "Timeout = answered wrong, never voids" (TASKS.md 5.2). The server's
    // own clock overrides whatever the answer said.
    const wasCorrect = !input.timedOut && correctAgainstKey;

    await this.db.transaction(async (tx) => {
      // NOT `ON CONFLICT ... RETURNING`: `yourtal_app` has INSERT and
      // NOTHING else on `campaign.question_response` (20260921233000's own
      // header explains why — the no-SELECT grant is the whole security
      // boundary), and `RETURNING` needs SELECT on the columns it returns
      // regardless of `ON CONFLICT`. So a plain INSERT, and the UNIQUE
      // violation (`question_answered_once_per_session`) is caught instead
      // of detected via a returned row. It backstops the checkpoint-token
      // nonce (which already guarantees one answer per CHECKPOINT) in case
      // two different checkpoints ever resolved to the same question —
      // belt and braces, not the primary control.
      // 5.13.u: a question left to run out carries no answer, and the table
      // refuses such a row (question_response_carries_an_answer); it is
      // still counted below as asked and wrong, so the session moves on.
      const hasAnswer = input.selectedOptionId !== null || input.answeredBool !== null;
      if (hasAnswer) {
        try {
          await tx.execute(sql`
          INSERT INTO campaign.question_response
            (session_id, question_id, selected_option_id, answered_bool, was_correct, latency_ms,
             position)
          VALUES (${input.sessionId}, ${input.question.id}, ${input.selectedOptionId},
                  ${input.answeredBool}, ${wasCorrect}, ${Math.max(0, Math.round(input.latencyMs))},
                  ${input.position ?? null})
        `);
        } catch (error) {
          if (isUniqueViolation(error)) {
            // Already answered. Nothing else should be double-counted either.
            return;
          }
          throw error;
        }
      }

      await tx.execute(sql`
        UPDATE campaign.question
           SET times_asked = times_asked + 1,
               times_correct = times_correct + ${wasCorrect ? 1 : 0}
         WHERE id = ${input.question.id}
      `);

      // The first-attempt funnel per position: attempted means an answer
      // arrived in time; its latency feeds the average time to answer.
      if (input.position !== undefined) {
        const attempted = hasAnswer && !input.timedOut;
        const latency = attempted ? Math.max(0, Math.round(input.latencyMs)) : 0;
        await tx.execute(sql`
          INSERT INTO campaign.question_position_stat
            (campaign_id, position, attempted, correct, timed_out, latency_ms_sum)
          VALUES (${input.question.campaignId}, ${input.position}, ${attempted ? 1 : 0},
                  ${wasCorrect ? 1 : 0}, ${attempted ? 0 : 1}, ${latency})
          ON CONFLICT (campaign_id, position) DO UPDATE SET
            attempted = campaign.question_position_stat.attempted + EXCLUDED.attempted,
            correct = campaign.question_position_stat.correct + EXCLUDED.correct,
            timed_out = campaign.question_position_stat.timed_out + EXCLUDED.timed_out,
            latency_ms_sum = campaign.question_position_stat.latency_ms_sum + EXCLUDED.latency_ms_sum
        `);
      }

      // 11.5.i: the timing signal. `campaign.question_response` cannot be
      // re-SELECTed (`yourtal_app` has INSERT only there — see above), so
      // this session's own running latency list is this repository's copy,
      // read here under the row lock the increment below also needs.
      const locked = await tx
        .select({
          answerLatenciesMs: watchSessions.answerLatenciesMs,
          timingSuspicious: watchSessions.timingSuspicious,
        })
        .from(watchSessions)
        .where(eq(watchSessions.id, input.sessionId))
        .for("update")
        .limit(1);
      const priorLatencies = locked[0]?.answerLatenciesMs ?? [];
      const priorSuspicious = locked[0]?.timingSuspicious ?? false;
      const latencies = [...priorLatencies, input.latencyMs];
      const perAnswerSignals = timingSignals({
        latencyMs: input.latencyMs,
        promptLength: input.question.prompt.length,
        timerSeconds: CHECKPOINT_ANSWER_TIMER_MS / 1_000,
      });
      // Sticky: once suspicious, stays suspicious for the rest of this
      // session — one implausible answer is evidence about the whole
      // attempt, not just that answer.
      const timingSuspicious =
        priorSuspicious || perAnswerSignals.length > 0 || isMachineRegular(latencies);

      await tx
        .update(watchSessions)
        .set({
          questionsAsked: sql`${watchSessions.questionsAsked} + 1`,
          questionsCorrect: sql`${watchSessions.questionsCorrect} + ${wasCorrect ? 1 : 0}`,
          answerLatenciesMs: latencies,
          timingSuspicious,
        })
        .where(eq(watchSessions.id, input.sessionId));
    });

    return { wasCorrect };
  }
}

/** Postgres SQLSTATE 23505 (unique_violation), narrowed without an `as`. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export function scoreAgainstKey(
  question: Question,
  selectedOptionId: string | null,
  answeredBool: boolean | null,
): boolean {
  if (question.type === "multiple_choice") {
    return selectedOptionId !== null && selectedOptionId === question.correctOptionId;
  }
  if (question.type === "true_false") {
    return answeredBool !== null && answeredBool === question.correctAnswer;
  }
  // likert/ranked/short_text never reach here — `QuestionBankRepository`
  // only ever returns multiple_choice/true_false (see its own comment).
  return false;
}
