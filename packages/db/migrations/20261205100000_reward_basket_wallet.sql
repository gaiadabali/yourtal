-- Owner requirement 2026-12-05 (docs/16 X): a campaign's reward basket and a
-- wallet that shows every kind of reward a member holds. Add-only: a new
-- `reward` schema; no existing table changes. Points stay in
-- campaign.reward_config and the ledger, vouchers in the voucher service.
--
-- Cash here is a SIMULATION (X5): book entries only, no payment rail, no
-- payout. The API writes cash only when REWARD_CASH_SIM_ENABLED is on, which
-- production refuses at boot.
--
-- Roles: only `yourtal_app`. The ledger, voucher and analyst roles get nothing.
-- Region wall: every table carries `region` and the standard `region_wall`
-- policy (13.5.e); region-scope.e2e.test.ts fails a table without it.
CREATE SCHEMA IF NOT EXISTS reward;
REVOKE ALL ON SCHEMA reward FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 1. The basket: one cash pool per campaign, and its non-cash lines
-- ---------------------------------------------------------------------------
CREATE TABLE reward.campaign_basket (
  campaign_id            uuid        PRIMARY KEY REFERENCES campaign.campaigns (id) ON DELETE CASCADE,
  region                 text        NOT NULL CHECK (region IN ('AU', 'ID')),
  -- Null currency and zero amounts: a basket with no cash.
  cash_currency          text        CHECK (cash_currency IN ('AUD', 'IDR')),
  cash_deposit_minor     bigint      NOT NULL DEFAULT 0 CHECK (cash_deposit_minor >= 0),
  cash_per_viewer_minor  bigint      NOT NULL DEFAULT 0 CHECK (cash_per_viewer_minor >= 0),
  cash_threshold_correct integer     CHECK (cash_threshold_correct BETWEEN 0 AND 10),
  cash_paid_minor        bigint      NOT NULL DEFAULT 0 CHECK (cash_paid_minor >= 0),
  cash_refunded_minor    bigint      NOT NULL DEFAULT 0 CHECK (cash_refunded_minor >= 0),
  -- No real deposit exists; the column makes the simulation explicit in every row.
  cash_simulated         boolean     NOT NULL DEFAULT true CHECK (cash_simulated),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT campaign_basket_cash_currency_is_region CHECK (
    cash_currency IS NULL
    OR (region = 'AU' AND cash_currency = 'AUD')
    OR (region = 'ID' AND cash_currency = 'IDR')
  ),
  CONSTRAINT campaign_basket_cash_needs_currency CHECK (cash_deposit_minor = 0 OR cash_currency IS NOT NULL),
  CONSTRAINT campaign_basket_per_viewer_within_deposit CHECK (cash_per_viewer_minor <= cash_deposit_minor),
  -- Never pay or refund more than was deposited (X3, X4).
  CONSTRAINT campaign_basket_cash_within_deposit CHECK (
    cash_paid_minor + cash_refunded_minor <= cash_deposit_minor
  )
);

CREATE TABLE reward.basket_line (
  campaign_id       uuid        NOT NULL REFERENCES reward.campaign_basket (campaign_id) ON DELETE CASCADE,
  line_no           integer     NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  region            text        NOT NULL CHECK (region IN ('AU', 'ID')),
  kind              text        NOT NULL CHECK (kind IN (
                      'business_points', 'voucher', 'freebie', 'prize', 'competition_entry', 'instant_gift')),
  title             text        NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  units_per_viewer  integer     NOT NULL CHECK (units_per_viewer BETWEEN 1 AND 100000),
  threshold_correct integer     CHECK (threshold_correct BETWEEN 0 AND 10),
  max_units         bigint      CHECK (max_units >= 1),
  issued_units      bigint      NOT NULL DEFAULT 0 CHECK (issued_units >= 0),
  -- A voucher line is funded by one listing's minted stock (in kind).
  listing_id        uuid,
  valid_days        integer     CHECK (valid_days BETWEEN 1 AND 365),
  PRIMARY KEY (campaign_id, line_no),
  CONSTRAINT basket_line_within_cap CHECK (max_units IS NULL OR issued_units <= max_units),
  CONSTRAINT basket_line_voucher_has_listing CHECK ((kind = 'voucher') = (listing_id IS NOT NULL))
);

-- ---------------------------------------------------------------------------
-- 2. What members hold beyond points and vouchers
-- ---------------------------------------------------------------------------
CREATE TABLE reward.holding (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       text        NOT NULL,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  kind          text        NOT NULL CHECK (kind IN (
                  'business_points', 'freebie', 'prize', 'competition_entry', 'instant_gift')),
  campaign_id   uuid,
  line_no       integer,
  business_id   text        NOT NULL,
  title         text        NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  quantity      bigint      NOT NULL CHECK (quantity >= 1),
  state         text        NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'used', 'expired', 'void')),
  earned_at     timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz,
  -- One issue per (session, line) or per draw: a retried issue is a no-op.
  external_ref  text        NOT NULL UNIQUE,
  CONSTRAINT holding_expires_after_earned CHECK (expires_at IS NULL OR expires_at > earned_at)
);
CREATE INDEX holding_user_idx ON reward.holding (user_id, earned_at DESC);

-- ---------------------------------------------------------------------------
-- 3. The simulated cash ledger: append-only, integer minor units
-- ---------------------------------------------------------------------------
CREATE TABLE reward.cash_sim_entry (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       text        NOT NULL,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency      text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  amount_minor  bigint      NOT NULL CHECK (amount_minor <> 0),
  kind          text        NOT NULL CHECK (kind IN ('earn', 'reverse')),
  campaign_id   uuid,
  external_ref  text        NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- The trust tier's holdback, as for points (B7).
  available_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_sim_entry_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')
  ),
  CONSTRAINT cash_sim_entry_sign_matches_kind CHECK ((kind = 'earn') = (amount_minor > 0))
);
CREATE INDEX cash_sim_entry_user_idx ON reward.cash_sim_entry (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Grants: basket lines are replaced while a campaign is a draft; holdings
--    move state but are never deleted by the app; the cash ledger is insert-only.
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA reward TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.campaign_basket TO yourtal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON reward.basket_line TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.holding TO yourtal_app;
GRANT SELECT, INSERT ON reward.cash_sim_entry TO yourtal_app;

ALTER TABLE reward.campaign_basket ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.campaign_basket
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.basket_line ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.basket_line
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.holding ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.holding
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.cash_sim_entry ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.cash_sim_entry
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- 5. DSAR: a subject's holdings and simulated cash go with them. The app has
--    no DELETE on either, so erasure runs through this one-subject function.
-- ---------------------------------------------------------------------------
CREATE FUNCTION platform.erase_reward_subject(subject text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, reward
AS $$
DECLARE
  total integer := 0;
  n integer;
BEGIN
  IF subject IS NULL OR length(subject) = 0 THEN
    RAISE EXCEPTION 'reward: a subject is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  DELETE FROM reward.holding WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.cash_sim_entry WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION platform.erase_reward_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_reward_subject(text) TO yourtal_app;
