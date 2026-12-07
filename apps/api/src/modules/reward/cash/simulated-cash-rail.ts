import { randomUUID } from "node:crypto";

/**
 * The only cash rail there is: SIMULATED (docs/16 X5, AA2, AA3). It moves no
 * money; it hands back a reference so every book entry names the "payment"
 * it stands for. It exists only while `REWARD_CASH_SIM_ENABLED` is on, which
 * production refuses at boot. A real payment or payout provider is a new
 * rail behind this port, after the owner approves the licensing (docs/24).
 */
export type CashRailOperation = "deposit" | "refund" | "top_up" | "cash_out";

export interface CashRail {
  readonly id: "cash-sim";
  /** Settles at once in the simulation; returns the rail's reference. */
  settle(operation: CashRailOperation, amountMinor: number, currency: string): Promise<string>;
}

export const CASH_RAIL = Symbol("CASH_RAIL");

/** How long a member's top-up or cash-out shows as pending before the rail settles it. */
export const SIMULATED_SETTLE_SECONDS = 5;

export class SimulatedCashRail implements CashRail {
  readonly id = "cash-sim" as const;

  settle(operation: CashRailOperation, amountMinor: number, currency: string): Promise<string> {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      return Promise.reject(new Error(`cash-sim: ${operation} needs a positive whole amount`));
    }
    return Promise.resolve(`cashsim_${operation}_${currency.toLowerCase()}_${randomUUID()}`);
  }
}
