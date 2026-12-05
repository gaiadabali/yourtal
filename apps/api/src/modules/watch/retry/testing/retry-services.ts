import type { EarningIdentityCheck } from "../../../auth/earning-check/earning-identity-check";
import type { CampaignRepository } from "../../../campaign/persistence/campaign.repository";
import type { LedgerInternalClient } from "../../../../shared/ledger-client/ledger-internal-client";
import type { AppDb } from "../../../../shared/persistence/drizzle-client";
import type { WatchSessionRepository } from "../../persistence/drizzle-watch-session.repository";
import { DrizzleQuestionBankRepository } from "../../question/question-bank.repository";
import { DrizzleQuizAttemptRepository } from "../quiz-attempt.repository";
import { QuizRetryService } from "../quiz-retry.service";
import { RetryReserve } from "../retry-reserve";
import { RetrySubmission } from "../retry-submission";

/** The retry collaborators `WatchController` and `QuizRetryController` take, built by hand for a test. */
export function retryServicesFor(deps: {
  readonly db: AppDb;
  readonly sessions: WatchSessionRepository;
  readonly campaigns: CampaignRepository;
  readonly ledger: LedgerInternalClient;
  readonly identityCheck: EarningIdentityCheck;
  readonly checkpointSecret: string;
  readonly attestationSecret: string;
}): { retries: QuizRetryService; submission: RetrySubmission } {
  const attempts = new DrizzleQuizAttemptRepository(deps.db);
  const bank = new DrizzleQuestionBankRepository(deps.db);
  const reserve = new RetryReserve(attempts, deps.campaigns, deps.ledger);
  const retries = new QuizRetryService(
    attempts,
    deps.sessions,
    deps.campaigns,
    bank,
    deps.checkpointSecret,
    reserve,
  );
  const submission = new RetrySubmission(
    attempts,
    bank,
    deps.ledger,
    deps.identityCheck,
    deps.attestationSecret,
    retries,
    reserve,
  );
  return { retries, submission };
}
