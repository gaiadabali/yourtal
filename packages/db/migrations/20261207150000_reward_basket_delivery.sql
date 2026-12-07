-- docs/16 AA1, AA2 (owner, 2026-12-07): the basket is delivered when a member
-- completes a campaign, and the cash pool has a deposit, payouts and an
-- end-of-campaign refund, each one reconciliation row. Add-only: new columns,
-- new tables, and two CHECKs on reward.cash_sim_entry dropped and re-added
-- wider (never edited in place). Cash stays a simulation (X5).

-- ---------------------------------------------------------------------------
-- 1. The simulated cash ledger learns the wallet's other movements (AA3-AA5)
-- ---------------------------------------------------------------------------
ALTER TABLE reward.cash_sim_entry DROP CONSTRAINT cash_sim_entry_kind_check;
ALTER TABLE reward.cash_sim_entry DROP CONSTRAINT cash_sim_entry_sign_matches_kind;
ALTER TABLE reward.cash_sim_entry ADD CONSTRAINT cash_sim_entry_kind_check CHECK (kind IN (
  'earn', 'reverse', 'top_up', 'cash_out', 'cash_out_return', 'outlet_spend', 'trade_in', 'trade_out'));
ALTER TABLE reward.cash_sim_entry ADD CONSTRAINT cash_sim_entry_sign_matches_kind CHECK (
  (kind IN ('earn', 'top_up', 'cash_out_return', 'trade_in')) = (amount_minor > 0));
-- What the history line names: the campaign (already there), an outlet, a trade.
ALTER TABLE reward.cash_sim_entry ADD COLUMN label text CHECK (label IS NULL OR length(label) <= 120);

-- ---------------------------------------------------------------------------
-- 2. The deposit, through the simulated payment rail, and the settlement
-- ---------------------------------------------------------------------------
ALTER TABLE reward.campaign_basket ADD COLUMN deposit_paid_at timestamptz;
ALTER TABLE reward.campaign_basket ADD COLUMN deposit_rail_ref text;
ALTER TABLE reward.campaign_basket ADD COLUMN settled_at timestamptz;
ALTER TABLE reward.campaign_basket ADD CONSTRAINT campaign_basket_deposit_paid_has_ref
  CHECK ((deposit_paid_at IS NULL) = (deposit_rail_ref IS NULL));
-- Nothing is paid from a deposit that never arrived.
ALTER TABLE reward.campaign_basket ADD CONSTRAINT campaign_basket_pays_only_when_funded
  CHECK (deposit_paid_at IS NOT NULL OR (cash_paid_minor = 0 AND cash_refunded_minor = 0));

-- One row per movement of a pool: deposit = payouts + refund + still held.
CREATE TABLE reward.cash_pool_event (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id   uuid        NOT NULL REFERENCES reward.campaign_basket (campaign_id) ON DELETE CASCADE,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency      text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  kind          text        NOT NULL CHECK (kind IN ('deposit', 'payout', 'refund')),
  amount_minor  bigint      NOT NULL CHECK (amount_minor > 0),
  rail_ref      text,
  external_ref  text        NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_pool_event_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT cash_pool_event_rail_ref CHECK ((kind = 'payout') = (rail_ref IS NULL))
);
CREATE INDEX cash_pool_event_campaign_idx ON reward.cash_pool_event (campaign_id, created_at);

-- ---------------------------------------------------------------------------
-- 3. Delivery bookkeeping: a voucher line's issue, partner credit, history
-- ---------------------------------------------------------------------------
-- A voucher from a basket line, minted from the line's listing stock. The
-- saga id is the voucher service's own idempotency key.
CREATE TABLE reward.voucher_issue (
  saga_id      text        PRIMARY KEY,
  campaign_id  uuid        NOT NULL,
  line_no      integer     NOT NULL,
  user_id      text        NOT NULL,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  voucher_id   uuid,
  state        text        NOT NULL CHECK (state IN ('reserved', 'activated', 'failed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, line_no, user_id)
);

-- Business loyalty points: the partner credit (a stub driver until a partner API exists).
ALTER TABLE reward.holding ADD COLUMN partner_credit_state text
  CHECK (partner_credit_state IN ('credited', 'failed'));
ALTER TABLE reward.holding ADD COLUMN partner_credit_ref text;

-- What happened to each item, for the wallet's history (AA3) and the trade audit (AA5).
CREATE TABLE reward.holding_event (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            text        NOT NULL,
  region             text        NOT NULL CHECK (region IN ('AU', 'ID')),
  item_kind          text        NOT NULL CHECK (item_kind IN (
                       'business_points', 'freebie', 'prize', 'competition_entry', 'instant_gift', 'voucher')),
  holding_id         uuid,
  title              text        NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  quantity           bigint      NOT NULL CHECK (quantity >= 1),
  event              text        NOT NULL CHECK (event IN (
                       'earned', 'sent', 'received', 'claim_started', 'claimed', 'used', 'expired')),
  counterpart_avatar text,
  external_ref       text        NOT NULL UNIQUE,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX holding_event_user_idx ON reward.holding_event (user_id, created_at DESC);

GRANT SELECT, INSERT ON reward.cash_pool_event TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.voucher_issue TO yourtal_app;
GRANT SELECT, INSERT ON reward.holding_event TO yourtal_app;

ALTER TABLE reward.cash_pool_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.cash_pool_event
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.voucher_issue ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.voucher_issue
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.holding_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.holding_event
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
