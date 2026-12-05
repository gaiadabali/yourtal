/**
 * Cash-out is NOT wired (docs/16 X5). Reward cash is a simulated ledger:
 * there is no payout rail, no identity check for withdrawal and no licence
 * (docs/24 AU-2: a wallet with withdrawal needs an AFSL; ID-1/ID-2: cash-out
 * voids the closed-loop position). This port exists so a later payout driver
 * has one place to plug in; until the owner approves that, every call
 * refuses. Nothing in the UI offers it.
 */
export interface CashPayoutPort {
  requestPayout(input: {
    readonly userId: string;
    readonly currency: string;
    readonly amountMinor: number;
  }): Promise<never>;
}

export class CashPayoutNotWiredError extends Error {
  constructor() {
    super("Cash-out is not wired: reward cash is simulated and no payout rail exists.");
    this.name = "CashPayoutNotWiredError";
  }
}

export class NotWiredCashPayout implements CashPayoutPort {
  requestPayout(): Promise<never> {
    return Promise.reject(new CashPayoutNotWiredError());
  }
}

export const CASH_PAYOUT = Symbol("CASH_PAYOUT");
