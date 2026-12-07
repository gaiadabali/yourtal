import { jurisdictionCodeSchema } from "@yourtal/jurisdiction/jurisdiction-code";
import { latestPerPurpose } from "./consent-record";
import type { ConsentRecord } from "./consent-record";
import { currentPolicyVersion } from "./policy-version";
import { GOD_GROUP_NOTICE, godPolicyVersionId } from "./god-group-notice";
import { definitionFor, isProhibitedIn } from "./purpose-catalogue";
import type { ConsentPhase } from "./purpose-catalogue";
import { requiresConsent } from "./purpose";
import type { ProcessingPurpose } from "./purpose";
import type { ConsentDecision } from "./decision";

/**
 * 12.1.c: "minors get declared interests only, never inferred ones."
 * `declared_interest_targeting` (the user's own chosen interests) stays
 * open to a teen; these two build a profile FROM their behaviour instead
 * (what they watch/click, or what snap-apps says they bought), which is
 * exactly the inference the rule forbids -- refused regardless of consent,
 * jurisdiction or phase, the same absolute shape `prohibitedIn` already
 * gives `behavioural_profiling` for AU.
 */
const MINORS_DECLARED_INTERESTS_ONLY: readonly ProcessingPurpose[] = [
  "behavioural_profiling",
  "purchase_history_targeting",
];

/**
 * 12.4.b (#2): purposes a teen may never self-consent to, even though an
 * adult can. Unlike `MINORS_DECLARED_INTERESTS_ONLY` these are not about
 * inference from behaviour -- `marketing_communications` and
 * `market_research_panel` are a teen being solicited or sold to a panel
 * buyer, and `sister_app_profile_sharing` is a teen's profile leaving
 * YourTal for another app entirely. All three stay refused for a teen even
 * when a granted record already exists (a stale grant from before an
 * account's age was known, or a record imported `from_import_from_sister_
 * app` -- see `purpose.ts`'s own catalogue), the same "a stored yes cannot
 * reach this decision" shape `MINORS_DECLARED_INTERESTS_ONLY` uses.
 *
 * Exported so `apps/api`'s consent and linked-apps controllers can refuse
 * the WRITE (a teen trying to grant one of these) with the same list this
 * query refuses the READ side with -- one list, not two that could drift.
 */
export const TEEN_CONSENT_NOT_ALLOWED: readonly ProcessingPurpose[] = [
  "marketing_communications",
  "market_research_panel",
  "sister_app_profile_sharing",
  // Teens are never profiled (owner rule): no level beyond 1, not even through a guardian.
  "profile_occupation",
  "profile_spending",
  "profile_inbox_interests",
];

/** The levelled-profile purposes, agreed under the GOD Group Privacy Notice's version. */
export const PROFILE_LEVEL_PURPOSES: readonly ProcessingPurpose[] = [
  "profile_occupation",
  "profile_spending",
  "profile_inbox_interests",
];

/**
 * "May I use this signal for X?" — YT-0036 AC2, and the only function any
 * other service should call.
 *
 * `docs/19` item 5: *"the consent service answers 'may I use this signal for
 * this purpose?' and the answer is load-bearing, not advisory."* Load-bearing
 * means no service reads a consent flag and decides for itself. There is
 * deliberately no exported way to fetch the raw records for a purpose — the
 * only thing on offer is the answer.
 *
 * ## The order of the checks IS the correctness argument
 *
 * Each step can only ever turn an allow into a deny, and the expensive
 * questions come last. Reordering this weakens it:
 *
 *   1. **Unknown purpose** -> deny. Not something we have a lawful basis
 *      statement for, so there is no basis to rely on.
 *   2. **Unknown jurisdiction** -> deny. We cannot know what is lawful.
 *   3. **Prohibited here** -> deny, BEFORE looking at consent. This is the
 *      step most implementations do not have. `docs/19`: *"with consent we
 *      can do anything"* is false — Australia's reform applies a "fair and
 *      reasonable" test **regardless of consent**, so a granted record must
 *      not be able to reach this decision. Checking consent first and this
 *      second would still return the right answer today, but it invites the
 *      next person to short-circuit on a cached grant.
 *   3.5. **Minors get declared interests only** -> deny, same shape as (3):
 *      a teen's own granted consent record must not be able to reach
 *      `behavioural_profiling`/`purchase_history_targeting` either — see
 *      `MINORS_DECLARED_INTERESTS_ONLY` above.
 *   3.6. **A teen may not self-consent to this purpose** -> deny, same
 *      absolute shape as (3.5): `marketing_communications`/`market_
 *      research_panel`/`sister_app_profile_sharing` are refused for a teen
 *      regardless of any record — see `TEEN_CONSENT_NOT_ALLOWED` above.
 *   4. **Phase gate** -> deny. `docs/16` D3 holds purchase-history targeting
 *      to Phase 2. Consent collected early does not advance the phase.
 *   5. **Lawful basis is not consent** -> allow. Asking permission for
 *      something we will do anyway (issuing the voucher they earned) trains
 *      people to click through and devalues the consent we actually need.
 *   6. **Consent record** -> the ordinary path: present, granted, and
 *      against the current policy version.
 *
 * Every failure mode resolves to a denial. There is no path through this
 * function that returns `allowed: true` because something could not be
 * determined.
 */
export interface ConsentQuery {
  readonly purpose: string;
  readonly jurisdiction: string;
  /**
   * The subject's consent records. Passing them in rather than fetching
   * keeps this package free of storage concerns and, more usefully, makes
   * every decision reproducible from its inputs in a test or an audit.
   */
  readonly records: readonly ConsentRecord[];
  /** Which phase the platform is in. `docs/16` D3 gates purposes on this. */
  readonly currentPhase: ConsentPhase;
  /**
   * 12.1.c: the subject's age band, when known. `undefined` (an anonymous
   * subject, or a caller that has not looked it up) does not restrict
   * anything here -- the minors-only refusal below can only ever narrow an
   * allow, never widen one, so a caller that omits it simply gets the same
   * answer this function always gave before this field existed.
   */
  readonly ageBand?: "teen" | "adult";
}

const PHASE_ORDER: readonly ConsentPhase[] = ["P1", "P2", "P3"];

export function mayUseSignalFor(query: ConsentQuery): ConsentDecision {
  // 1. Is this a purpose we have a lawful basis statement for at all?
  const definition = definitionFor(query.purpose);
  if (definition === undefined) {
    return { allowed: false, reason: { type: "unknown_purpose", purpose: query.purpose } };
  }

  // 2. Do we know what is lawful where this is happening?
  const jurisdiction = jurisdictionCodeSchema.safeParse(query.jurisdiction);
  if (!jurisdiction.success) {
    return {
      allowed: false,
      reason: { type: "unknown_jurisdiction", jurisdiction: query.jurisdiction },
    };
  }

  // 3. Unlawful here even with consent. Checked before any record is read.
  if (isProhibitedIn(definition, jurisdiction.data)) {
    return {
      allowed: false,
      reason: { type: "prohibited_in_jurisdiction", jurisdiction: jurisdiction.data },
    };
  }

  // 3.5. Same absolute shape as step 3: a minor's own inferred profile is
  // never on offer, so this is checked before any record is read too --
  // a granted consent record must not be able to reach this decision any
  // more than a granted one can override `prohibited_in_jurisdiction`.
  if (query.ageBand === "teen" && MINORS_DECLARED_INTERESTS_ONLY.includes(definition.purpose)) {
    return { allowed: false, reason: { type: "minors_declared_interests_only" } };
  }

  // 3.6. Same shape again: a teen's own granted record for one of these
  // three purposes must not be able to reach an allow either -- checked
  // before the record is read, exactly like 3 and 3.5.
  if (query.ageBand === "teen" && TEEN_CONSENT_NOT_ALLOWED.includes(definition.purpose)) {
    return { allowed: false, reason: { type: "teen_consent_not_allowed" } };
  }

  // 4. Have we earned the right to use this yet?
  if (!phaseReached(query.currentPhase, definition.availableFromPhase)) {
    return {
      allowed: false,
      reason: {
        type: "not_available_yet",
        availableFromPhase: definition.availableFromPhase,
        currentPhase: query.currentPhase,
      },
    };
  }

  // 5. Bases that are not consent need no record, and must not ask for one.
  if (!requiresConsent(definition.lawfulBasis)) {
    return { allowed: true, basis: { type: definition.lawfulBasis } };
  }

  // 6. The ordinary path.
  const versionId = currentVersionIdFor(definition.purpose, jurisdiction.data);
  if (versionId === undefined) {
    // Unreachable while step 2 passed, but a missing version must never be
    // read as "no version required".
    return {
      allowed: false,
      reason: { type: "unknown_jurisdiction", jurisdiction: query.jurisdiction },
    };
  }

  const record = latestPerPurpose(query.records).get(`${definition.purpose}:${jurisdiction.data}`);
  if (record === undefined) {
    return { allowed: false, reason: { type: "consent_not_given" } };
  }
  if (record.state === "withdrawn") {
    return {
      allowed: false,
      reason: { type: "consent_withdrawn", withdrawnAt: record.recordedAt },
    };
  }
  // 6.5. god/TASKS.md 9.1.c: a teen's GOD consent counts only when their
  // guardian gave it. A grant from any other source (the teen themselves, an
  // import) cannot reach an allow.
  if (
    query.ageBand === "teen" &&
    GUARDIAN_ONLY_FOR_TEENS.includes(definition.purpose) &&
    record.source !== "guardian_consent"
  ) {
    return { allowed: false, reason: { type: "teen_consent_not_allowed" } };
  }
  if (record.policyVersionId !== versionId) {
    return {
      allowed: false,
      reason: {
        type: "consent_stale",
        consentedVersionId: record.policyVersionId,
        currentVersionId: versionId,
      },
    };
  }

  return { allowed: true, basis: { type: "consent", policyVersionId: versionId } };
}

/**
 * Purposes a teen may hold only through their guardian: the teen cannot
 * grant them, but the guardian can, in the guardian-consent flow.
 */
export const GUARDIAN_ONLY_FOR_TEENS: readonly ProcessingPurpose[] = ["god_group_insights"];

/**
 * The wording version a record must match. `god_group_insights` is agreed to
 * against the GOD Group Privacy Notice, shared by the three apps, rather than
 * YourTal's own per-jurisdiction policy.
 */
function currentVersionIdFor(purpose: ProcessingPurpose, jurisdiction: string): string | undefined {
  if (purpose === "god_group_insights" || PROFILE_LEVEL_PURPOSES.includes(purpose)) {
    return godPolicyVersionId(GOD_GROUP_NOTICE.id, GOD_GROUP_NOTICE.version);
  }
  return currentPolicyVersion(jurisdiction)?.id;
}

function phaseReached(current: ConsentPhase, required: ConsentPhase): boolean {
  return PHASE_ORDER.indexOf(current) >= PHASE_ORDER.indexOf(required);
}
