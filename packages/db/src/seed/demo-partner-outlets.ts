import type pg from "pg";

/**
 * Three demo partner outlets (docs/16 AA4) on staging and in dev, so the
 * "$1 is worth up to $2" spend can be tried end to end. Each belongs to an
 * existing demo business, which funds the uplift from its own budget. Names
 * are the business's own display name plus a branch, never a real partner.
 * Idempotent: (business, name) is unique. Production gets none.
 */
const DEMO_OUTLETS = [
  {
    region: "AU",
    branch: "Partner counter",
    district: "Fremantle",
    upliftBps: 10_000,
    budget: 50_000,
  },
  {
    region: "AU",
    branch: "Partner kiosk",
    district: "Perth CBD",
    upliftBps: 5_000,
    budget: 20_000,
  },
  {
    region: "ID",
    branch: "Gerai mitra",
    district: "Denpasar",
    upliftBps: 10_000,
    budget: 5_000_000,
  },
] as const;

export async function ensureDemoPartnerOutlets(
  pool: pg.Pool,
  log: (message: string) => void,
): Promise<number> {
  let seeded = 0;
  const used = new Set<string>();
  for (const outlet of DEMO_OUTLETS) {
    const { rows } = await pool.query<{ id: string; display_name: string; currency: string }>(
      `SELECT id, display_name, currency FROM business.business_accounts
        WHERE region = $1 AND NOT (id::text = ANY($2::text[]))
        ORDER BY display_name LIMIT 1`,
      [outlet.region, [...used]],
    );
    const business = rows[0];
    if (business === undefined) continue;
    used.add(business.id);
    const name = `${business.display_name} ${outlet.branch}`.slice(0, 80);
    const { rowCount } = await pool.query(
      `INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency, uplift_budget_minor)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (business_id, name) DO NOTHING`,
      [
        outlet.region,
        business.id,
        name,
        outlet.district,
        outlet.upliftBps,
        business.currency,
        outlet.budget,
      ],
    );
    seeded += rowCount ?? 0;
  }
  log(`[seed] demo partner outlets: ${String(seeded)} new`);
  return seeded;
}
