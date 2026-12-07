-- docs/16 AA3-AA6 (owner, 2026-12-07): cash top-up and cash-out requests,
-- partner outlets where $1 is worth up to $2 (the uplift funded by the
-- outlet's business), trades between members by avatar, and the prize vault's
-- claim steps. Add-only. Every cash movement is still a book entry in the
-- simulated cash ledger; no payment rail exists.

-- ---------------------------------------------------------------------------
-- 1. Cash requests: pending, then paid by the simulated rail
-- ---------------------------------------------------------------------------
CREATE TABLE reward.cash_request (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text        NOT NULL,
  region          text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency        text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  direction       text        NOT NULL CHECK (direction IN ('top_up', 'cash_out')),
  amount_minor    bigint      NOT NULL CHECK (amount_minor > 0),
  state           text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'paid', 'refused')),
  identity_check  text        NOT NULL CHECK (identity_check IN ('passed', 'not_needed')),
  rail            text        NOT NULL DEFAULT 'cash-sim' CHECK (rail = 'cash-sim'),
  rail_ref        text,
  settles_at      timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  settled_at      timestamptz,
  CONSTRAINT cash_request_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT cash_request_settled CHECK ((state = 'pending') = (settled_at IS NULL)),
  CONSTRAINT cash_request_identity CHECK ((direction = 'cash_out') = (identity_check = 'passed'))
);
CREATE INDEX cash_request_user_idx ON reward.cash_request (user_id, created_at DESC);
CREATE INDEX cash_request_pending_idx ON reward.cash_request (settles_at) WHERE state = 'pending';

-- ---------------------------------------------------------------------------
-- 2. Partner outlets and spends at the counter
-- ---------------------------------------------------------------------------
CREATE TABLE reward.partner_outlet (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  region              text        NOT NULL CHECK (region IN ('AU', 'ID')),
  business_id         uuid        NOT NULL,
  name                text        NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  district            text        NOT NULL CHECK (length(district) BETWEEN 1 AND 80),
  uplift_bps          integer     NOT NULL CHECK (uplift_bps BETWEEN 0 AND 10000),
  currency            text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  -- The business funds every uplift from this budget (owner, 2026-12-07).
  uplift_budget_minor bigint      NOT NULL DEFAULT 0 CHECK (uplift_budget_minor >= 0),
  uplift_spent_minor  bigint      NOT NULL DEFAULT 0 CHECK (uplift_spent_minor >= 0),
  active              boolean     NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name),
  CONSTRAINT partner_outlet_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT partner_outlet_uplift_within_budget CHECK (uplift_spent_minor <= uplift_budget_minor)
);

CREATE TABLE reward.outlet_spend (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  outlet_id        uuid        NOT NULL REFERENCES reward.partner_outlet (id),
  user_id          text        NOT NULL,
  region           text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency         text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  cash_minor       bigint      NOT NULL CHECK (cash_minor > 0),
  uplift_minor     bigint      NOT NULL CHECK (uplift_minor >= 0 AND uplift_minor <= cash_minor),
  -- SHA-256 of the one-time code; the code itself is shown once and never stored.
  code_hash        text        NOT NULL UNIQUE,
  state            text        NOT NULL DEFAULT 'issued' CHECK (state IN ('issued', 'captured', 'expired', 'cancelled')),
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  captured_at      timestamptz,
  device_id        text,
  CONSTRAINT outlet_spend_captured CHECK ((state = 'captured') = (captured_at IS NOT NULL))
);
CREATE INDEX outlet_spend_user_idx ON reward.outlet_spend (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Trades between members, by avatar, with an audit trail
-- ---------------------------------------------------------------------------
CREATE TABLE reward.trade_offer (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  from_user     text        NOT NULL,
  to_user       text        NOT NULL,
  item_kind     text        NOT NULL CHECK (item_kind IN ('voucher', 'prize', 'instant_gift', 'freebie')),
  holding_id    uuid        REFERENCES reward.holding (id),
  voucher_id    uuid,
  item_title    text        NOT NULL CHECK (length(item_title) BETWEEN 1 AND 80),
  currency      text        CHECK (currency IN ('AUD', 'IDR')),
  price_minor   bigint      CHECK (price_minor > 0),
  state         text        NOT NULL DEFAULT 'offered' CHECK (state IN ('offered', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  resolved_at   timestamptz,
  CONSTRAINT trade_offer_one_item CHECK (
    (item_kind = 'voucher' AND voucher_id IS NOT NULL AND holding_id IS NULL)
    OR (item_kind <> 'voucher' AND holding_id IS NOT NULL AND voucher_id IS NULL)),
  CONSTRAINT trade_offer_price_currency CHECK ((price_minor IS NULL) = (currency IS NULL)),
  CONSTRAINT trade_offer_not_to_self CHECK (from_user <> to_user),
  CONSTRAINT trade_offer_resolved CHECK ((state = 'offered') = (resolved_at IS NULL))
);
-- One open offer per item at a time.
CREATE UNIQUE INDEX trade_offer_open_holding ON reward.trade_offer (holding_id) WHERE state = 'offered' AND holding_id IS NOT NULL;
CREATE UNIQUE INDEX trade_offer_open_voucher ON reward.trade_offer (voucher_id) WHERE state = 'offered' AND voucher_id IS NOT NULL;
CREATE INDEX trade_offer_from_idx ON reward.trade_offer (from_user, created_at DESC);
CREATE INDEX trade_offer_to_idx ON reward.trade_offer (to_user, created_at DESC);

CREATE TABLE reward.trade_audit (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id    uuid        NOT NULL REFERENCES reward.trade_offer (id),
  region      text        NOT NULL CHECK (region IN ('AU', 'ID')),
  event       text        NOT NULL CHECK (event IN ('offered', 'accepted', 'declined', 'cancelled', 'expired', 'delivered')),
  -- The avatar name of whoever acted, never a user id or contact.
  actor       text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_audit_offer_idx ON reward.trade_audit (offer_id, created_at);

-- ---------------------------------------------------------------------------
-- 4. The prize vault's claim steps
-- ---------------------------------------------------------------------------
ALTER TABLE reward.holding ADD COLUMN claim_step text
  CHECK (claim_step IN ('to_claim', 'with_business', 'received'));
ALTER TABLE reward.holding ADD CONSTRAINT holding_claim_step_prize_only
  CHECK (claim_step IS NULL OR kind = 'prize');
UPDATE reward.holding SET claim_step = 'to_claim' WHERE kind = 'prize' AND claim_step IS NULL;

-- ---------------------------------------------------------------------------
-- 5. Grants, region wall
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON reward.cash_request TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.partner_outlet TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.outlet_spend TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.trade_offer TO yourtal_app;
GRANT SELECT, INSERT ON reward.trade_audit TO yourtal_app;

ALTER TABLE reward.cash_request ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.cash_request
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.partner_outlet ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.partner_outlet
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.outlet_spend ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.outlet_spend
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.trade_offer ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.trade_offer
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.trade_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.trade_audit
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- 6. DSAR: everything above goes with the subject. A counterpart's trade
--    keeps its row (their own history) with the erased side blanked.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION platform.erase_reward_subject(subject text)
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

  UPDATE reward.trade_offer SET state = 'cancelled', resolved_at = now()
   WHERE state = 'offered' AND (from_user = subject OR to_user = subject);
  UPDATE reward.trade_offer SET from_user = 'erased:' || id::text WHERE from_user = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  UPDATE reward.trade_offer SET to_user = 'erased:' || id::text WHERE to_user = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.holding_event WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.holding WHERE user_id = subject
    AND id NOT IN (SELECT holding_id FROM reward.trade_offer WHERE holding_id IS NOT NULL);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  UPDATE reward.holding SET user_id = 'erased:' || id::text WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.cash_sim_entry WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.cash_request WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.outlet_spend WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.voucher_issue WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION platform.erase_reward_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_reward_subject(text) TO yourtal_app;
