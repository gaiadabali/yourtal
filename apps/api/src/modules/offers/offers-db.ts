import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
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

/** BEGIN, the work, COMMIT; ROLLBACK on any throw. */
export async function inTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** The one row a statement must return (an INSERT ... RETURNING, a lookup just written). */
export function firstRow<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`offers: expected a row from ${what}`);
  return row;
}
