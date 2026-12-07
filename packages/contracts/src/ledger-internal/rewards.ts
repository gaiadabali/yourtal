import * as z from "zod";
import { pointsSchema } from "../money/money";
import { regionSchema } from "../region/region";

/** TASKS.md 1.2.a's earning-and-spending group. */

/** F12's holdback-by-trust-tier table. Demo viewer accounts are tier 3. */
export const trustTierSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export type TrustTier = z.infer<typeof trustTierSchema>;

/**
 * 12.1.c: F12's teen earn cap needs the principal's real age band on every
 * grant. `services/ledger` refuses a grant whose `ageBand` is missing or not
 * one of these two values — an unknown age must never fall back to the
 * (larger) adult cap. Optional here (not on the Go side — see
 * `earning_routes.go`'s `ageBandFor`): a caller like
 * `watch.controller.ts`/`streak.service.ts` never sets this field itself,
 * because `apps/api/src/shared/ledger-client`'s enrichment layer derives it
 * from the user's own profile date of birth and sets it centrally, on every
 * `grantReward`/`grantAction`, before the request reaches the wire — the
 * server owns the truth, never a caller further up.
 */
export const ageBandSchema = z.enum(["teen", "adult"]);
export type AgeBand = z.infer<typeof ageBandSchema>;

/**
 * F12 default holdback hours, indexed by trust tier — 72/48/24/0. A fixed
 * constant here until 1.2.f's `platform.region_setting` makes it a per-region
 * value `ledger-internal.getSettings` can read instead (that task is a
 * separate agent's; this is the value it will eventually override).
 */
export const DEFAULT_HOLDBACK_HOURS_BY_TIER: Readonly<Record<TrustTier, number>> = {
  0: 72,
  1: 48,
  2: 24,
  3: 0,
};

export const grantKindSchema = z.enum(["campaign", "streak", "receipt", "goodwill"]);
export type GrantKind = z.infer<typeof grantKindSchema>;

/**
 * apps/api's signed attestation of one completed reward session (4.4.c,
 * EW-12). The ledger pays only a completion it verifies, and computes the
 * points from the terms version it names (4.4.a-b). Signed by
 * `signRewardAttestation` in apps/api's ledger client.
 */
export const rewardAttestationSchema = z.object({
  sessionId: z.string().min(1),
  termsVersion: z.number().int().min(1),
  /** RFC3339 in whole seconds, UTC: `2026-09-26T10:00:00Z`. */
  completedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
  asked: z.number().int().min(0),
  correct: z.number().int().min(0),
  /** Owner 2026-12-07: the profile-level uplift frozen at session start, in bps; absent is 0. */
  upliftBps: z.number().int().min(1).max(10_000).optional(),
  signature: z.string().regex(/^[0-9a-f]{64}$/),
});
export type RewardAttestation = z.infer<typeof rewardAttestationSchema>;

export const grantRewardRequestSchema = z.object({
  campaignId: z.uuid(),
  userId: z.uuid(),
  region: regionSchema,
  points: pointsSchema,
  trustTier: trustTierSchema,
  idempotencyKey: z.string().min(1),
  /** The reward session's hold (`hold` at session start), which this grant consumes (4.4.e). */
  holdId: z.string().min(1).optional(),
  attestation: rewardAttestationSchema,
  ageBand: ageBandSchema.optional(),
  /**
   * 11.5.i (requested by A for 10.4.a): the real per-question timing signal
   * (`question-response-signals`), computed by `watch.controller.ts` over
   * this session's answers. Forwarded verbatim to the RiskGate
   * (`services/ledger/internal/risk`), which reads `false` when absent —
   * unchanged behaviour for any caller that does not yet compute it.
   */
  timingSuspicious: z.boolean().optional(),
  /**
   * docs/16 AA7: the ad's billed format, recorded on the ledger grant so a
   * business is billed per format. Optional: absent from older callers.
   */
  adFormat: z.enum(["video", "short", "image", "audio"]).optional(),
});
export type GrantRewardRequest = z.infer<typeof grantRewardRequestSchema>;

/**
 * apps/api's signed attestation of one scored retry (owner decision
 * 2026-12-04). Signed with the same key as a completion but a different
 * canonical prefix (`v2-topup`), so neither can stand in for the other.
 */
export const topUpAttestationSchema = z.object({
  attemptId: z.uuid(),
  sessionId: z.string().min(1),
  termsVersion: z.number().int().min(1),
  /** RFC3339 in whole seconds, UTC. */
  submittedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
  asked: z.number().int().min(1),
  correct: z.number().int().min(0),
  signature: z.string().regex(/^[0-9a-f]{64}$/),
});
export type TopUpAttestation = z.infer<typeof topUpAttestationSchema>;

/**
 * A retry that beat the viewer's best score. The ledger, not the caller,
 * works out the points: the share of the new score minus what its per-viewer
 * running total (`ledger.campaign_earning`) already paid, under a row lock,
 * so concurrent or repeated retries can never pay the same points twice.
 */
export const grantTopUpRequestSchema = z.object({
  campaignId: z.uuid(),
  userId: z.uuid(),
  region: regionSchema,
  trustTier: trustTierSchema,
  /** `watch-topup:{attemptId}`: a replay answers the first result. */
  idempotencyKey: z.string().min(1),
  /** The retry reserve hold placed after the first grant, when one is live. */
  holdId: z.string().min(1).optional(),
  attestation: topUpAttestationSchema,
  ageBand: ageBandSchema.optional(),
});
export type GrantTopUpRequest = z.infer<typeof grantTopUpRequestSchema>;

export const topUpSchema = z.object({
  /** null when the score did not beat the best already paid: nothing was granted. */
  grantId: z.string().min(1).nullable(),
  userId: z.uuid(),
  region: regionSchema,
  /** Added by this retry; 0 with no grant. */
  points: pointsSchema,
  /** The running total after this retry. */
  bestCorrect: z.number().int().min(0),
  paidPoints: pointsSchema,
  maxPoints: pointsSchema,
  unlockAt: z.iso.datetime().nullable(),
});
export type TopUp = z.infer<typeof topUpSchema>;

/**
 * `streak` and `goodwill` grants are marketing-funded. From F127 (docs/27) a
 * `receipt` grant is paid from the partner's receipt package, so it names the
 * partner: `partnerId` is optional on the type (the other kinds send none) but
 * required for `kind: "receipt"`, and the ledger refuses a receipt without it.
 */
export const grantActionRequestSchema = z.object({
  kind: z.enum(["streak", "receipt", "goodwill"]),
  userId: z.uuid(),
  region: regionSchema,
  points: pointsSchema,
  trustTier: trustTierSchema,
  idempotencyKey: z.string().min(1),
  ageBand: ageBandSchema.optional(),
  /** The partner whose receipt package pays the grant. Required for `kind: "receipt"` (F127). */
  partnerId: z.string().min(1).optional(),
});
export type GrantActionRequest = z.infer<typeof grantActionRequestSchema>;

export const grantSchema = z.object({
  grantId: z.string().min(1),
  kind: grantKindSchema,
  userId: z.uuid(),
  region: regionSchema,
  points: pointsSchema,
  /** Available immediately for tier 3, otherwise now + the tier's holdback. */
  unlockAt: z.iso.datetime(),
  grantedAt: z.iso.datetime(),
});
export type Grant = z.infer<typeof grantSchema>;

export const burnForVoucherRequestSchema = z.object({
  userId: z.uuid(),
  listingId: z.uuid(),
  /** Must be the held price: the locked quote's, or else the listing's own (4.7). */
  points: pointsSchema,
  sagaId: z.string().min(1),
  /** The checkout's locked quote. */
  quoteId: z.uuid().optional(),
});
export type BurnForVoucherRequest = z.infer<typeof burnForVoucherRequestSchema>;

export const burnSchema = z.object({
  sagaId: z.string().min(1),
  userId: z.uuid(),
  listingId: z.uuid(),
  points: pointsSchema,
  state: z.enum(["burned", "reinstated"]),
  burnedAt: z.iso.datetime(),
});
export type Burn = z.infer<typeof burnSchema>;
