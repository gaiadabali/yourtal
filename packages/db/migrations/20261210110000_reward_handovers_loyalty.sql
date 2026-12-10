-- WP3 (build plan 2026-12-09, section 4 WP3-T1): the ways a member uses what they won, and a
-- business's loyalty points kept in the avatar's name. Add-only. Nothing here touches money:
-- demo cash stays in reward.cash_sim_entry.
--
--   1. Handover methods: how a freebie, gift or prize reaches the member (counter, post, email),
--      set per basket line and per competition prize. Existing rows read as counter only.
--   2. reward.holding_pickup: a short-lived code a member shows at a business's counter. Only the
--      SHA-256 of the code is stored, as for reward.outlet_spend.
--   3. reward.holding_claim: a post or email claim. The business sees the avatar snapshot only
--      (businessFacingMemberSchema); a demo P.O. Box is held back and flagged.
--   4. Loyalty: one scheme per business (reward.loyalty_programme), one account per member and
--      scheme held in the AVATAR's name under an opaque member number (OD-8: the member's real
--      loyalty number is never asked for or stored), and one credit per holding.
-- Every new table carries region_wall and yourtal_app grants only. platform.erase_reward_subject
-- keeps every table earlier migrations added (last: 20261210090000) and adds the five below.

-- ---------------------------------------------------------------------------
-- 1. Handover methods
-- ---------------------------------------------------------------------------
ALTER TABLE reward.basket_line
  ADD COLUMN handover_methods text[] NOT NULL DEFAULT '{counter}',
  ADD COLUMN points_label text;
ALTER TABLE reward.basket_line
  ADD CONSTRAINT basket_line_handover_methods_known
    CHECK (handover_methods <@ ARRAY['counter', 'post', 'email']::text[] AND cardinality(handover_methods) >= 1),
  ADD CONSTRAINT basket_line_points_label_len
    CHECK (points_label IS NULL OR length(points_label) BETWEEN 1 AND 24);

ALTER TABLE competition.competition
  ADD COLUMN prize_handover_methods text[] NOT NULL DEFAULT '{counter}';
ALTER TABLE competition.competition
  ADD CONSTRAINT competition_prize_handover_methods_known
    CHECK (prize_handover_methods <@ ARRAY['counter', 'post', 'email']::text[] AND cardinality(prize_handover_methods) >= 1);

-- ---------------------------------------------------------------------------
-- 2. Pickup codes at the counter
-- ---------------------------------------------------------------------------
CREATE TABLE reward.holding_pickup (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  holding_id   uuid        NOT NULL REFERENCES reward.holding (id) ON DELETE CASCADE,
  user_id      text        NOT NULL,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  business_id  text        NOT NULL,
  -- SHA-256 of the one-time code; the code itself is shown once and never stored.
  code_hash    text        NOT NULL UNIQUE,
  state        text        NOT NULL DEFAULT 'issued' CHECK (state IN ('issued', 'captured', 'expired', 'cancelled')),
  expires_at   timestamptz NOT NULL,
  captured_at  timestamptz,
  device_id    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT holding_pickup_captured CHECK ((state = 'captured') = (captured_at IS NOT NULL))
);
-- One open code per holding: asking again retires the old one first.
CREATE UNIQUE INDEX holding_pickup_one_open ON reward.holding_pickup (holding_id) WHERE state = 'issued';
CREATE INDEX holding_pickup_user_idx ON reward.holding_pickup (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Post and email claims
-- ---------------------------------------------------------------------------
CREATE TABLE reward.holding_claim (
  holding_id       uuid        PRIMARY KEY REFERENCES reward.holding (id) ON DELETE CASCADE,
  user_id          text        NOT NULL,
  region           text        NOT NULL CHECK (region IN ('AU', 'ID')),
  business_id      text        NOT NULL,
  method           text        NOT NULL CHECK (method IN ('post', 'email')),
  -- businessFacingMemberSchema, never a real name, address or contact.
  avatar_snapshot  jsonb       NOT NULL,
  -- The avatar's P.O. Box is a demo one: nothing can be posted to it.
  address_is_demo  boolean     NOT NULL DEFAULT false,
  state            text        NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'sent', 'received', 'cancelled')),
  sent_at          timestamptz,
  received_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT holding_claim_sent CHECK ((state IN ('sent', 'received')) = (sent_at IS NOT NULL)),
  CONSTRAINT holding_claim_received CHECK ((state = 'received') = (received_at IS NOT NULL))
);
CREATE INDEX holding_claim_business_idx ON reward.holding_claim (business_id, state, created_at DESC);
CREATE INDEX holding_claim_user_idx ON reward.holding_claim (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Loyalty on a simulated partner ledger
-- ---------------------------------------------------------------------------
CREATE TABLE reward.loyalty_programme (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   text        NOT NULL,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  name          text        NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  points_label  text        NOT NULL DEFAULT 'points' CHECK (length(points_label) BETWEEN 1 AND 24),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE reward.loyalty_account (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text        NOT NULL,
  business_id     text        NOT NULL,
  programme_id    uuid        NOT NULL REFERENCES reward.loyalty_programme (id),
  region          text        NOT NULL CHECK (region IN ('AU', 'ID')),
  -- Opaque, issued by us: shown to the member, sent to a partner. Never the member's own number.
  member_ref      text        NOT NULL UNIQUE CHECK (member_ref ~ '^[A-Z0-9-]{8,32}$'),
  balance_points  bigint      NOT NULL DEFAULT 0 CHECK (balance_points >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, programme_id)
);
CREATE INDEX loyalty_account_user_idx ON reward.loyalty_account (user_id);

CREATE TABLE reward.loyalty_credit (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   uuid        NOT NULL REFERENCES reward.loyalty_account (id),
  holding_id   uuid        NOT NULL UNIQUE REFERENCES reward.holding (id),
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  points       bigint      NOT NULL CHECK (points >= 1),
  state        text        NOT NULL CHECK (state IN ('credited', 'failed')),
  partner_ref  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX loyalty_credit_account_idx ON reward.loyalty_credit (account_id);

-- ---------------------------------------------------------------------------
-- 5. Grants, region wall
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON reward.holding_pickup TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.holding_claim TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.loyalty_programme TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.loyalty_account TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON reward.loyalty_credit TO yourtal_app;

ALTER TABLE reward.holding_pickup ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.holding_pickup
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.holding_claim ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.holding_claim
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.loyalty_programme ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.loyalty_programme
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.loyalty_account ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.loyalty_account
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE reward.loyalty_credit ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON reward.loyalty_credit
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- 6. DSAR: everything 20261210090000 erased, plus pickups, claims, loyalty accounts and credits.
--    They reference reward.holding, so they go before it. A loyalty programme is a business's
--    scheme, not personal data, and stays.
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
  DELETE FROM reward.holding_pickup WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.holding_claim WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.loyalty_credit
   WHERE account_id IN (SELECT id FROM reward.loyalty_account WHERE user_id = subject);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM reward.loyalty_account WHERE user_id = subject;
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
