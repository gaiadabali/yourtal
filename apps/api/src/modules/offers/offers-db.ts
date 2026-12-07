import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import type { Pool } from "pg";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { createPool } from "../../shared/persistence/create-pool";

/** The offers' own small pool (competitions, tender, library): short statements and transactions. */
@Injectable()
export class OffersDb implements OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = createPool(config.databaseUrl, { max: 4 });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
