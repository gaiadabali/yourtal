import { Inject, Injectable, Module } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import type { Pool } from "pg";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { createPool } from "../../shared/persistence/create-pool";
import { AvatarController } from "./avatar.controller";
import { AvatarService } from "./avatar.service";
import { AVATAR_CONTACT_PROVIDER } from "./contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "./contacts/avatar-contact-provider";
import {
  createAvatarContactProvider,
  resolveAvatarContactsDriver,
} from "./contacts/simulated-avatar-contacts";
import { PgAvatarStore } from "./persistence/avatar.store";
import { AvatarInboxController } from "./inbox/avatar-inbox.controller";
import { AvatarInboxService } from "./inbox/avatar-inbox.service";
import { PgAvatarInboxStore } from "./inbox/avatar-inbox.store";
import { AVATAR_INBOX_ENABLED, avatarInboxEnabledProvider } from "./inbox/avatar-inbox.tokens";

/** The avatar's own small pool: a few single-statement reads and writes per request. */
@Injectable()
export class AvatarDb implements OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = createPool(config.databaseUrl, { max: 3 });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * The member's avatar: the name, email, phone and P.O. Box businesses deal with instead of them.
 * `AVATAR_CONTACTS_DRIVER` picks the contact provider (`simulated` by default outside production,
 * one phone and one P.O. Box per avatar; `off` leaves the slots empty; simulated is refused in
 * production). Exports the service so registration can make the
 * avatar, and the provider so an account deletion can release its contacts.
 * WP4: the avatar's inbox of texts and post (AVATAR_INBOX, off by default). It exports
 * `AvatarInboxService`, the one writer later tickets use, and the switch as a boolean.
 */
@Module({
  controllers: [AvatarController, AvatarInboxController],
  providers: [
    AvatarDb,
    {
      provide: AVATAR_CONTACT_PROVIDER,
      useFactory: (): AvatarContactProvider =>
        createAvatarContactProvider(resolveAvatarContactsDriver(process.env)),
    },
    {
      provide: AvatarService,
      useFactory: (db: AvatarDb, provider: AvatarContactProvider) =>
        new AvatarService({ store: new PgAvatarStore(db.pool), provider }),
      inject: [AvatarDb, AVATAR_CONTACT_PROVIDER],
    },
    {
      provide: AvatarInboxService,
      useFactory: (db: AvatarDb) => new AvatarInboxService(new PgAvatarInboxStore(db.pool)),
      inject: [AvatarDb],
    },
    avatarInboxEnabledProvider,
  ],
  exports: [AvatarService, AVATAR_CONTACT_PROVIDER, AvatarInboxService, AVATAR_INBOX_ENABLED],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata
export class AvatarModule {}
