import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { ResultAsync, err, ok } from "neverthrow";
import type { Result } from "neverthrow";
import { ledgerError } from "@yourtal/contracts/ledger-internal/ledger-error";
import type { LedgerError } from "@yourtal/contracts/ledger-internal/ledger-error";
import { toPoints } from "@yourtal/contracts/money";
import {
  DEFAULT_HOLDBACK_HOURS_BY_TIER,
  type GrantRewardRequest,
  type GrantTopUpRequest,
  type TopUp,
} from "@yourtal/contracts/ledger-internal/rewards";
import { questionShare } from "@yourtal/contracts/watch/reward-for-completion";
import type { AppDb } from "../../persistence/drizzle-client";
import { campaignBudgetRefusal } from "./fake-ledger-campaign-budget";
import { earnCapRefusal } from "./fake-ledger-earn-caps";

/**
 * Best-score retries in the fake ledger (owner decision 2026-12-04), the
 * same rules as services/ledger's `reward/topup.go`: a `per_question` first
 * grant opens a per-viewer running total (`platform.ledger_fake_campaign_earning`),
 * and a retry that beats the best score is paid only the difference. The
 * per-user lock and the running total's row lock serialise concurrent
 * retries, and the table's CHECK keeps the total at or under the reward.
 */
type Executor = Pick<AppDb, "execute">;

type TermsRow = {
  readonly scoring_rule: string;
  readonly question_count: number;
  readonly reward_points: string;
};

type EarningRow = {
  readonly session_id: string;
  readonly terms_version: number;
  readonly question_count: number;
  readonly max_points: string;
  readonly paid_points: string;
  readonly best_correct: number;
};

async function termsOf(
  executor: Executor,
  campaignId: string,
  version: number,
): Promise<TermsRow | null> {
  const rows = await executor.execute<TermsRow>(sql`
    SELECT scoring_rule, question_count, reward_points FROM campaign.terms_version
     WHERE campaign_id = ${campaignId}::uuid AND version = ${version}
  `);
  return rows.rows[0] ?? null;
}

/**
 * Go's `campaignGrant` half for `per_question` terms: the attested asked
 * count must be the frozen count. Returns a refusal, or the terms to open
 * the running total with (null for older scoring rules).
 */
export async function perQuestionFirstGrant(
  executor: Executor,
  request: GrantRewardRequest,
): Promise<Result<TermsRow | null, LedgerError>> {
  const terms = await termsOf(executor, request.campaignId, request.attestation.termsVersion);
  if (terms?.scoring_rule !== "per_question") return ok(null);
  if (request.attestation.asked !== terms.question_count) {
    return err(
      ledgerError(
        "refused",
        `${String(request.attestation.asked)} questions asked, the terms ask ${String(terms.question_count)}`,
      ),
    );
  }
  return ok(terms);
}

/** Opens the running total with a first grant; a replay leaves a raised total alone. */
export async function openRunningTotal(
  executor: Executor,
  request: GrantRewardRequest,
  terms: TermsRow,
): Promise<void> {
  const { attestation } = request;
  const max = Number(terms.reward_points);
  await executor.execute(sql`
    INSERT INTO platform.ledger_fake_campaign_earning
      (user_id, campaign_id, region, terms_version, session_id, question_count,
       max_points, paid_points, best_correct)
    VALUES (${request.userId}, ${request.campaignId}, ${request.region}, ${attestation.termsVersion},
            ${attestation.sessionId}, ${terms.question_count}, ${max},
            ${questionShare(max, terms.question_count, attestation.correct)}, ${attestation.correct})
    ON CONFLICT (user_id, campaign_id) DO NOTHING
  `);
}

function totals(
  request: GrantTopUpRequest,
  row: EarningRow,
  paid: { grantId: string; points: number; unlockAt: string } | null,
): TopUp {
  return {
    grantId: paid?.grantId ?? null,
    userId: request.userId,
    region: request.region,
    points: toPoints(paid?.points ?? 0),
    bestCorrect: row.best_correct,
    paidPoints: toPoints(Number(row.paid_points)),
    maxPoints: toPoints(Number(row.max_points)),
    unlockAt: paid?.unlockAt ?? null,
  };
}

export function grantTopUp(db: AppDb, request: GrantTopUpRequest): ResultAsync<TopUp, LedgerError> {
  return new ResultAsync(db.transaction((tx) => topUpIn(tx, request)));
}

async function topUpIn(
  tx: Executor,
  request: GrantTopUpRequest,
): Promise<Result<TopUp, LedgerError>> {
  const a = request.attestation;
  const live = await tx.execute<{ id: string }>(sql`
    SELECT id FROM campaign.campaigns
     WHERE id = ${request.campaignId}::uuid AND lifecycle_state = 'live' AND region = ${request.region}
  `);
  if (live.rows[0] === undefined) {
    return err(
      ledgerError("refused", `campaign ${request.campaignId} is not live in ${request.region}`),
    );
  }
  const terms = await termsOf(tx, request.campaignId, a.termsVersion);
  if (terms?.scoring_rule !== "per_question" || a.asked !== terms.question_count) {
    return err(ledgerError("refused", `terms ${String(a.termsVersion)} cannot be topped up`));
  }
  if (a.correct > a.asked) {
    return err(ledgerError("refused", "an attempt cannot score above what it asked"));
  }

  // Go's LockUserGrants, then the running total's row lock.
  await tx.execute(sql`
    SELECT pg_advisory_xact_lock(hashtextextended('fake-ledger.grant:' || ${request.userId}::text, 0))
  `);
  const locked = await tx.execute<EarningRow>(sql`
    SELECT session_id, terms_version, question_count, max_points, paid_points, best_correct
      FROM platform.ledger_fake_campaign_earning
     WHERE user_id = ${request.userId} AND campaign_id = ${request.campaignId}
     FOR UPDATE
  `);
  const earning = locked.rows[0];
  if (earning === undefined) {
    return err(ledgerError("refused", `no first grant for ${request.campaignId}`));
  }
  if (earning.session_id !== a.sessionId || earning.terms_version !== a.termsVersion) {
    return err(ledgerError("refused", "the attempt is not on the session that earned"));
  }

  const replayed = await tx.execute<{
    id: string;
    kind: string;
    user_id: string;
    campaign_id: string | null;
    points: string;
    unlock_at: string | Date;
  }>(sql`
    SELECT id, kind, user_id, campaign_id, points, unlock_at
      FROM platform.ledger_fake_grant WHERE idempotency_key = ${request.idempotencyKey}
  `);
  const prior = replayed.rows[0];
  if (prior !== undefined) {
    if (
      prior.kind !== "campaign" ||
      prior.user_id !== request.userId ||
      prior.campaign_id !== request.campaignId
    ) {
      return err(
        ledgerError(
          "idempotency_conflict",
          `idempotency key ${request.idempotencyKey} was already used for a different grant`,
        ),
      );
    }
    return ok(
      totals(request, earning, {
        grantId: prior.id,
        points: Number(prior.points),
        unlockAt: new Date(prior.unlock_at).toISOString(),
      }),
    );
  }

  const paidSoFar = Number(earning.paid_points);
  const max = Number(earning.max_points);
  const delta = questionShare(max, earning.question_count, a.correct) - paidSoFar;
  if (a.correct <= earning.best_correct || delta <= 0) return ok(totals(request, earning, null));

  const capped = await earnCapRefusal(tx, {
    userId: request.userId,
    region: request.region,
    points: delta,
    ageBand: request.ageBand,
  });
  if (capped !== null) return err(capped);
  const overBudget = await campaignBudgetRefusal(
    tx,
    request.campaignId,
    request.region,
    request.holdId ?? "",
    delta,
  );
  if (overBudget !== null) return err(overBudget);

  const drawn = await drawPoints(tx, request, delta);
  if (drawn.isErr()) return err(drawn.error);

  const id = randomUUID();
  const holdbackHours = DEFAULT_HOLDBACK_HOURS_BY_TIER[request.trustTier];
  const inserted = await tx.execute<{ unlock_at: string | Date }>(sql`
    INSERT INTO platform.ledger_fake_grant
      (id, kind, user_id, region, points, unlock_at, granted_at, idempotency_key, campaign_id, allocation_id)
    VALUES (${id}, 'campaign', ${request.userId}, ${request.region}, ${delta},
            now() + make_interval(hours => ${holdbackHours}), now(), ${request.idempotencyKey},
            ${request.campaignId}, ${drawn.value})
    RETURNING unlock_at
  `);
  const unlockAt = inserted.rows[0]?.unlock_at;
  if (unlockAt === undefined) throw new Error("the fake top-up grant insert returned no row");

  // Guarded: the CHECK also refuses paid_points > max_points, so an
  // arithmetic slip fails the whole transaction rather than overpaying.
  const raised = await tx.execute<EarningRow>(sql`
    UPDATE platform.ledger_fake_campaign_earning
       SET paid_points = paid_points + ${delta}, best_correct = ${a.correct}
     WHERE user_id = ${request.userId} AND campaign_id = ${request.campaignId}
       AND best_correct < ${a.correct} AND paid_points + ${delta} <= max_points
    RETURNING session_id, terms_version, question_count, max_points, paid_points, best_correct
  `);
  const after = raised.rows[0];
  if (after === undefined) throw new Error("the running total moved under its own row lock");
  return ok(
    totals(request, after, {
      grantId: id,
      points: delta,
      unlockAt: new Date(unlockAt).toISOString(),
    }),
  );
}

/**
 * Where the top-up's points come from: the retry reserve hold when it is
 * still held (consumed, its surplus back to the allocation), otherwise the
 * campaign's own allocation directly. Answers the allocation drawn from.
 */
async function drawPoints(
  tx: Executor,
  request: GrantTopUpRequest,
  delta: number,
): Promise<Result<string, LedgerError>> {
  if (request.holdId !== undefined) {
    const holds = await tx.execute<{
      allocation_id: string;
      points: string;
      state: string;
      campaign_id: string | null;
    }>(sql`
      SELECT allocation_id, points, state, campaign_id FROM platform.ledger_fake_hold
       WHERE id = ${request.holdId} FOR UPDATE
    `);
    const hold = holds.rows[0];
    if (
      hold !== undefined &&
      hold.campaign_id !== null &&
      hold.campaign_id !== request.campaignId
    ) {
      return err(ledgerError("refused", `hold ${request.holdId} belongs to another campaign`));
    }
    if (hold?.state === "held") {
      const surplus = Number(hold.points) - delta;
      // A shortfall is claimed BEFORE the hold is consumed: a refused claim
      // must leave the hold untouched (the transaction commits on `err`).
      if (surplus < 0) {
        const claimed = await claim(tx, hold.allocation_id, -surplus);
        if (claimed.isErr()) return claimed;
      }
      await tx.execute(
        sql`UPDATE platform.ledger_fake_hold SET state = 'consumed' WHERE id = ${request.holdId}`,
      );
      if (surplus > 0) {
        await tx.execute(sql`
          UPDATE platform.ledger_fake_allocation SET remaining_points = remaining_points + ${surplus}
           WHERE id = ${hold.allocation_id}
        `);
      }
      return ok(hold.allocation_id);
    }
  }
  const configs = await tx.execute<{ allocation_id: string }>(sql`
    SELECT allocation_id FROM campaign.reward_config WHERE campaign_id = ${request.campaignId}::uuid
  `);
  const allocationId = configs.rows[0]?.allocation_id;
  if (allocationId === undefined) {
    return err(ledgerError("refused", `campaign ${request.campaignId} has no reward config`));
  }
  return claim(tx, allocationId, delta);
}

async function claim(
  tx: Executor,
  allocationId: string,
  points: number,
): Promise<Result<string, LedgerError>> {
  const claimed = await tx.execute<{ id: string }>(sql`
    UPDATE platform.ledger_fake_allocation SET remaining_points = remaining_points - ${points}
     WHERE id = ${allocationId} AND remaining_points >= ${points}
    RETURNING id
  `);
  if (claimed.rows[0] === undefined) {
    return err(
      ledgerError(
        "allocation_exhausted",
        `allocation ${allocationId} has fewer than ${String(points)} points remaining`,
      ),
    );
  }
  return ok(allocationId);
}
