import { sql } from "drizzle-orm";
import type {
  CreateStudioOutlet,
  StudioOutlet,
  UpdateStudioOutlet,
} from "@yourtal/contracts/reward/studio-outlet";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

export type StudioOutletError = "region_not_supported" | "name_taken" | "outlet_not_found";

type Row = {
  id: string;
  name: string;
  district: string;
  uplift_bps: number;
  active: boolean;
  created_at: Date;
};

const COLUMNS = sql`id, name, district, uplift_bps, active, created_at`;

const toOutlet = (row: Row): StudioOutlet => ({
  outletId: row.id,
  name: row.name,
  district: row.district,
  upliftBps: row.uplift_bps,
  active: row.active,
  createdAt: new Date(row.created_at).toISOString(),
});

function pgErrorCode(error: unknown): string | undefined {
  for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
    const code = (candidate as { code?: unknown } | null)?.code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

/**
 * WP2-T2: a business's own partner outlets. Every statement is keyed on the business (the route's
 * tenant); the region and currency come from the business row, never from a caller. Australia only:
 * an Indonesian business is refused. `uplift_budget_minor` is not read or written here (the campaign
 * budget funds the uplift now).
 */
export class StudioOutlets {
  constructor(private readonly db: AppDb) {}

  /** Null when the tenant is not an Australian business. */
  private async isAustralian(businessId: string): Promise<boolean> {
    const found = await this.db.execute<{ region: string }>(
      sql`SELECT region FROM business.business_accounts WHERE id = ${businessId}`,
    );
    return found.rows[0]?.region === "AU";
  }

  async list(businessId: string): Promise<StudioOutlet[] | StudioOutletError> {
    if (!(await this.isAustralian(businessId))) return "region_not_supported";
    const found = await this.db.execute<Row>(sql`
      SELECT ${COLUMNS} FROM reward.partner_outlet
       WHERE business_id = ${businessId} ORDER BY lower(name), id`);
    return found.rows.map(toOutlet);
  }

  async create(
    businessId: string,
    input: CreateStudioOutlet,
  ): Promise<StudioOutlet | StudioOutletError> {
    if (!(await this.isAustralian(businessId))) return "region_not_supported";
    try {
      const inserted = await this.db.execute<Row>(sql`
        INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency, active)
        VALUES ('AU', ${businessId}, ${input.name}, ${input.district}, ${input.upliftBps}, 'AUD', ${input.active})
        ON CONFLICT (business_id, name) DO NOTHING
        RETURNING ${COLUMNS}`);
      const row = inserted.rows[0];
      return row === undefined ? "name_taken" : toOutlet(row);
    } catch (error) {
      if (pgErrorCode(error) === "23505") return "name_taken";
      throw error;
    }
  }

  async update(
    businessId: string,
    outletId: string,
    patch: UpdateStudioOutlet,
  ): Promise<StudioOutlet | StudioOutletError> {
    if (!(await this.isAustralian(businessId))) return "region_not_supported";
    try {
      const updated = await this.db.execute<Row>(sql`
        UPDATE reward.partner_outlet SET
          name = COALESCE(${patch.name ?? null}::text, name),
          district = COALESCE(${patch.district ?? null}::text, district),
          uplift_bps = COALESCE(${patch.upliftBps ?? null}::integer, uplift_bps),
          active = COALESCE(${patch.active ?? null}::boolean, active)
         WHERE id = ${outletId} AND business_id = ${businessId}
        RETURNING ${COLUMNS}`);
      const row = updated.rows[0];
      return row === undefined ? "outlet_not_found" : toOutlet(row);
    } catch (error) {
      if (pgErrorCode(error) === "23505") return "name_taken";
      throw error;
    }
  }
}
