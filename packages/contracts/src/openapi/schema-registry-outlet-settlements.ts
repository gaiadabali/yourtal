import {
  staffOutletSettlementListSchema,
  staffOutletSettlementSchema,
  studioOutletSettlementsSchema,
} from "../reward/outlet-settlement";
import type { ContractComponent } from "./schema-registry";

/** WP2-T5: outlet settlements in Studio and Staff. */
export const OUTLET_SETTLEMENT_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "StudioOutletSettlements",
    schema: studioOutletSettlementsSchema,
    description:
      "A business's outlet settlements: per outlet per week the members' cash, the uplift paid from campaign budgets and the total, with state; `accountNeeded` when one waits for payout details.",
    crossFieldRules: [],
  },
  {
    id: "StaffOutletSettlement",
    schema: staffOutletSettlementSchema,
    description:
      "One outlet settlement in the staff queue, with the business it is paid to. Demo money: never written to the ledger.",
    crossFieldRules: [],
  },
  {
    id: "StaffOutletSettlementList",
    schema: staffOutletSettlementListSchema,
    description: "The staff settlement queue; `available: false` while PARTNER_OUTLETS is off.",
    crossFieldRules: [],
  },
];
