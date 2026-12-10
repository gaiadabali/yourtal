import {
  createStudioOutletSchema,
  studioOutletListSchema,
  studioOutletSchema,
  updateStudioOutletSchema,
} from "../reward/studio-outlet";
import type { ContractComponent } from "./schema-registry";

/** WP2-T2: a business's partner outlets in Studio. */
export const STUDIO_OUTLET_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "StudioOutlet",
    schema: studioOutletSchema,
    description:
      "One of the business's partner outlets: name, district (a postcode), uplift in basis points (10 000 doubles the cash spent) and whether it is active.",
    crossFieldRules: [],
  },
  {
    id: "StudioOutletList",
    schema: studioOutletListSchema,
    description:
      "The business's outlets. `available` is false, and the list empty, while partner outlets are switched off.",
    crossFieldRules: [],
  },
  {
    id: "CreateStudioOutlet",
    schema: createStudioOutletSchema,
    description:
      "A new outlet. The business is the route's tenant and the region comes from it; neither is in the body.",
    crossFieldRules: [],
  },
  {
    id: "UpdateStudioOutlet",
    schema: updateStudioOutletSchema,
    description: "Any of the outlet's fields; a body with none changes nothing.",
    crossFieldRules: [],
  },
];
