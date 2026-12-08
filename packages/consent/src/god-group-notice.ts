import { z } from "zod";
import { jurisdictionCodeSchema } from "@yourtal/jurisdiction/jurisdiction-code";
import type { ConsentRecord, ConsentSource } from "./consent-record";
import { GOD_GROUP_NOTICE } from "./god-group-notice-constants";

/**
 * The GOD Group Privacy Notice (god/TASKS.md 9.1). YourTal, SnapApp and Free
 * Tax Returns belong to one group, GOD; nobody's data enters GOD until they
 * accept this notice. The id, version, decisions and methods below are the
 * shared contract: identical in all three apps, so GOD can read one shape
 * from each.
 *
 * A new version re-asks everyone: a decision recorded against an older
 * version no longer counts, the same "material change" rule
 * `policy-version.ts` applies to the per-purpose consents.
 */
export { GOD_GROUP_NOTICE };

export interface GodGroupNotice {
  readonly id: string;
  readonly version: string;
  readonly effectiveFrom: string;
  readonly url: string;
}

export const godConsentDecisionSchema = z.enum(["accepted", "declined", "withdrawn"]);
export type GodConsentDecision = z.infer<typeof godConsentDecisionSchema>;

/**
 * How a new decision is made. `request` is the withdrawal asked for through
 * the request form (founder, Q4); it only ever records `withdrawn`.
 */
export const godConsentMethodSchema = z.enum(["registration", "next_sign_in", "request"]);
export type GodConsentMethod = z.infer<typeof godConsentMethodSchema>;

/** Stored rows can still carry the retired `guardian` method and `teen` track. */
const storedMethodSchema = z.enum(["registration", "next_sign_in", "guardian", "request"]);
const storedTrackSchema = z.enum(["adult", "teen"]);

/** One append-only row of `identity.god_group_consent`, or the current one per person. */
export const godConsentRecordSchema = z
  .object({
    userId: z.string().min(1),
    region: jurisdictionCodeSchema,
    noticeId: z.string().min(1),
    noticeVersion: z.string().min(1),
    decision: godConsentDecisionSchema,
    method: storedMethodSchema,
    track: storedTrackSchema,
    recordedAt: z.iso.datetime({ offset: true }),
  })
  .strict();

export type GodConsentRecord = z.infer<typeof godConsentRecordSchema>;

/**
 * Whether to show the person the notice box (Accept / Not now) now. Asked
 * again only when the version changes; a decision left on a retired track
 * is not theirs and counts as none.
 */
export function shouldBeAsked(
  current: GodConsentRecord | null,
  notice: GodGroupNotice = GOD_GROUP_NOTICE,
): boolean {
  if (current === null) return true;
  if (current.noticeVersion !== notice.version) return true;
  return current.track !== "adult";
}

/**
 * Whether this person's data may enter GOD. Only an acceptance of the current
 * version counts, made on the adult track. Everything else (none, declined,
 * withdrawn, stale, a legacy teen-track row) keeps them out.
 */
export function isInGod(
  current: GodConsentRecord | null,
  notice: GodGroupNotice = GOD_GROUP_NOTICE,
): boolean {
  if (current === null || current.decision !== "accepted") return false;
  return current.noticeVersion === notice.version && current.track === "adult";
}

/** The `policyVersionId` a GOD decision is recorded against in `ConsentRecord` terms. */
export function godPolicyVersionId(noticeId: string, noticeVersion: string): string {
  return `${noticeId}@${noticeVersion}`;
}

const SOURCE_FOR_METHOD: Readonly<Record<GodConsentRecord["method"], ConsentSource>> = {
  registration: "onboarding",
  next_sign_in: "contextual_prompt",
  guardian: "guardian_consent",
  request: "withdrawal_request",
};

/**
 * A GOD decision as the `god_group_insights` record `mayUseSignalFor` reads.
 * Only `accepted` grants; a decline and a withdrawal both read as withdrawn.
 */
export function toConsentRecord(record: GodConsentRecord): ConsentRecord {
  return {
    userId: record.userId,
    purpose: "god_group_insights",
    jurisdiction: record.region,
    policyVersionId: godPolicyVersionId(record.noticeId, record.noticeVersion),
    state: record.decision === "accepted" ? "granted" : "withdrawn",
    recordedAt: record.recordedAt,
    source: SOURCE_FOR_METHOD[record.method],
  };
}
