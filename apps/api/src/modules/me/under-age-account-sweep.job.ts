import { Inject, Injectable, Logger } from "@nestjs/common";
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type pg from "pg";
import { executeDeletion } from "@yourtal/consent/dsar-orchestrator";
import { receiversFor } from "@yourtal/contracts/oidc/event-receivers";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { deletionHandlers } from "../../shared/dsar/deletion-handlers";
import { PAYMENT_PROVIDERS } from "../../shared/drivers/payment-providers.module";
import type { RegionPaymentProviders } from "../../shared/drivers/payment-providers.module";
import { LEDGER_INTERNAL_CLIENT } from "../../shared/ledger-client/ledger-internal-client";
import type { LedgerInternalClient } from "../../shared/ledger-client/ledger-internal-client";
import { AVATAR_CONTACT_PROVIDER } from "../avatar/contacts/avatar-contact-provider";
import type { AvatarContactProvider } from "../avatar/contacts/avatar-contact-provider";
import { releaserFor } from "../avatar/contacts/simulated-avatar-contacts";
import { ME_PG_POOL } from "./me.tokens";

const SWEEP_MS = 6 * 60 * 60 * 1000;
const FIRST_SWEEP_DELAY_MS = 20_000;

export interface UnderAgeSweepResult {
  readonly found: number;
  readonly erased: number;
  /** False when `UNDER_AGE_SWEEP` is off: nothing was looked for or erased. */
  readonly enabled: boolean;
}

/**
 * Accounts exist only for adults. Any profile whose date of birth says under
 * 18 (a legacy account) is erased with the same deletion `DELETE /api/me`
 * runs. The age rule is `ageYearsFrom`'s: whole years on the UTC calendar, so
 * under 18 means born after today minus 18 years.
 *
 * Erasing is behind `UNDER_AGE_SWEEP=on` (owner, 2026-12-08); off, the default, it does
 * nothing, and those accounts stay suspended and unable to sign in (the principal fails closed).
 */
@Injectable()
export class UnderAgeAccountSweepJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UnderAgeAccountSweepJob.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    @Inject(ME_PG_POOL) private readonly pool: pg.Pool,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
    @Inject(PAYMENT_PROVIDERS) private readonly payments: RegionPaymentProviders,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AVATAR_CONTACT_PROVIDER) private readonly avatarContacts: AvatarContactProvider,
  ) {}

  private get enabled(): boolean {
    return this.config.underAgeSweep?.enabled === true;
  }

  onModuleInit(): void {
    if (process.env["NODE_ENV"] === "test") return;
    if (!this.enabled) {
      this.logger.log("under-age sweep is off (UNDER_AGE_SWEEP); nothing will be erased");
      return;
    }
    const run = (): void => {
      this.sweep().catch((error: unknown) => {
        this.logger.warn(`under-age sweep failed, will retry: ${String(error)}`);
      });
    };
    const first = setTimeout(run, FIRST_SWEEP_DELAY_MS);
    const every = setInterval(run, SWEEP_MS);
    first.unref();
    every.unref();
    this.timers = [first, every];
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
  }

  /** Erases every under-18 account found now. A run already in progress makes this one a no-op. */
  async sweep(now: Date = new Date()): Promise<UnderAgeSweepResult> {
    if (!this.enabled) return { found: 0, erased: 0, enabled: false };
    if (this.running) return { found: 0, erased: 0, enabled: true };
    this.running = true;
    try {
      const userIds = await underAgeUserIds(this.pool, now);
      if (userIds.length === 0) return { found: 0, erased: 0, enabled: true };

      const handlers = deletionHandlers(
        this.pool,
        this.ledger,
        this.payments,
        receiversFor(this.config.appEnv),
        releaserFor(this.avatarContacts),
      );
      let erased = 0;
      for (const userId of userIds) {
        try {
          const report = await executeDeletion(userId, handlers);
          if (report.complete) {
            erased += 1;
            continue;
          }
          const open = report.results
            .filter(({ outcome }) => outcome.status === "failed" || outcome.status === "unhandled")
            .map(({ domain }) => domain);
          this.logger.error(`complete: false for ${userId}; open domains: ${open.join(", ")}`);
        } catch (error) {
          this.logger.error(`erasure threw for ${userId}: ${String(error)}`);
        }
      }
      this.logger.log(`under-age sweep: found=${String(userIds.length)} erased=${String(erased)}`);
      return { found: userIds.length, erased, enabled: true };
    } finally {
      this.running = false;
    }
  }
}

/** Profiles under 18 at `now`, computed in SQL from the UTC calendar date (see `ageYearsFrom`). */
export async function underAgeUserIds(pool: pg.Pool, now: Date): Promise<string[]> {
  const today = now.toISOString().slice(0, 10);
  const { rows } = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM identity.user_profile
      WHERE date_of_birth > ($1::date - interval '18 years')::date
      ORDER BY user_id`,
    [today],
  );
  return rows.map((row) => row.user_id);
}
