import {
  claimHoldingSchema,
  counterPickupResultSchema,
  counterPickupSchema,
  holdingClaimViewSchema,
  holdingPickupCodeSchema,
  studioHandoverListSchema,
  studioHandoverSchema,
} from "../reward/holding-handover";
import type { ContractComponent } from "./schema-registry";

/** WP3-T4 to T6: counter pickup codes, post and email claims, Studio's handover queue. */
export const HANDOVER_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "HoldingPickupCode",
    schema: holdingPickupCodeSchema,
    description:
      "A one-time, 15-minute code for using a freebie, gift or prize at the counter. Shown once; only its hash is stored.",
    crossFieldRules: [],
  },
  {
    id: "CounterPickup",
    schema: counterPickupSchema,
    description: "The pickup code a member shows at the counter.",
    crossFieldRules: [],
  },
  {
    id: "CounterPickupResult",
    schema: counterPickupResultSchema,
    description:
      "What the counter sees for a pickup code: the item and the avatar's name. Nothing else about the member.",
    crossFieldRules: [],
  },
  {
    id: "ClaimHolding",
    schema: claimHoldingSchema,
    description: "How the member wants the business to send an item: `post` or `email`.",
    crossFieldRules: [],
  },
  {
    id: "HoldingClaimView",
    schema: holdingClaimViewSchema,
    description:
      "The member's view of a post or email claim; `demoAddress` is true when the avatar's P.O. Box is a demo one and nothing can be posted.",
    crossFieldRules: [],
  },
  {
    id: "StudioHandover",
    schema: studioHandoverSchema,
    description:
      "One claim in the business's queue. The member is the avatar only; a demo P.O. Box (or phone) is null and `addressIsDemo` says so.",
    crossFieldRules: [],
  },
  {
    id: "StudioHandoverList",
    schema: studioHandoverListSchema,
    description:
      "The business's handover queue for one tab. `available` is false while handovers are switched off.",
    crossFieldRules: [],
  },
];
