import { staffCashOutRowSchema } from "../staff/cash-outs";
import { staffSimulationsSchema } from "../staff/simulations";
import type { ContractComponent } from "./schema-registry";

/** WP1 (plan 2026-12-09): demo money labels, the simulations register, cash-out and wallet terms. */
export const DEMO_MONEY_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "StaffSimulations",
    schema: staffSimulationsSchema,
    description:
      "Every simulated money or vendor leg: its switch by name, its mode as a fixed word, and what going real needs.",
    crossFieldRules: [],
  },
  {
    id: "StaffCashOutRow",
    schema: staffCashOutRowSchema,
    description:
      "One cash-out request in the staff queue: request state, payout status (null on the book rail) and the payout account's last four digits.",
    crossFieldRules: [],
  },
];
