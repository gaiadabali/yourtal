import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { ledgerError } from "@yourtal/contracts/ledger-internal/ledger-error";
import type { LedgerError } from "@yourtal/contracts/ledger-internal/ledger-error";
import type {
  AgeBand,
  Grant,
  GrantActionRequest,
  GrantRewardRequest,
  GrantTopUpRequest,
  TopUp,
} from "@yourtal/contracts/ledger-internal/rewards";
import { ageYearsFrom, isAdultAge } from "@yourtal/jurisdiction/age";
import { DrizzleUserProfileRepository } from "../../modules/identity/persistence/drizzle-user-profile.repository";
import type { AppDb } from "../persistence/drizzle-client";
import type { LedgerInternalClient } from "./ledger-internal-client";

/** Thrown (never surfaced past this file) when a grant's userId has no `identity.user_profile` row to derive an ageBand from. */
class NoProfileForAgeBandError extends Error {
  constructor(userId: string) {
    super(`no identity.user_profile row for user ${userId}; ageBand cannot be derived`);
  }
}

/** "adult" for an 18+ profile. No profile (fail closed) or a profile under 18 is refused, never defaulted. */
function resolveAgeBand(
  profiles: DrizzleUserProfileRepository,
  userId: string,
): ResultAsync<AgeBand, LedgerError> {
  const promise = profiles.findByUserId(userId).then((profile) => {
    if (profile === null) throw new NoProfileForAgeBandError(userId);
    return isAdultAge(ageYearsFrom(profile.dateOfBirth, new Date()));
  });
  return ResultAsync.fromPromise(promise, (cause) =>
    ledgerError("region_mismatch", cause instanceof Error ? cause.message : String(cause)),
  ).andThen((isAdult) =>
    isAdult
      ? okAsync<AgeBand, LedgerError>("adult")
      : errAsync<AgeBand, LedgerError>(
          ledgerError("audience_blocked", `user ${userId} is under 18; no grant is made`),
        ),
  );
}

/**
 * Sets every grant's ageBand from the user's own DOB; a caller-supplied value
 * is ignored. A profile under 18 or no profile refuses the grant. Only the
 * three grant methods are overridden; the rest resolve to `inner` through the
 * prototype.
 */
export function withAgeBandEnrichment(
  inner: LedgerInternalClient,
  db: AppDb,
): LedgerInternalClient {
  const profiles = new DrizzleUserProfileRepository(db);
  const wrapped: LedgerInternalClient = Object.create(inner) as LedgerInternalClient;

  Object.assign(wrapped, {
    grantReward: (request: GrantRewardRequest): ResultAsync<Grant, LedgerError> =>
      resolveAgeBand(profiles, request.userId).andThen((ageBand) =>
        inner.grantReward({ ...request, ageBand }),
      ),
    grantAction: (request: GrantActionRequest): ResultAsync<Grant, LedgerError> =>
      resolveAgeBand(profiles, request.userId).andThen((ageBand) =>
        inner.grantAction({ ...request, ageBand }),
      ),
    grantTopUp: (request: GrantTopUpRequest): ResultAsync<TopUp, LedgerError> =>
      resolveAgeBand(profiles, request.userId).andThen((ageBand) =>
        inner.grantTopUp({ ...request, ageBand }),
      ),
  });

  return wrapped;
}
