import type { Provider } from "@nestjs/common";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { AvatarService } from "../../avatar/avatar.service";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { HoldingClaims } from "./holding-claims";
import { HoldingPickups } from "./holding-pickups";
import { StudioHandovers } from "./studio-handovers";

export const HOLDING_PICKUPS = Symbol("HOLDING_PICKUPS");
export const HOLDING_CLAIMS = Symbol("HOLDING_CLAIMS");
export const STUDIO_HANDOVERS = Symbol("STUDIO_HANDOVERS");

/** WP3-T4/T5: the three plain classes behind the handover routes, on the reward module's pool. */
export const handoverProviders: readonly Provider[] = [
  {
    provide: HOLDING_PICKUPS,
    useFactory: (db: AppDb) => new HoldingPickups(db),
    inject: [CAMPAIGN_DB],
  },
  {
    provide: HOLDING_CLAIMS,
    useFactory: (db: AppDb, avatars: AvatarService) => new HoldingClaims(db, avatars),
    inject: [CAMPAIGN_DB, AvatarService],
  },
  {
    provide: STUDIO_HANDOVERS,
    useFactory: (db: AppDb) => new StudioHandovers(db),
    inject: [CAMPAIGN_DB],
  },
];
