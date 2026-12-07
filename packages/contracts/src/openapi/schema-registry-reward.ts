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
    crossFieldRules: ["A voucher line names a listing (listingId), and only a voucher line does."],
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
];
