import type { Pool } from "pg";
import {
  STAFF_CASH_OUT_LIMIT,
  type CashPayoutStatus,
  type StaffCashOutRow,
} from "@yourtal/contracts/staff/cash-outs";
import type { CashRequestState } from "@yourtal/contracts/reward/wallet-cash";
import { toMinorUnits } from "@yourtal/contracts/money";
import type { Currency } from "@yourtal/contracts/money/currency";

export const STAFF_CASH_OUT_QUEUE = Symbol("STAFF_CASH_OUT_QUEUE");

export interface StaffCashOutQueue {
  list(state?: CashRequestState): Promise<readonly StaffCashOutRow[]>;
}

/**
 * WP1-T8: `reward.cash_request` (cash-out only) with its payout row and the member's payout
 * account, newest first. Own narrow read, on the staff pool: that pool sets no `yourtal.region`,
 * so the `region_wall` policies pass and finance sees both regions, as the other staff queues do.
 * The book rail has no payout row, so its payout columns come back null.
 */
export class PostgresStaffCashOutQueue implements StaffCashOutQueue {
  constructor(private readonly pool: Pool) {}

  async list(state?: CashRequestState): Promise<readonly StaffCashOutRow[]> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      currency: Currency;
      amount_minor: string;
      state: CashRequestState;
      payout_status: CashPayoutStatus | null;
      failure_code: string | null;
      bank_last4: string | null;
    }>(
      `SELECT r.id, r.user_id, r.currency, r.amount_minor, r.state,
              p.status AS payout_status, p.failure_code, a.bank_last4
         FROM reward.cash_request r
         LEFT JOIN reward.cash_payout p ON p.request_id = r.id
         LEFT JOIN reward.member_payout_account a ON a.user_id = r.user_id
        WHERE r.direction = 'cash_out' AND ($1::text IS NULL OR r.state = $1)
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT ${String(STAFF_CASH_OUT_LIMIT)}`,
      [state ?? null],
    );
    return result.rows.map((row) => ({
      requestId: row.id,
      userId: row.user_id,
      currency: row.currency,
      amountMinor: toMinorUnits(Number(row.amount_minor)),
      state: row.state,
      payoutStatus: row.payout_status,
      failureCode: row.failure_code,
      accountLast4: row.bank_last4,
    }));
  }
}
