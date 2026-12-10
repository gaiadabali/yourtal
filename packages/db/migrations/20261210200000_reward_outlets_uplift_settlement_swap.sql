-- WP2 (build plan 2026-12-09, section 4 WP2-T1): partner outlets paid for real on the book, and
-- swaps between members. Add-only. Everything here is demo money in reward.*: nothing enters
-- ledger.statement, and a settlement transfer goes through the disbursement driver (paysim).
--
--   1. AA4 uplift line on reward.campaign_basket: the business's campaign budget pays the
--      "up to $2" uplift as its own line, deposit = spent + refunded + left, like the cash pool.
--   2. reward.cash_pool_event: new kinds for the uplift line, in this new file (the old CHECK is
--      dropped and re-added wider, as 20261207150000 did).
--   3. reward.outlet_settlement: what an outlet's business is owed for a period (member cash +
--      uplift), one row per outlet per period; reward.outlet_spend points at its settlement and
--      records the campaign that funded the uplift.
--   4. Swaps: reward.trade_offer.swap, state `countered`, and reward.trade_counter (the holding
--      the recipient puts up against the offered one).
-- reward.partner_outlet.uplift_budget_minor stays, unused from now on. No erase function is
-- redefined: a counter row goes with its holding (ON DELETE CASCADE), and an outlet settlement
-- is a business record with no member in it.

-- ---------------------------------------------------------------------------
-- 1. The uplift line on the campaign's pool
-- ---------------------------------------------------------------------------
ALTER TABLE reward.campaign_basket
  ADD COLUMN uplift_deposit_minor  bigint NOT NULL DEFAULT 0 CHECK (uplift_deposit_minor >= 0),
  ADD COLUMN uplift_spent_minor    bigint NOT NULL DEFAULT 0 CHECK (uplift_spent_minor >= 0),
  ADD COLUMN uplift_refunded_minor bigint NOT NULL DEFAULT 0 CHECK (uplift_refunded_minor >= 0);
ALTER TABLE reward.campaign_basket
  ADD CONSTRAINT campaign_basket_uplift_within_deposit
    CHECK (uplift_spent_minor + uplift_refunded_minor <= uplift_deposit_minor),
  ADD CONSTRAINT campaign_basket_uplift_needs_cash_pool
    CHECK (uplift_deposit_minor = 0 OR cash_currency IS NOT NULL),
  ADD CONSTRAINT campaign_basket_uplift_only_when_funded
    CHECK (deposit_paid_at IS NOT NULL OR uplift_deposit_minor = 0);

-- ---------------------------------------------------------------------------
-- 2. Pool events: the uplift's deposit, each draw, and its refund
-- ---------------------------------------------------------------------------
ALTER TABLE reward.cash_pool_event DROP CONSTRAINT cash_pool_event_kind_check;
ALTER TABLE reward.cash_pool_event ADD CONSTRAINT cash_pool_event_kind_check
  CHECK (kind IN ('deposit', 'payout', 'refund', 'uplift', 'uplift_deposit', 'uplift_refund'));
-- A payout and an uplift draw move no rail: they have no rail_ref; the rest do.
ALTER TABLE reward.cash_pool_event DROP CONSTRAINT cash_pool_event_rail_ref;
ALTER TABLE reward.cash_pool_event ADD CONSTRAINT cash_pool_event_rail_ref
  CHECK ((kind IN ('payout', 'uplift')) = (rail_ref IS NULL));

-- ---------------------------------------------------------------------------
-- 3. Outlet settlements
-- ---------------------------------------------------------------------------
CREATE TABLE reward.outlet_settlement (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id      uuid        NOT NULL REFERENCES reward.partner_outlet (id),
  business_id    uuid        NOT NULL,
  region         text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency       text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  period_start   timestamptz NOT NULL,
  period_end     timestamptz NOT NULL,
  spend_minor    bigint      NOT NULL CHECK (spend_minor >= 0),
  uplift_minor   bigint      NOT NULL CHECK (uplift_minor >= 0),
  total_minor    bigint      NOT NULL CHECK (total_minor > 0),
  state          text        NOT NULL DEFAULT 'open'
                   CHECK (state IN ('open', 'approved', 'paid', 'failed', 'account_needed')),
  -- The disbursement driver's reference; the idempotency key is outlet-settlement:<id>.
  transfer_ref   text,
  approved_by    text,
  approved_at    timestamptz,
  paid_at        timestamptz,
  failure_reason text        CHECK (failure_reason IS NULL OR length(failure_reason) <= 200),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (outlet_id, period_start),
  CONSTRAINT outlet_settlement_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT outlet_settlement_period CHECK (period_end > period_start),
  CONSTRAINT outlet_settlement_total CHECK (total_minor = spend_minor + uplift_minor),
  CONSTRAINT outlet_settlement_paid CHECK ((state = 'paid') = (transfer_ref IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE INDEX outlet_settlement_business_idx ON reward.outlet_settlement (business_id, period_start DESC);
CREATE INDEX outlet_settlement_state_idx ON reward.outlet_settlement (state) WHERE state <> 'paid';

ALTER TABLE reward.outlet_spend
  ADD COLUMN settlement_id uuid REFERENCES reward.outlet_settlement (id),
  ADD COLUMN campaign_id   uuid REFERENCES reward.campaign_basket (campaign_id);
-- The weekly job reads captured spends that no settlement has taken yet.
CREATE INDEX outlet_spend_unsettled_idx ON reward.outlet_spend (outlet_id, captured_at)
  WHERE state = 'captured' AND settlement_id IS NULL;

-- ---------------------------------------------------------------------------
-- 4. Swaps
-- ---------------------------------------------------------------------------
ALTER TABLE reward.trade_offer ADD COLUMN swap boolean NOT NULL DEFAULT false;
-- A swap is a prize, instant gift or freebie for another one: never a voucher, never for a price.
ALTER TABLE reward.trade_offer ADD CONSTRAINT trade_offer_swap_shape
  CHECK (NOT swap OR (item_kind <> 'voucher' AND price_minor IS NULL));
-- `countered`: the recipient has put one of their own holdings up; the sender decides.
ALTER TABLE reward.trade_offer DROP CONSTRAINT trade_offer_state_check;
ALTER TABLE reward.trade_offer ADD CONSTRAINT trade_offer_state_check
  CHECK (state IN ('offered', 'countered', 'accepted', 'declined', 'cancelled', 'expired'));
ALTER TABLE reward.trade_offer DROP CONSTRAINT trade_offer_resolved;
ALTER TABLE reward.trade_offer ADD CONSTRAINT trade_offer_resolved
  CHECK ((state IN ('offered', 'countered')) = (resolved_at IS NULL));
ALTER TABLE reward.trade_offer ADD CONSTRAINT trade_offer_countered_is_swap
  CHECK (state <> 'countered' OR swap);
-- The offered holding stays locked while the swap is countered, too.
DROP INDEX reward.trade_offer_open_holding;
CREATE UNIQUE INDEX trade_offer_open_holding ON reward.trade_offer (holding_id)
  WHERE state IN ('offered', 'countered') AND holding_id IS NOT NULL;

ALTER TABLE reward.trade_audit DROP CONSTRAINT trade_audit_event_check;
ALTER TABLE reward.trade_audit ADD CONSTRAINT trade_audit_event_check
  CHECK (event IN ('offered', 'countered', 'accepted', 'declined', 'cancelled', 'expired', 'delivered'));

CREATE TABLE reward.trade_counter (
  offer_id           uuid        PRIMARY KEY REFERENCES reward.trade_offer (id),
  region             text        NOT NULL CHECK (region IN ('AU', 'ID')),
  -- Cascades so erasing the member who countered needs no change to the erase function.
  counter_holding_id uuid        NOT NULL REFERENCES reward.holding (id) ON DELETE CASCADE,
  counter_title      text        NOT NULL CHECK (length(counter_title) BETWEEN 1 AND 80),
  counter_kind       text        NOT NULL CHECK (counter_kind IN ('prize', 'instant_gift', 'freebie')),
  -- True while the swap is open, so the same holding cannot back two counters at once.
  open               boolean     NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX trade_counter_open_holding ON reward.trade_counter (counter_holding_id) WHERE open;

-- ---------------------------------------------------------------------------
-- 5. Grants, region wall
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON reward.outlet_settlement TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.trade_counter TO yourtal_app;

ALTER TABLE reward.outlet_settlement ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.outlet_settlement
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.trade_counter ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.trade_counter
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
