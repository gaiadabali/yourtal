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
    if (outlet.region === "AU") await ensureDemoUpliftLine(pool, business.id, business.currency);
  }
  log(`[seed] demo partner outlets: ${String(seeded)} new`);
  return seeded;
}

/** The demo uplift line (WP2-T4, AA4): AUD $200 set aside on one of the business's live campaigns. */
const DEMO_UPLIFT_MINOR = 20_000;

/**
 * With PARTNER_OUTLETS on, a demo outlet's uplift is paid from its business's live campaign
 * budget, so each demo business gets one demo uplift line, on a basket that holds no cash of its
 * own. Seed only; skips a campaign that already has a basket, and a business with no live
 * campaign yet (the next seed run picks it up).
 */
async function ensureDemoUpliftLine(pool: pg.Pool, businessId: string, currency: string) {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT c.id FROM campaign.campaigns c
      WHERE c.business_id = $1 AND c.lifecycle_state = 'live' AND c.region = 'AU'
        AND (c.ends_at IS NULL OR c.ends_at > now())
        AND NOT EXISTS (SELECT 1 FROM reward.campaign_basket b WHERE b.campaign_id = c.id)
      ORDER BY c.ends_at DESC NULLS FIRST, c.id LIMIT 1`,
    [businessId],
  );
  const campaign = rows[0];
  if (campaign === undefined) return;
  const ref = `SIM-DEMO-UPLIFT-${campaign.id.slice(0, 8)}`;
  const inserted = await pool.query(
    `INSERT INTO reward.campaign_basket
       (campaign_id, region, cash_currency, deposit_paid_at, deposit_rail_ref, uplift_deposit_minor)
     VALUES ($1, 'AU', $2, now(), $3, $4)
     ON CONFLICT (campaign_id) DO NOTHING`,
    [campaign.id, currency, ref, DEMO_UPLIFT_MINOR],
  );
  if ((inserted.rowCount ?? 0) === 0) return;
  await pool.query(
    `INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, rail_ref, external_ref)
     VALUES ($1, 'AU', $2, 'uplift_deposit', $3, $4, $5) ON CONFLICT (external_ref) DO NOTHING`,
    [campaign.id, currency, DEMO_UPLIFT_MINOR, ref, `uplift-deposit:${campaign.id}`],
  );
}
