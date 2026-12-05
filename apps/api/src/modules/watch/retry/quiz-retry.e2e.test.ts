import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  quizRetryResultSchema,
  type QuizRetryResult,
  type QuizRetryStarted,
  type QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor } from "../../../shared/testing/session-for";

/**
 * Per-question scoring and best-score retries over the real HTTP stack: a
 * real Nest app, Cerbos-gated routes, the fake-mode ledger and Postgres (the
 * same shape as `watch-earn-journey.e2e.test.ts`). The money rules a viewer
 * can reach: the first attempt pays its share, a retry tops up only the
 * difference, a submit raced against itself pays once, and the limits
 * (cool-down, daily cap, rewatch) refuse with the reason. The retry policy is
 * the AU `quiz_retry_policy` the migration seeds.
 *
 * The fixture is a 60s `per_question` campaign of 3 questions, so all three
 * are asked as an end quiz once the content is covered; each correct answer
 * is worth 100 of the 300 points.
 */

const owner: AppDb = createAppDb(process.env["DATABASE_OWNER_URL"] ?? "");

let app: NestFastifyApplication;

const businessId = randomUUID();
const campaignId = randomUUID();
const allocationId = randomUUID();
const questionIds = Array.from({ length: 8 }, () => randomUUID());
const DURATION_SECONDS = 60;
const REWARD_POINTS = 300;
const QUESTION_COUNT = 3;
const SHARE = REWARD_POINTS / QUESTION_COUNT;

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- a narrow, per-call-site return type instead of `any` flowing out of `.json()`.
function json<T>(response: { json: () => unknown }): T {
  return response.json() as T;
}

beforeAll(async () => {
  await owner.execute(sql`
    INSERT INTO campaign.campaigns
      (id, kind, title, merchant_id, merchant_name, synopsis, duration_seconds,
       estimated_data_mb, reward_points, question_count, scoring_rule,
       lifecycle_state, published_at, business_id, region, audience, content_category,
       poster_url, teaser_url, hls_url, aspect, estimated_bytes,
       starts_at, ends_at, open_viewing, teaser_start_seconds)
    VALUES
      (${campaignId}, 'quick', 'quiz retry e2e fixture', ${randomUUID()}, 'e2e merchant',
       'fixture', ${DURATION_SECONDS}, 5, ${REWARD_POINTS}, ${QUESTION_COUNT}, 'per_question',
       'live', now(), ${businessId}, 'AU', 'all_ages', 'entertainment',
       'https://example.test/poster.jpg', 'https://example.test/teaser.m3u8',
       'https://example.test/hls.m3u8', '16:9', 1000000,
       now(), now() + interval '30 days', false, 0)
  `);
  await owner.execute(sql`
    INSERT INTO campaign.terms_version
      (campaign_id, version, reward_points, question_count, scoring_rule, duration_seconds, accuracy_bonus_points, effective_from)
    VALUES (${campaignId}, 1, ${REWARD_POINTS}, ${QUESTION_COUNT}, 'per_question', ${DURATION_SECONDS}, 0, now())
  `);
  await owner.execute(sql`
    INSERT INTO campaign.video_source (campaign_id, kind, manifest_url)
    VALUES (${campaignId}, 'hls', 'https://example.test/hls.m3u8')
  `);
  for (const [index, questionId] of questionIds.entries()) {
    await owner.execute(sql`
      INSERT INTO campaign.question (id, campaign_id, type, prompt, timer_seconds, status, pii_screen, answerable_after_seconds)
      VALUES (${questionId}, ${campaignId}, 'multiple_choice', ${`Question ${String(index)}?`}, 30, 'approved', 'clear', 0)
    `);
    const rightId = randomUUID();
    await owner.execute(sql`
      INSERT INTO campaign.question_option (id, question_id, label, ordinal) VALUES
        (${rightId}, ${questionId}, 'Right', 0),
        (${randomUUID()}, ${questionId}, 'Wrong', 1)
    `);
    await owner.execute(sql`
      INSERT INTO campaign.question_answer_key (question_id, correct_option_id) VALUES (${questionId}, ${rightId})
    `);
  }
  await owner.execute(sql`
    INSERT INTO platform.ledger_fake_allocation (id, business_id, region, funder_type, currency, total_points, remaining_points)
    VALUES (${allocationId}, ${businessId}, 'AU', 'partner', 'AUD', 1000000, 1000000)
  `);
  await owner.execute(sql`
    INSERT INTO campaign.reward_config
      (campaign_id, allocation_id, funder_type, max_points_for_campaign, reward_points_per_completion, accuracy_bonus_points)
    VALUES (${campaignId}, ${allocationId}, 'partner', ${100 * REWARD_POINTS}, ${REWARD_POINTS}, 0)
  `);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
  const sessions = sql`(SELECT id FROM watch.session WHERE campaign_id = ${campaignId})`;
  // question_response references quiz_attempt, watch.session and question_option.
  await owner.execute(sql`DELETE FROM campaign.question_response WHERE session_id IN ${sessions}`);
  await owner.execute(sql`DELETE FROM watch.quiz_attempt WHERE session_id IN ${sessions}`);
  await owner.execute(sql`DELETE FROM watch.checkpoint_issue WHERE session_id IN ${sessions}`);
  await owner.execute(sql`DELETE FROM watch.checkpoint_nonce WHERE session_id IN ${sessions}`);
  await owner.execute(sql`DELETE FROM watch.coverage WHERE session_id IN ${sessions}`);
  await owner.execute(sql`DELETE FROM watch.session WHERE campaign_id = ${campaignId}`);
  await owner.execute(sql`DELETE FROM campaign.reward_config WHERE campaign_id = ${campaignId}`);
  await owner.execute(
    sql`DELETE FROM platform.ledger_fake_campaign_earning WHERE campaign_id = ${campaignId}`,
  );
  await owner.execute(
    sql`DELETE FROM platform.ledger_fake_hold WHERE allocation_id = ${allocationId}`,
  );
  await owner.execute(
    sql`DELETE FROM platform.ledger_fake_grant WHERE campaign_id = ${campaignId}`,
  );
  await owner.execute(sql`DELETE FROM platform.ledger_fake_allocation WHERE id = ${allocationId}`);
  await owner.execute(
    sql`DELETE FROM campaign.question_position_stat WHERE campaign_id = ${campaignId}`,
  );
  await owner.execute(sql`
    DELETE FROM campaign.question_answer_key WHERE question_id IN
      (SELECT id FROM campaign.question WHERE campaign_id = ${campaignId})
  `);
  await owner.execute(sql`
    DELETE FROM campaign.question_option WHERE question_id IN
      (SELECT id FROM campaign.question WHERE campaign_id = ${campaignId})
  `);
  await owner.execute(sql`DELETE FROM campaign.question WHERE campaign_id = ${campaignId}`);
  await owner.execute(sql`DELETE FROM campaign.terms_version WHERE campaign_id = ${campaignId}`);
  await owner.execute(sql`DELETE FROM campaign.video_source WHERE campaign_id = ${campaignId}`);
  await owner.execute(sql`DELETE FROM campaign.campaigns WHERE id = ${campaignId}`);
});

/** The right option, read the only way `yourtal_app` cannot: as owner. */
async function correctOptionFor(questionId: string): Promise<string> {
  const rows = await owner.execute<{ correct_option_id: string }>(sql`
    SELECT correct_option_id FROM campaign.question_answer_key WHERE question_id = ${questionId}
  `);
  const id = rows.rows[0]?.correct_option_id;
  if (id === undefined) throw new Error(`no answer key for question ${questionId}`);
  return id;
}

async function choice(
  question: { id: string; options?: readonly { id: string }[] | undefined },
  right: boolean,
): Promise<string> {
  const correctId = await correctOptionFor(question.id);
  if (right) return correctId;
  const wrong = question.options?.find((option) => option.id !== correctId);
  if (wrong === undefined) throw new Error("expected a wrong option");
  return wrong.id;
}

/**
 * Moves everything a session has recorded (its clock, coverage and attempts)
 * back in time, so a cool-down or a rewatch allowance passes without a real
 * wait while every recorded order stays as it was.
 */
async function rewind(sessionId: string, seconds: number): Promise<void> {
  const by = sql`make_interval(secs => ${seconds})`;
  await owner.execute(sql`
    UPDATE watch.session
       SET started_at = started_at - ${by}, last_progress_at = last_progress_at - ${by},
           completed_at = completed_at - ${by}
     WHERE id = ${sessionId}
  `);
  await owner.execute(
    sql`UPDATE watch.coverage SET recorded_at = recorded_at - ${by} WHERE session_id = ${sessionId}`,
  );
  await owner.execute(sql`
    UPDATE watch.quiz_attempt
       SET started_at = started_at - ${by}, expires_at = expires_at - ${by},
           submitted_at = submitted_at - ${by}
     WHERE session_id = ${sessionId}
  `);
}

async function reportFullCoverage(cookie: string, sessionId: string) {
  return app.inject({
    method: "POST",
    url: `/api/watch/sessions/${sessionId}/progress`,
    headers: { cookie },
    payload: { fromSeconds: 0, toSeconds: DURATION_SECONDS, reportedAt: new Date().toISOString() },
  });
}

/** A viewer who watched the whole campaign, answered `correct` of the 3 end-quiz questions, and was paid. */
async function earnedSession(correct: number) {
  const viewer = await sessionFor(app);
  const started = await app.inject({
    method: "POST",
    url: "/api/watch/sessions",
    headers: { cookie: viewer.cookie, "idempotency-key": randomUUID() },
    payload: { campaignId },
  });
  expect(started.statusCode).toBe(201);
  const startBody = json<{
    session: { id: string };
    questionsExpected: number;
    questionPlacement: string;
  }>(started);
  expect(startBody).toMatchObject({ questionsExpected: 3, questionPlacement: "end_quiz" });
  const sessionId = startBody.session.id;
  await owner.execute(sql`
    UPDATE watch.session SET started_at = now() - make_interval(secs => ${DURATION_SECONDS + 5})
     WHERE id = ${sessionId}
  `);
  expect((await reportFullCoverage(viewer.cookie, sessionId)).statusCode).toBe(201);

  for (let index = 0; index < QUESTION_COUNT; index += 1) {
    const checkpoint = await app.inject({
      method: "POST",
      url: `/api/watch/sessions/${sessionId}/checkpoints/${String(index)}`,
      headers: { cookie: viewer.cookie },
    });
    expect(checkpoint.statusCode).toBe(201);
    const issued = json<{ token: string; question: { id: string; options: { id: string }[] } }>(
      checkpoint,
    );
    const answer = await app.inject({
      method: "POST",
      url: `/api/watch/sessions/${sessionId}/checkpoints/${String(index)}/answer`,
      headers: { cookie: viewer.cookie },
      payload: {
        token: issued.token,
        selectedOptionId: await choice(issued.question, index < correct),
      },
    });
    expect(answer.statusCode).toBe(201);
  }

  const complete = await app.inject({
    method: "POST",
    url: `/api/watch/sessions/${sessionId}/complete`,
    headers: { cookie: viewer.cookie, "idempotency-key": randomUUID() },
  });
  expect(complete.statusCode).toBe(201);
  const completed = json<{
    granted: boolean;
    pendingPoints: number;
    firstAttempt?: { asked: number; correct: number };
    retry?: QuizRetryStatus;
  }>(complete);
  return { viewer, sessionId, completed };
}

async function startRetry(cookie: string, sessionId: string) {
  return app.inject({
    method: "POST",
    url: `/api/watch/sessions/${sessionId}/retries`,
    headers: { cookie, "idempotency-key": randomUUID() },
  });
}

async function answersFor(started: QuizRetryStarted, correct: number) {
  const answers = [];
  for (const [index, question] of started.questions.entries()) {
    const options = "options" in question ? question.options : undefined;
    answers.push({
      questionId: question.id,
      selectedOptionId: await choice({ id: question.id, options }, index < correct),
    });
  }
  return { answers };
}

function submit(
  cookie: string,
  sessionId: string,
  attemptId: string,
  body: { answers: { questionId: string; selectedOptionId: string }[] },
  key: string = randomUUID(),
) {
  return app.inject({
    method: "POST",
    url: `/api/watch/sessions/${sessionId}/retries/${attemptId}/submit`,
    headers: { cookie, "idempotency-key": key },
    payload: body,
  });
}

/** Starts a retry, answers `correct` of its questions right, and submits it. */
async function retry(cookie: string, sessionId: string, correct: number) {
  const started = await startRetry(cookie, sessionId);
  expect(started.statusCode).toBe(201);
  const attempt = json<QuizRetryStarted>(started);
  const result = await submit(
    cookie,
    sessionId,
    attempt.attemptId,
    await answersFor(attempt, correct),
  );
  expect(result.statusCode).toBe(201);
  return { attempt, result: json<QuizRetryResult>(result) };
}

async function earningFor(userId: string) {
  const rows = await owner.execute<{ paid_points: string; best_correct: number }>(sql`
    SELECT paid_points, best_correct FROM platform.ledger_fake_campaign_earning
     WHERE user_id = ${userId} AND campaign_id = ${campaignId}
  `);
  const row = rows.rows[0];
  return row === undefined
    ? undefined
    : { paid: Number(row.paid_points), best: row.best_correct };
}

async function topUpGrants(userId: string) {
  const rows = await owner.execute<{ points: string; idempotency_key: string }>(sql`
    SELECT points, idempotency_key FROM platform.ledger_fake_grant
     WHERE user_id = ${userId} AND campaign_id = ${campaignId}
       AND idempotency_key LIKE 'watch-topup:%' AND NOT reversed
  `);
  return rows.rows.map((row) => ({ points: Number(row.points), key: row.idempotency_key }));
}

async function refusalOf(cookie: string, sessionId: string) {
  const refused = await startRetry(cookie, sessionId);
  expect(refused.statusCode).toBe(409);
  return json<{ code: string; status: QuizRetryStatus }>(refused);
}

describe("the first attempt", () => {
  it("pays its share of the reward and holds the rest back for the retry window", async () => {
    const { viewer, sessionId, completed } = await earnedSession(1);
    expect(completed).toMatchObject({
      granted: true,
      pendingPoints: SHARE,
      firstAttempt: { asked: 3, correct: 1 },
      retry: { earnedPoints: SHARE, maxPoints: REWARD_POINTS, eligibility: { kind: "allowed" } },
    });
    expect(await earningFor(viewer.userId)).toEqual({ paid: SHARE, best: 1 });

    const reserve = await owner.execute<{ points: string; state: string }>(sql`
      SELECT points, state FROM platform.ledger_fake_hold
       WHERE saga_id = ${`watch-retry-reserve:${sessionId}:1`}
    `);
    expect(reserve.rows[0]).toMatchObject({ state: "held" });
    expect(Number(reserve.rows[0]?.points)).toBe(REWARD_POINTS - SHARE);

    // "Watch again" completes the same paid session: same pay, no second grant.
    const again = await app.inject({
      method: "POST",
      url: `/api/watch/sessions/${sessionId}/complete`,
      headers: { cookie: viewer.cookie, "idempotency-key": randomUUID() },
    });
    expect(again.statusCode).toBe(201);
    expect(json<{ pendingPoints: number }>(again).pendingPoints).toBe(SHARE);
    expect(await earningFor(viewer.userId)).toEqual({ paid: SHARE, best: 1 });
  });
});

describe("a retry", () => {
  it("tops up only the difference over the best score, never past the reward", async () => {
    const { viewer, sessionId } = await earnedSession(1);

    const better = await retry(viewer.cookie, sessionId, 2);
    expect(better.result).toMatchObject({ correct: 2, bestCorrect: 2, toppedUpPoints: SHARE });

    const worse = await retry(viewer.cookie, sessionId, 1);
    expect(worse.result).toMatchObject({ correct: 1, bestCorrect: 2, toppedUpPoints: 0 });

    // The third retry cools down for 30s.
    await rewind(sessionId, 60);
    const perfect = await retry(viewer.cookie, sessionId, 3);
    expect(perfect.result).toMatchObject({
      correct: 3,
      bestCorrect: 3,
      toppedUpPoints: SHARE,
      status: { earnedPoints: REWARD_POINTS, eligibility: { kind: "already_perfect" } },
    });

    expect(await earningFor(viewer.userId)).toEqual({ paid: REWARD_POINTS, best: 3 });
    const grants = await topUpGrants(viewer.userId);
    expect(grants.map((grant) => grant.key).sort()).toEqual(
      [
        `watch-topup:${better.attempt.attemptId}`,
        `watch-topup:${perfect.attempt.attemptId}`,
      ].sort(),
    );
    expect(grants.reduce((total, grant) => total + grant.points, 0)).toBe(REWARD_POINTS - SHARE);
  });

  it("submitted at the same moment under different keys, and replayed, is paid once", async () => {
    const { viewer, sessionId } = await earnedSession(1);
    const started = await startRetry(viewer.cookie, sessionId);
    const attempt = json<QuizRetryStarted>(started);
    const body = await answersFor(attempt, 3);
    const key = randomUUID();

    const raced = await Promise.all([
      submit(viewer.cookie, sessionId, attempt.attemptId, body, key),
      submit(viewer.cookie, sessionId, attempt.attemptId, body),
      submit(viewer.cookie, sessionId, attempt.attemptId, body),
    ]);
    const replay = await submit(viewer.cookie, sessionId, attempt.attemptId, body, key);

    for (const response of [...raced, replay]) {
      expect(response.statusCode).toBe(201);
      expect(json<QuizRetryResult>(response).toppedUpPoints).toBe(REWARD_POINTS - SHARE);
    }
    expect(await topUpGrants(viewer.userId)).toEqual([
      { points: REWARD_POINTS - SHARE, key: `watch-topup:${attempt.attemptId}` },
    ]);
    expect(await earningFor(viewer.userId)).toEqual({ paid: REWARD_POINTS, best: 3 });
  });

  it("answers with the score only, never which answers were right", async () => {
    const { viewer, sessionId } = await earnedSession(1);
    const { result } = await retry(viewer.cookie, sessionId, 2);
    expect(Object.keys(result).sort()).toEqual(Object.keys(quizRetryResultSchema.shape).sort());

    const wire = JSON.stringify(result);
    const keys = await owner.execute<{ question_id: string; option_id: string }>(sql`
      SELECT o.question_id, o.id AS option_id FROM campaign.question_option o
        JOIN campaign.question q ON q.id = o.question_id
       WHERE q.campaign_id = ${campaignId}
    `);
    for (const row of keys.rows) {
      expect(wire).not.toContain(row.question_id);
      expect(wire).not.toContain(row.option_id);
    }
    expect(wire).not.toMatch(/wasCorrect|correctOptionId|correctAnswer/);
  });
});

describe("the retry limits", () => {
  it("cool down from the third retry", async () => {
    const { viewer, sessionId } = await earnedSession(1);
    await retry(viewer.cookie, sessionId, 0);
    await retry(viewer.cookie, sessionId, 0);
    const refused = await refusalOf(viewer.cookie, sessionId);
    expect(refused.code).toBe("retry_not_allowed");
    expect(refused.status.eligibility.kind).toBe("cooling_down");
  });

  it("stop at the daily cap, counting retries on any session", async () => {
    const { viewer, sessionId } = await earnedSession(1);
    // A second (non-earning) session of the same viewer carries 30 retries from today.
    const other = await app.inject({
      method: "POST",
      url: "/api/watch/sessions",
      headers: { cookie: viewer.cookie, "idempotency-key": randomUUID() },
      payload: { campaignId },
    });
    const otherSessionId = json<{ session: { id: string } }>(other).session.id;
    for (let attemptNo = 2; attemptNo < 32; attemptNo += 1) {
      await owner.execute(sql`
        INSERT INTO watch.quiz_attempt
          (id, session_id, user_id, campaign_id, terms_version, attempt_no, kind, asked, correct,
           started_at, expires_at, submitted_at, paid_points, topup_state)
        VALUES (${randomUUID()}, ${otherSessionId}, ${viewer.userId}, ${campaignId}, 1, ${attemptNo},
                'retry', 3, 0, now() - interval '1 hour', now() - interval '50 minutes',
                now() - interval '55 minutes', 0, 'none')
      `);
    }
    const refused = await refusalOf(viewer.cookie, sessionId);
    expect(refused.status.eligibility).toEqual({ kind: "daily_cap" });
  });

  it("ask for a full rewatch after three failed retries, and allow one after it", async () => {
    const { viewer, sessionId } = await earnedSession(1);
    await retry(viewer.cookie, sessionId, 0);
    await retry(viewer.cookie, sessionId, 0);
    await rewind(sessionId, 60);
    await retry(viewer.cookie, sessionId, 0);
    await rewind(sessionId, 3_600);
    expect((await refusalOf(viewer.cookie, sessionId)).status.eligibility).toEqual({
      kind: "rewatch_required",
    });

    expect((await reportFullCoverage(viewer.cookie, sessionId)).statusCode).toBe(201);
    const status = await app.inject({
      method: "GET",
      url: `/api/watch/sessions/${sessionId}/retries`,
      headers: { cookie: viewer.cookie },
    });
    expect(status.statusCode).toBe(200);
    expect(json<QuizRetryStatus>(status).eligibility).toEqual({ kind: "allowed" });
  });
});
