import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationShutdown, Provider } from "@nestjs/common";
import type { Pool } from "pg";
import { APP_CONFIG } from "../../../config/app-config.module";
import type { AppConfig } from "../../../config/app-config";
import { createPool } from "../../../shared/persistence/create-pool";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { AvatarService } from "../../avatar/avatar.service";
import { AvatarInboxService } from "../../avatar/inbox/avatar-inbox.service";
import { AVATAR_INBOX_ENABLED } from "../../avatar/inbox/avatar-inbox.tokens";
import { AvatarMailer } from "../../avatar/mail/avatar-mailer";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { ClaimSentNotices } from "./claim-sent-notices";
import { HoldingClaims } from "./holding-claims";
import { HoldingPickups } from "./holding-pickups";
import { StudioHandovers } from "./studio-handovers";

export const HOLDING_PICKUPS = Symbol("HOLDING_PICKUPS");
export const HOLDING_CLAIMS = Symbol("HOLDING_CLAIMS");
export const STUDIO_HANDOVERS = Symbol("STUDIO_HANDOVERS");
export const CLAIM_SENT_NOTICES = Symbol("CLAIM_SENT_NOTICES");

/** The notices' own small pool: `notifyMember` takes a `pg` pool, not the Drizzle handle. */
@Injectable()
export class HandoverNoticeDb implements OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = createPool(config.databaseUrl, { max: 2 });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/** WP3-T4/T5: the three plain classes behind the handover routes, on the reward module's pool. */
export const handoverProviders: readonly Provider[] = [
  HandoverNoticeDb,
  {
    provide: CLAIM_SENT_NOTICES,
    useFactory: (
      db: HandoverNoticeDb,
      avatars: AvatarService,
      inbox: AvatarInboxService,
      mailer: AvatarMailer,
      inboxEnabled: boolean,
    ) => new ClaimSentNotices({ pool: db.pool, avatars, inbox, mailer, inboxEnabled }),
    inject: [
      HandoverNoticeDb,
      AvatarService,
      AvatarInboxService,
      AvatarMailer,
      AVATAR_INBOX_ENABLED,
    ],
  },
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
    useFactory: (db: AppDb, notices: ClaimSentNotices) => new StudioHandovers(db, notices),
    inject: [CAMPAIGN_DB, CLAIM_SENT_NOTICES],
  },
];
