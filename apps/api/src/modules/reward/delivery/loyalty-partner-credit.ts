import { createHash } from "node:crypto";

/**
 * Crediting a business's own loyalty programme (docs/16 AA1). No partner API
 * exists yet, so the only driver is `RecordOnlyLoyaltyCredit`: the points are
 * held in the member's wallet as a `business_points` holding and this
 * records a deterministic reference, nothing leaves the platform. A real
 * partner integration is a new driver behind this port, not a schema change.
 */
export interface LoyaltyCreditRequest {
  readonly businessId: string;
  readonly programme: string;
  /** Opaque to the partner: never a member's name, email or user id. */
  readonly memberRef: string;
  readonly points: number;
  readonly region: string;
}

export type LoyaltyCreditOutcome =
  { readonly ok: true; readonly ref: string } | { readonly ok: false; readonly reason: string };

export interface LoyaltyPartnerCredit {
  credit(request: LoyaltyCreditRequest): Promise<LoyaltyCreditOutcome>;
}

export const LOYALTY_PARTNER_CREDIT = Symbol("LOYALTY_PARTNER_CREDIT");

export class RecordOnlyLoyaltyCredit implements LoyaltyPartnerCredit {
  credit(request: LoyaltyCreditRequest): Promise<LoyaltyCreditOutcome> {
    const digest = createHash("sha256")
      .update(
        `${request.businessId}|${request.programme}|${request.memberRef}|${String(request.points)}`,
      )
      .digest("hex")
      .slice(0, 24);
    return Promise.resolve({ ok: true, ref: `record-only:${digest}` });
  }
}
