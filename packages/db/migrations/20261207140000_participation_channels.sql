-- Every-channel participation (owner 2026-12-07, APP-BUILD-LIST theme 4).
-- Add-only.
--
-- A campaign names the channel it runs in. `online` is the in-app watch that
-- exists today; every other channel proves participation with a code the
-- member enters in the app (printed, mailed, texted, said on air, scanned at
-- an event or a sampling stand). A verified code opens a watch session that
-- carries the channel, so the end quiz, the uplift and the reward run the
-- same way as online. Codes are stored as an HMAC (the plain code is shown
-- once, in the batch export), so a database read never yields a usable code.

ALTER TABLE campaign.campaigns
  ADD COLUMN participation_channel text NOT NULL DEFAULT 'online'
    CHECK (participation_channel IN ('online', 'text_reply', 'print_code', 'direct_mail',
                                     'event_scan', 'sampling', 'broadcast_response'));

ALTER TABLE watch.session
  ADD COLUMN channel text NOT NULL DEFAULT 'online'
    CHECK (channel IN ('online', 'text_reply', 'print_code', 'direct_mail',
                       'event_scan', 'sampling', 'broadcast_response'));

CREATE TABLE campaign.participation_code_batch (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid        NOT NULL REFERENCES campaign.campaigns (id),
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  channel      text        NOT NULL CHECK (channel IN ('text_reply', 'print_code', 'direct_mail',
                                                       'event_scan', 'sampling', 'broadcast_response')),
  kind         text        NOT NULL CHECK (kind IN ('one_use', 'per_member')),
  code_count   integer     NOT NULL CHECK (code_count BETWEEN 1 AND 5000),
  label        text        NOT NULL DEFAULT '' CHECK (char_length(label) <= 80),
  created_by   text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- The plain codes are handed out once, in the CSV export; after that only the hashes stay.
  exported_at  timestamptz
);
CREATE INDEX participation_code_batch_campaign_idx ON campaign.participation_code_batch (campaign_id);

CREATE TABLE campaign.participation_code (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id     uuid        NOT NULL REFERENCES campaign.participation_code_batch (id),
  campaign_id  uuid        NOT NULL REFERENCES campaign.campaigns (id),
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  code_hash    text        NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  -- Held only until the batch is exported, then cleared (see exported_at).
  plain_code   text        CHECK (plain_code IS NULL OR plain_code ~ '^[2-9A-HJ-KMNP-Z]{10}$'),
  used_count   integer     NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  voided_at    timestamptz
);
CREATE INDEX participation_code_batch_idx ON campaign.participation_code (batch_id);

-- One row per member per code. `one_use` codes also allow one row in all.
CREATE TABLE campaign.participation_redemption (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id      uuid        NOT NULL REFERENCES campaign.participation_code (id),
  campaign_id  uuid        NOT NULL REFERENCES campaign.campaigns (id),
  user_id      text        NOT NULL,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  channel      text        NOT NULL,
  session_id   uuid        REFERENCES watch.session (id) ON DELETE SET NULL,
  state        text        NOT NULL CHECK (state IN ('verified', 'completed', 'voided')),
  redeemed_at  timestamptz NOT NULL DEFAULT now(),
  settled_at   timestamptz,
  UNIQUE (code_id, user_id)
);
CREATE INDEX participation_redemption_campaign_idx ON campaign.participation_redemption (campaign_id, state);
CREATE INDEX participation_redemption_user_idx ON campaign.participation_redemption (user_id);

GRANT SELECT, INSERT ON campaign.participation_code_batch TO yourtal_app;
GRANT UPDATE (exported_at) ON campaign.participation_code_batch TO yourtal_app;
GRANT SELECT, INSERT ON campaign.participation_code TO yourtal_app;
GRANT UPDATE (used_count, voided_at, plain_code) ON campaign.participation_code TO yourtal_app;
GRANT SELECT, INSERT ON campaign.participation_redemption TO yourtal_app;
GRANT UPDATE (state, settled_at, session_id) ON campaign.participation_redemption TO yourtal_app;

ALTER TABLE campaign.participation_code_batch ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON campaign.participation_code_batch
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE campaign.participation_code ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON campaign.participation_code
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE campaign.participation_redemption ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON campaign.participation_redemption
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- DSAR: a member's redemptions go (the code itself is the business's and stays).
CREATE FUNCTION platform.erase_participation_subject(subject text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, campaign
AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM campaign.participation_redemption WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION platform.erase_participation_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_participation_subject(text) TO yourtal_app;
