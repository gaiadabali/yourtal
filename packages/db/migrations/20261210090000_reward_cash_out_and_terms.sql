-- WP1 (plan 2026-12-09, owner decisions OD-4 and OD-5): demo cash-out through
-- the payout-accounts driver (paysim Connect on staging), and versioned
-- acceptance of the wallet terms. Add-only. Demo cash stays in reward.*;
-- reward.cash_request.rail and its CHECK are untouched ('cash-sim').

-- ---------------------------------------------------------------------------
-- 1. A member's payout account (Australia only). Not payment.connected_account:
--    that table's owner_id is a uuid and its rows feed business settlement.
-- ---------------------------------------------------------------------------
CREATE TABLE reward.member_payout_account (
  user_id            text        PRIMARY KEY,
  region             text        NOT NULL CHECK (region = 'AU'),
  provider           text        NOT NULL CHECK (provider IN ('stripe', 'simulated')),
  account_ref        text        NOT NULL UNIQUE,
  payouts_enabled    boolean     NOT NULL DEFAULT false,
  details_submitted  boolean     NOT NULL DEFAULT false,
  bank_last4         text        CHECK (bank_last4 ~ '^[0-9]{4}$'),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2. One payout per cash-out request on the payout rail: transfer to the
--    member's account, then pay it out to their (demo) bank.
-- ---------------------------------------------------------------------------
CREATE TABLE reward.cash_payout (
  request_id    uuid        PRIMARY KEY REFERENCES reward.cash_request (id),
  user_id       text        NOT NULL,
  region        text        NOT NULL CHECK (region = 'AU'),
  account_ref   text        NOT NULL,
  transfer_ref  text,
  payout_ref    text        UNIQUE,
  status        text        NOT NULL DEFAULT 'transfer_pending'
                            CHECK (status IN ('transfer_pending', 'payout_pending', 'paid', 'failed')),
  attempt       integer     NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  failure_code  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_payout_failed_has_code CHECK ((status = 'failed') = (failure_code IS NOT NULL))
);
CREATE INDEX cash_payout_open_idx ON reward.cash_payout (created_at) WHERE status = 'transfer_pending';
CREATE INDEX cash_payout_user_idx ON reward.cash_payout (user_id);

-- ---------------------------------------------------------------------------
-- 3. Wallet terms accepted, per feature and version.
-- ---------------------------------------------------------------------------
CREATE TABLE reward.terms_acceptance (
  user_id      text        NOT NULL,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  feature      text        NOT NULL CHECK (feature IN ('cash_out', 'outlets', 'trading')),
  version      text        NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  accepted_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature, version)
);

-- ---------------------------------------------------------------------------
-- 4. Grants, region wall
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON reward.member_payout_account TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.cash_payout TO yourtal_app;
GRANT SELECT, INSERT ON reward.terms_acceptance TO yourtal_app;

ALTER TABLE reward.member_payout_account ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.member_payout_account
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.cash_payout ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.cash_payout
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.terms_acceptance ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.terms_acceptance
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- 5. DSAR: everything 20261207160000 erased, plus the three tables above.
--    cash_payout goes before cash_request (it references it).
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
  DELETE FROM reward.cash_payout WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.cash_request WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.member_payout_account WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.terms_acceptance WHERE user_id = subject;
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
