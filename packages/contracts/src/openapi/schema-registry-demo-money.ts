import { staffCashOutRowSchema } from "../staff/cash-outs";
import {
  acceptWalletTermsSchema,
  publicWalletTermsSchema,
  walletTermsAcceptanceSchema,
} from "../reward/wallet-terms";
import { staffSimulationsSchema } from "../staff/simulations";
import { memberPayoutAccountViewSchema, payoutAccountLinkSchema } from "../reward/wallet-cash";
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
  {
    id: "PublicWalletTerms",
    schema: publicWalletTermsSchema,
    description:
      "Whether the wallet terms are published, and which version. Version is null while unpublished.",
    crossFieldRules: [],
  },
  {
    id: "WalletTermsAcceptance",
    schema: walletTermsAcceptanceSchema,
    description:
      "Per feature (cash_out, outlets, trading), whether the caller accepted the current version of the wallet terms.",
    crossFieldRules: [],
  },
  {
    id: "AcceptWalletTerms",
    schema: acceptWalletTermsSchema,
    description: "The version of the wallet terms the member read; it must be the current one.",
    crossFieldRules: [],
  },
  {
    id: "MemberPayoutAccountView",
    schema: memberPayoutAccountViewSchema,
    description:
      "The member's own payout account for cash-out (payout rail, AU): its state and the bank account's last four digits.",
    crossFieldRules: [],
  },
  {
    id: "PayoutAccountLink",
    schema: payoutAccountLinkSchema,
    description: "The processor's onboarding page for the member's payout account.",
    crossFieldRules: [],
  },
];
