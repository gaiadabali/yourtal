import { Module } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { AuthModule } from "../auth/auth.module";
import { SessionService } from "../auth/session/session.service";
import { OidcClientRateLimitGuard } from "./client-rate-limit.guard";
import { InteractionController } from "./interaction.controller";
import { InteractionService, SIGN_IN_SESSIONS } from "./interaction.service";
import { TransferClientGuard } from "./oidc-client.guard";
import { OIDC_RUNTIME, OidcRuntime, createOidcRuntime } from "./oidc-runtime";
import { TransfersController } from "./transfers.controller";

/**
 * Group 3.9 (docs/26): YourTal as an OpenID Connect provider. The provider
 * itself is mounted on the raw Fastify instance at `/oidc` (mount-oidc.ts),
 * outside Nest's guards; this module builds it and serves the interaction API
 * the `/connect/[uid]` screens call and the apps' transfers (docs/30). With
 * OIDC_ENABLED off, nothing is built and the interaction API answers 404.
 */
@Module({
  imports: [AuthModule],
  controllers: [InteractionController, TransfersController],
  providers: [
    {
      provide: OIDC_RUNTIME,
      useFactory: (config: AppConfig): OidcRuntime => createOidcRuntime(config),
      inject: [APP_CONFIG],
    },
    TransferClientGuard,
    OidcClientRateLimitGuard,
    { provide: SIGN_IN_SESSIONS, useExisting: SessionService },
    InteractionService,
  ],
  exports: [OIDC_RUNTIME],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class OidcModule {}
