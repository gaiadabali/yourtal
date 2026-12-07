import { Module } from "@nestjs/common";
import { describeProblem, resolveDriverMode } from "@yourtal/drivers/driver-mode";
import { createSpambankDriver } from "@yourtal/drivers/spambank";
import type { SpambankDriver } from "@yourtal/drivers/spambank";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import type { SpambankConfig } from "../../config/spambank-config";
import { OidcClientRateLimitGuard } from "../oidc/client-rate-limit.guard";
import { OidcModule } from "../oidc/oidc.module";
import { PgBossSpambankJobQueue, SPAMBANK_JOB_QUEUE } from "./hooks/job-queue";
import { StalwartWebhookController } from "./hooks/stalwart-webhook.controller";
import { StalwartWebhookService } from "./hooks/stalwart-webhook.service";
import {
  SpambankIngestClientGuard,
  SpambankIngestMachineController,
} from "./ingest/ingest-machine.controller";
import { SpambankMachineService } from "./ingest/machine.service";
import { SpambankDb } from "./spambank-db";
import { SpambankReachService } from "./reach/reach.service";
import type { OptoutContext } from "./autoreply/mount-optout";
import type { ReachContext } from "./reach/mount-reach";
import { SimulatedReachPaymentProvider } from "./reach/simulated-payments";
import {
  SPAMBANK_CONFIG,
  SPAMBANK_DRIVER,
  SPAMBANK_OPTOUT_CONTEXT,
  SPAMBANK_REACH_CONTEXT,
} from "./spambank.tokens";

export { SPAMBANK_CONFIG, SPAMBANK_DRIVER, SPAMBANK_OPTOUT_CONTEXT, SPAMBANK_REACH_CONTEXT };

/**
 * Spambank (spambank/BUILD.md B1): the mail service inside the YourTal API. This is the skeleton the
 * other tickets add to: the driver and the settings every part reads, with no routes yet.
 *
 * Building the driver makes no request to Stalwart, so a mail server that is down never fails the
 * boot, the deploy's boot check or `/api/health`. `SPAMBANK_DRIVER` unset is the simulator.
 */
function buildDriver(): SpambankDriver {
  const mode = resolveDriverMode("spambank", process.env);
  if (mode.isErr()) throw new Error(describeProblem(mode.error));
  return createSpambankDriver(mode.value, process.env);
}

function spambankConfig(config: AppConfig): SpambankConfig {
  if (config.spambank === undefined) {
    throw new Error("AppConfig.spambank is missing: loadAppConfig always sets it.");
  }
  return config.spambank;
}

@Module({
  imports: [OidcModule],
  controllers: [StalwartWebhookController, SpambankIngestMachineController],
  providers: [
    { provide: SPAMBANK_DRIVER, useFactory: buildDriver },
    { provide: SPAMBANK_CONFIG, useFactory: spambankConfig, inject: [APP_CONFIG] },
    SpambankDb,
    {
      provide: SPAMBANK_OPTOUT_CONTEXT,
      useFactory: (db: SpambankDb, config: SpambankConfig): OptoutContext => ({
        pool: db.pool,
        optoutKey: config.optoutKey,
      }),
      inject: [SpambankDb, SPAMBANK_CONFIG],
    },
    {
      provide: SPAMBANK_REACH_CONTEXT,
      useFactory: (db: SpambankDb, config: SpambankConfig, app: AppConfig): ReachContext => ({
        pool: db.pool,
        optoutKey: config.optoutKey,
        // The only provider there is, and it refuses production itself (as does the config).
        provider:
          config.payToReach === "simulated" ? new SimulatedReachPaymentProvider(app.appEnv) : null,
      }),
      inject: [SpambankDb, SPAMBANK_CONFIG, APP_CONFIG],
    },
    {
      provide: SPAMBANK_JOB_QUEUE,
      useFactory: (config: AppConfig) => new PgBossSpambankJobQueue(config.databaseUrl),
      inject: [APP_CONFIG],
    },
    StalwartWebhookService,
    SpambankMachineService,
    SpambankIngestClientGuard,
    OidcClientRateLimitGuard,
    SpambankReachService,
  ],
  exports: [
    SPAMBANK_DRIVER,
    SPAMBANK_CONFIG,
    SpambankDb,
    SPAMBANK_OPTOUT_CONTEXT,
    SPAMBANK_REACH_CONTEXT,
    SpambankReachService,
  ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata
export class SpambankModule {}
