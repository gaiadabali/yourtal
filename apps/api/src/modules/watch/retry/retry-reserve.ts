import { Inject, Injectable, Logger } from "@nestjs/common";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import { toPoints } from "@yourtal/contracts/money";
import type { Region } from "@yourtal/contracts/region";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import {
  QUIZ_RETRY_POLICY_SETTING_KEY,
  parseQuizRetryPolicy,
  retryWindowEndsAt,
  type QuizRetryPolicy,
} from "@yourtal/contracts/watch/quiz-retry";
import { questionShare } from "@yourtal/contracts/watch/reward-for-completion";
import { LEDGER_INTERNAL_CLIENT } from "../../../shared/ledger-client/ledger-internal-client";
import type { LedgerInternalClient } from "../../../shared/ledger-client/ledger-internal-client";
import { CAMPAIGN_REPOSITORY } from "../../campaign/persistence/campaign.repository";
import type { CampaignRepository } from "../../campaign/persistence/campaign.repository";
import { QUIZ_ATTEMPT_REPOSITORY } from "./quiz-attempt.repository";
import type { QuizAttemptRepository } from "./quiz-attempt.repository";

/**
 * The retry policy and the retry reserve hold (owner decision 2026-12-04).
 *
 * After the first grant, the difference between the reward and what the
 * first score paid is held on the campaign's allocation until the retry
 * window ends, so an improved score is not refused because the budget ran
 * out meanwhile. A top-up consumes that hold and a new one is placed for
 * what is still unpaid. Placing it may fail (the budget is already spent):
 * that is logged and the top-up later draws directly, or is refused.
 */
@Injectable()
export class RetryReserve {
  private readonly logger = new Logger("RetryReserve");

  constructor(
    @Inject(QUIZ_ATTEMPT_REPOSITORY) private readonly attempts: QuizAttemptRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
  ) {}

  /** The region's `quiz_retry_policy`; missing or malformed is null, which means retries are off. */
  async policyFor(region: Region): Promise<QuizRetryPolicy | null> {
    const settings = await this.ledger.getSettings(region);
    const value = settings.find((setting) => setting.key === QUIZ_RETRY_POLICY_SETTING_KEY)?.value;
    return parseQuizRetryPolicy(value);
  }

  /**
   * Holds `R - share(bestCorrect)` until the window ends, under saga
   * `watch-retry-reserve:{sessionId}:{n}` (n = the attempt that left this
   * remainder, so a replay of the same step finds the same hold).
   */
  async place(input: {
    readonly session: WatchSession;
    readonly terms: CampaignTerms;
    readonly region: Region;
    readonly bestCorrect: number;
    readonly step: number;
    readonly now: Date;
  }): Promise<void> {
    const { session, terms } = input;
    const remainder =
      terms.rewardPoints -
      questionShare(terms.rewardPoints, terms.questionCount, input.bestCorrect);
    const policy = await this.policyFor(input.region);
    const firstCompletedAt =
      session.completedAt === null ? input.now : new Date(session.completedAt);
    const ttlSeconds =
      policy === null
        ? 0
        : Math.floor(
            (retryWindowEndsAt(policy, firstCompletedAt).getTime() - input.now.getTime()) / 1_000,
          );
    if (policy?.enabled !== true || remainder <= 0 || ttlSeconds <= 0) {
      await this.attempts.setReserveHold(session.id, null);
      return;
    }
    const config = await this.campaigns.rewardConfigFor(session.campaignId);
    if (config === null) {
      await this.attempts.setReserveHold(session.id, null);
      return;
    }
    const held = await this.ledger.hold({
      allocationId: config.allocationId,
      points: toPoints(remainder),
      sagaId: `watch-retry-reserve:${session.id}:${String(input.step)}`,
      ttlSeconds,
      campaignId: session.campaignId,
    });
    if (held.isErr()) {
      this.logger.warn(`retry reserve not held — session=${session.id} ${held.error.code}`);
      await this.attempts.setReserveHold(session.id, null);
      return;
    }
    await this.attempts.setReserveHold(session.id, held.value.holdId);
  }
}
