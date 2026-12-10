import { cashPoolLedgerSchema, payDepositSchema } from "../reward/cash-pool";
import {
  counterOutletSpendResultSchema,
  counterOutletSpendSchema,
  createOutletSpendSchema,
  outletSpendViewSchema,
  partnerOutletListSchema,
  partnerOutletSchema,
} from "../reward/partner-outlet";
import { prizeClaimActionSchema, prizeVaultSchema, vaultPrizeSchema } from "../reward/prize-vault";
import {
  counterTradeOfferSchema,
  createTradeOfferSchema,
  tradeOfferListSchema,
  tradeOfferViewSchema,
} from "../reward/trade";
import { walletActivitySchema } from "../reward/wallet-activity";
import {
  cashRequestViewSchema,
  createCashRequestSchema,
  walletCashDetailSchema,
} from "../reward/wallet-cash";
import { rewardInstrumentSchema } from "../reward/reward-instrument";
import {
  basketCashInputSchema,
  basketLineInputSchema,
  rewardBasketSchema,
  setRewardBasketSchema,
} from "../reward/reward-basket";
import {
  walletCashSchema,
  walletHoldingSchema,
  walletHoldingsSchema,
} from "../reward/wallet-holdings";
import type { ContractComponent } from "./schema-registry";

/** The reward basket and the all-holdings wallet (docs/16 X, 2026-12-05). */
export const REWARD_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "RewardInstrument",
    schema: rewardInstrumentSchema,
    description:
      "One kind of reward: its unit, who funds it, when it lapses, how a member uses it and where its balance lives.",
    crossFieldRules: [],
  },
  {
    id: "BasketLineInput",
    schema: basketLineInputSchema,
    description:
      "One non-cash line of a campaign's basket. A null threshold means any completed view earns it; a null cap runs until the campaign ends.",
    crossFieldRules: [
      "A voucher line names a listing (listingId), and only a voucher line does.",
      "A competition-entry line names an open competition of the same business and region (competitionId), and only a competition-entry line does.",
      "A competition-entry line gives one entry per member (unitsPerViewer is 1).",
      'Only a freebie, instant-gift or prize line may list a handover method other than counter; every other kind is exactly ["counter"].',
      "Only a business_points line has a pointsLabel (1 to 24 characters); every other kind has null.",
    ],
  },
  {
    id: "BasketCashInput",
    schema: basketCashInputSchema,
    description:
      "The simulated cash pool: a deposit paid out first come, first served. The currency must be the campaign region's own.",
    crossFieldRules: ["perViewerMinor is above zero and no more than depositMinor."],
  },
  {
    id: "SetRewardBasket",
    schema: setRewardBasketSchema,
    description: "A full replacement of a draft campaign's cash pool and non-cash lines.",
    crossFieldRules: ["Each lineNo is used once."],
  },
  {
    id: "RewardBasket",
    schema: rewardBasketSchema,
    description:
      "A campaign's basket: the cash pool with what it has paid and what would be refunded, and every non-cash line with what it has issued.",
    crossFieldRules: [],
  },
  {
    id: "WalletHolding",
    schema: walletHoldingSchema,
    description:
      "One non-cash, non-voucher reward a member holds: a freebie, prize, entry, gift or loyalty points.",
    crossFieldRules: [],
  },
  {
    id: "WalletCash",
    schema: walletCashSchema,
    description:
      "Simulated cash in the wallet. No payout exists; the response leaves it out when the simulation is off.",
    crossFieldRules: [],
  },
  {
    id: "WalletHoldings",
    schema: walletHoldingsSchema,
    description:
      "Everything a member holds, grouped by kind: points, simulated cash (or null), vouchers, business loyalty points, freebies, prizes, entries and gifts.",
    crossFieldRules: [],
  },
  {
    id: "CashPoolLedger",
    schema: cashPoolLedgerSchema,
    description:
      "A campaign's cash pool over its life (docs/16 AA2): deposit state, payouts, refund, what is still held, and one reconciliation row per movement. Simulated: no payment moves.",
    crossFieldRules: [],
  },
  {
    id: "PayDeposit",
    schema: payDepositSchema,
    description:
      "The optional body of the cash pool's deposit: an uplift amount to set aside for partner outlets (docs/16 AA4).",
    crossFieldRules: [],
  },
  {
    id: "CreateCashRequest",
    schema: createCashRequestSchema,
    description:
      "A cash top-up or cash-out request (docs/16 AA3), through the simulated rail only.",
    crossFieldRules: [],
  },
  {
    id: "CashRequestView",
    schema: cashRequestViewSchema,
    description:
      "One top-up or cash-out request: pending until the simulated rail settles it, then paid.",
    crossFieldRules: [],
  },
  {
    id: "WalletCashDetail",
    schema: walletCashDetailSchema,
    description:
      "The member's cash: balance, limits, requests and the signed history of every cash movement.",
    crossFieldRules: [],
  },
  {
    id: "PartnerOutlet",
    schema: partnerOutletSchema,
    description:
      "A partner outlet where cash is worth up to double (docs/16 AA4); the uplift is funded by the outlet's business from its own budget.",
    crossFieldRules: [],
  },
  {
    id: "PartnerOutletList",
    schema: partnerOutletListSchema,
    description: "The partner outlets in the member's region.",
    crossFieldRules: [],
  },
  {
    id: "CreateOutletSpend",
    schema: createOutletSpendSchema,
    description: "Cash to spend at a partner outlet's counter.",
    crossFieldRules: [],
  },
  {
    id: "OutletSpendView",
    schema: outletSpendViewSchema,
    description:
      "A spend at a partner outlet, with the member's cash and the business's uplift as separate funding lines. The code is shown once, at creation.",
    crossFieldRules: [],
  },
  {
    id: "CounterOutletSpend",
    schema: counterOutletSpendSchema,
    description: "The one-time code a member shows at the partner outlet's counter.",
    crossFieldRules: [],
  },
  {
    id: "CounterOutletSpendResult",
    schema: counterOutletSpendResultSchema,
    description:
      "What the counter sees for a spend code: the outlet, its state and the funding lines.",
    crossFieldRules: [],
  },
  {
    id: "CreateTradeOffer",
    schema: createTradeOfferSchema,
    description:
      "Offer a voucher, prize, instant gift or freebie to another member by avatar name, as a transfer or for a cash price (docs/16 AA5).",
    crossFieldRules: [],
  },
  {
    id: "CounterTradeOffer",
    schema: counterTradeOfferSchema,
    description:
      "The recipient's answer to a swap: one of their own prizes, instant gifts or freebies.",
    crossFieldRules: [],
  },
  {
    id: "TradeOfferView",
    schema: tradeOfferViewSchema,
    description: "One trade offer, naming the other member by avatar only.",
    crossFieldRules: [],
  },
  {
    id: "TradeOfferList",
    schema: tradeOfferListSchema,
    description: "The member's sent and received trade offers, each with its audit trail.",
    crossFieldRules: [],
  },
  {
    id: "PrizeClaimAction",
    schema: prizeClaimActionSchema,
    description:
      "A member's step in claiming a prize: confirm the avatar details, or mark it received.",
    crossFieldRules: [],
  },
  {
    id: "VaultPrize",
    schema: vaultPrizeSchema,
    description:
      "One prize in the vault, with its claim step, claim-by date and days left (docs/16 AA6).",
    crossFieldRules: [],
  },
  {
    id: "PrizeVault",
    schema: prizeVaultSchema,
    description: "Every prize the member holds.",
    crossFieldRules: [],
  },
  {
    id: "WalletActivity",
    schema: walletActivitySchema,
    description:
      "The history behind every holding, newest first: signed cash lines and item events (earned, sent, received, claimed, used, lapsed).",
    crossFieldRules: [],
  },
];
