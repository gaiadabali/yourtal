import { createHash, randomInt, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

/**
 * Crediting a business's own loyalty programme (docs/16 AA1). No partner API
 * exists yet. `RecordOnlyLoyaltyCredit` (the default) holds the points in the
 * member's wallet as a `business_points` holding and records a deterministic
 * reference, nothing leaves the platform. `SimulatedPartnerLedger` (WP3-T7,
 * `LOYALTY_PARTNER_DRIVER=simulated`) also keeps a demo balance per account in
 * `reward.*`. A real partner integration is a new driver behind this port, not
 * a schema change.
 */
export interface LoyaltyCreditRequest {
  readonly businessId: string;
  /** The scheme's name: the basket line's title. */
  readonly programme: string;
  /** Opaque to the partner: never a member's name, email or user id. */
  readonly memberRef: string;
  readonly points: number;
  readonly region: string;
  /** The scheme's own word for its points ("stamps"); absent means "points". */
  readonly pointsLabel?: string;
}

/**
 * Ours, never sent to a partner: which holding this credit is for, and whose avatar holds the
 * account. A demo ledger needs it to keep the account; a live driver must send the partner
 * `LoyaltyCreditRequest` only.
 */
export interface LoyaltyCreditHolder {
  readonly holdingId: string;
  readonly userId: string;
}

export type LoyaltyCreditOutcome =
  { readonly ok: true; readonly ref: string } | { readonly ok: false; readonly reason: string };

export interface LoyaltyPartnerCredit {
  credit(
    request: LoyaltyCreditRequest,
    holder?: LoyaltyCreditHolder,
  ): Promise<LoyaltyCreditOutcome>;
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

/** OD-8: `YT-` plus ten characters with nothing easy to misread (no I, O, 0 or 1). */
const MEMBER_REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MEMBER_REF_TRIES = 5;

export function newMemberRef(): string {
  const chars = Array.from(
    { length: 10 },
    () => MEMBER_REF_ALPHABET[randomInt(MEMBER_REF_ALPHABET.length)],
  );
  return `YT-${chars.join("")}`;
}

/**
 * The demo partner (WP3-T7): a ledger in `reward.*` standing in for a business's own loyalty
 * system. One programme per (business, scheme name), one account per (avatar, programme) under a
 * member number WE issue (OD-8: the member's real loyalty number is never asked for or stored),
 * one credit per holding. Everything runs in one transaction; `holding_id` is UNIQUE, so a retry,
 * or two racing calls, return the first call's reference and the points are added once.
 */
export class SimulatedPartnerLedger implements LoyaltyPartnerCredit {
  constructor(private readonly db: AppDb) {}

  async credit(
    request: LoyaltyCreditRequest,
    holder?: LoyaltyCreditHolder,
  ): Promise<LoyaltyCreditOutcome> {
    if (holder === undefined) return { ok: false, reason: "holder_required" };
    return this.db.transaction(async (tx) => {
      // The first line to name a scheme sets its label; later lines do not rename it.
      const programme = await tx.execute<{ id: string }>(sql`
        INSERT INTO reward.loyalty_programme (business_id, region, name, points_label)
        VALUES (${request.businessId}, ${request.region}, ${request.programme}, ${request.pointsLabel ?? "points"})
        ON CONFLICT (business_id, name) DO UPDATE SET name = reward.loyalty_programme.name
        RETURNING id`);
      const programmeId = programme.rows[0]?.id;
      if (programmeId === undefined) return { ok: false, reason: "programme_missing" } as const;

      const accountId = await this.accountFor(tx, request, holder.userId, programmeId);
      if (accountId === null) return { ok: false, reason: "account_missing" } as const;

      const creditId = randomUUID();
      const partnerRef = `sim-ledger:${creditId}`;
      const inserted = await tx.execute<{ id: string }>(sql`
        INSERT INTO reward.loyalty_credit (id, account_id, holding_id, region, points, state, partner_ref)
        VALUES (${creditId}, ${accountId}, ${holder.holdingId}, ${request.region}, ${request.points}, 'credited', ${partnerRef})
        ON CONFLICT (holding_id) DO NOTHING
        RETURNING id`);
      if (inserted.rows.length === 0) {
        // Already credited (a retry, or the other of two racing calls): same reference, no new points.
        const first = await tx.execute<{ partner_ref: string | null }>(sql`
          SELECT partner_ref FROM reward.loyalty_credit WHERE holding_id = ${holder.holdingId}`);
        const ref = first.rows[0]?.partner_ref;
        return ref === undefined || ref === null
          ? ({ ok: false, reason: "credit_missing" } as const)
          : ({ ok: true, ref } as const);
      }
      await tx.execute(sql`
        UPDATE reward.loyalty_account SET balance_points = balance_points + ${request.points}
         WHERE id = ${accountId}`);
      return { ok: true, ref: partnerRef } as const;
    });
  }

  /** The avatar's account in this scheme, made on first credit; its member number never changes. */
  private async accountFor(
    tx: Parameters<Parameters<AppDb["transaction"]>[0]>[0],
    request: LoyaltyCreditRequest,
    userId: string,
    programmeId: string,
  ): Promise<string | null> {
    for (let attempt = 0; attempt < MEMBER_REF_TRIES; attempt += 1) {
      // DO NOTHING (no target) covers both the (user, programme) pair and a member_ref clash.
      const made = await tx.execute<{ id: string }>(sql`
        INSERT INTO reward.loyalty_account (user_id, business_id, programme_id, region, member_ref)
        VALUES (${userId}, ${request.businessId}, ${programmeId}, ${request.region}, ${newMemberRef()})
        ON CONFLICT DO NOTHING
        RETURNING id`);
      if (made.rows[0] !== undefined) return made.rows[0].id;
      const existing = await tx.execute<{ id: string }>(sql`
        SELECT id FROM reward.loyalty_account WHERE user_id = ${userId} AND programme_id = ${programmeId}`);
      if (existing.rows[0] !== undefined) return existing.rows[0].id;
    }
    return null;
  }
}
