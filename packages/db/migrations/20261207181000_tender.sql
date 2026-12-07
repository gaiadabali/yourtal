-- Owner requirement 2026-12-05/07 (docs/16 AB): the tender. A member posts a purchase; businesses
-- that run a counter (role `redeemer`) bid; the member sees competing offers (business name and
-- offer only), accepts one, the rest are told, and the winner's offer becomes a simulated voucher
-- in the member's wallet at the bid price. Open 3 days by default. Commission is recorded and 0.
-- No payment moves: the award is a SIMULATED voucher (book entry only). Add-only.
CREATE SCHEMA IF NOT EXISTS tender;
REVOKE ALL ON SCHEMA tender FROM PUBLIC;

CREATE TABLE tender.tender (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  region            text        NOT NULL CHECK (region IN ('AU', 'ID')),
  user_id           text        NOT NULL,
  title             text        NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  category          text        NOT NULL CHECK (length(category) BETWEEN 1 AND 40),
  currency          text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  budget_min_minor  bigint      NOT NULL CHECK (budget_min_minor > 0),
  budget_max_minor  bigint      NOT NULL,
  district          text        CHECK (length(district) BETWEEN 1 AND 80),
  closes_at         timestamptz NOT NULL,
  state             text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'expired', 'withdrawn')),
  accepted_bid_id   uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tender_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')
  ),
  CONSTRAINT tender_budget_range CHECK (budget_max_minor >= budget_min_minor),
  CONSTRAINT tender_open_at_most_14_days CHECK (closes_at > created_at AND closes_at - created_at <= interval '14 days'),
  CONSTRAINT tender_accepted_names_bid CHECK ((state = 'accepted') = (accepted_bid_id IS NOT NULL))
);
CREATE INDEX tender_open_idx ON tender.tender (region, state, closes_at);
CREATE INDEX tender_user_idx ON tender.tender (user_id, created_at DESC);

CREATE TABLE tender.bid (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id         uuid        NOT NULL REFERENCES tender.tender (id) ON DELETE CASCADE,
  region            text        NOT NULL CHECK (region IN ('AU', 'ID')),
  business_id       uuid        NOT NULL REFERENCES business.business_accounts (id) ON DELETE CASCADE,
  currency          text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  price_minor       bigint      NOT NULL CHECK (price_minor > 0),
  note              text        NOT NULL DEFAULT '' CHECK (length(note) <= 280),
  valid_until       timestamptz NOT NULL,
  -- Commission GOD would take on a won bid. Recorded; 0 by owner decision (2026-12-07).
  commission_minor  bigint      NOT NULL DEFAULT 0 CHECK (commission_minor >= 0),
  state             text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'won', 'lost', 'withdrawn', 'expired')),
  placed_by         text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- One offer per business per tender.
  UNIQUE (tender_id, business_id),
  CONSTRAINT bid_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')
  ),
  CONSTRAINT bid_valid_after_placed CHECK (valid_until > created_at)
);
CREATE INDEX bid_business_idx ON tender.bid (business_id, created_at DESC);

-- The simulated voucher the accepted offer becomes. One per tender.
CREATE TABLE tender.award (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id         uuid        NOT NULL UNIQUE REFERENCES tender.tender (id) ON DELETE CASCADE,
  bid_id            uuid        NOT NULL UNIQUE REFERENCES tender.bid (id) ON DELETE CASCADE,
  region            text        NOT NULL CHECK (region IN ('AU', 'ID')),
  user_id           text        NOT NULL,
  business_id       uuid        NOT NULL,
  title             text        NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  currency          text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  face_value_minor  bigint      NOT NULL CHECK (face_value_minor > 0),
  commission_minor  bigint      NOT NULL DEFAULT 0 CHECK (commission_minor >= 0),
  code              text        NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  state             text        NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'used', 'expired')),
  -- No payment rail exists: every award is a simulation.
  simulated         boolean     NOT NULL DEFAULT true CHECK (simulated),
  expires_at        timestamptz NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT award_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')
  )
);
CREATE INDEX award_user_idx ON tender.award (user_id, created_at DESC);

CREATE TABLE tender.audit (
  id          bigserial   PRIMARY KEY,
  tender_id   uuid        NOT NULL REFERENCES tender.tender (id) ON DELETE CASCADE,
  region      text        NOT NULL CHECK (region IN ('AU', 'ID')),
  action      text        NOT NULL CHECK (action IN ('posted', 'bid', 'accepted', 'bid_lost', 'awarded', 'expired', 'withdrawn')),
  actor_kind  text        NOT NULL CHECK (actor_kind IN ('member', 'business_user', 'system')),
  actor_ref   text        NOT NULL,
  detail      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tender_audit_idx ON tender.audit (tender_id, id);

GRANT USAGE ON SCHEMA tender TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON tender.tender TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON tender.bid TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON tender.award TO yourtal_app;
GRANT SELECT, INSERT ON tender.audit TO yourtal_app;
GRANT USAGE, SELECT ON SEQUENCE tender.audit_id_seq TO yourtal_app;

ALTER TABLE tender.tender ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON tender.tender
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE tender.bid ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON tender.bid
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE tender.award ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON tender.award
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE tender.audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON tender.audit
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- DSAR: a member's competition entries and tenders (with the bids on them, the award and the
-- audit rows, by cascade) go with them. Draw rows stay: they name an entry id, never a person.
-- ---------------------------------------------------------------------------
CREATE FUNCTION platform.erase_competition_tender_subject(subject text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, competition, tender
AS $$
DECLARE
  total integer := 0;
  n integer;
BEGIN
  IF subject IS NULL OR length(subject) = 0 THEN
    RAISE EXCEPTION 'competition/tender: a subject is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  DELETE FROM competition.entry WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM tender.award WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM tender.tender WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION platform.erase_competition_tender_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_competition_tender_subject(text) TO yourtal_app;
