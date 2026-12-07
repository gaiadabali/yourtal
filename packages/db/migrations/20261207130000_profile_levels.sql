-- The levelled profile (owner 2026-12-07, APP-BUILD-LIST theme 7). Add-only.
--
-- L1 interests and district already exist. L2 occupation, L3 spending
-- categories and L4 inbox interest categories are stored here as category
-- codes only: never an amount, a store, a message or free text. Each row
-- names its source; a source's rows are replaced whole on each push, so a
-- push is idempotent and a withdrawal deletes them. Adults only: the app
-- refuses a teen, and every read joins the member's current consent.

CREATE TABLE identity.profile_attribute (
  user_id      text        NOT NULL CHECK (char_length(user_id) > 0),
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  source       text        NOT NULL CHECK (source IN ('self', 'ftr', 'snapapps', 'spambank')),
  kind         text        NOT NULL CHECK (kind IN ('occupation', 'spend_category', 'inbox_interest')),
  code         text        NOT NULL CHECK (code ~ '^[a-z_]{2,40}$'),
  received_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, source, kind, code)
);
CREATE INDEX profile_attribute_target_idx ON identity.profile_attribute (region, kind, code);

-- The app replaces a source's set (DELETE then INSERT) and erases on withdrawal.
GRANT SELECT, INSERT, DELETE ON identity.profile_attribute TO yourtal_app;

ALTER TABLE identity.profile_attribute ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON identity.profile_attribute
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- Which profile source each partner feeds, and the OIDC sector its pairwise
-- `sub` lives in (null: the partner names members by partner link only).
CREATE TABLE platform.partner_profile_source (
  partner_id  text PRIMARY KEY REFERENCES platform.partner_credential (partner_id),
  source      text NOT NULL UNIQUE CHECK (source IN ('ftr', 'snapapps', 'spambank')),
  oidc_sector text CHECK (oidc_sector IS NULL OR char_length(oidc_sector) > 0)
);
GRANT SELECT ON platform.partner_profile_source TO yourtal_app;

-- Two new partners. The row names the env var, never the key (8.4.d); an
-- unset env var refuses every call like an unknown partner.
INSERT INTO platform.partner_credential (partner_id, secret_env_var) VALUES
  ('ftr', 'FTR_PARTNER_SECRET'),
  ('spambank', 'SPAMBANK_PARTNER_SECRET')
ON CONFLICT (partner_id) DO NOTHING;

INSERT INTO platform.partner_profile_source (partner_id, source, oidc_sector) VALUES
  ('ftr', 'ftr', 'ftr'),
  ('snap-app', 'snapapps', 'snapapp-staging'),
  ('spambank', 'spambank', NULL);

-- One row per accepted push, keyed by the partner's own reference: a repeat
-- is answered from here and changes nothing. Counts only, never the codes.
CREATE TABLE identity.profile_intake (
  id           bigserial   PRIMARY KEY,
  partner_id   text        NOT NULL REFERENCES platform.partner_credential (partner_id),
  intake_ref   text        NOT NULL CHECK (char_length(intake_ref) BETWEEN 1 AND 120),
  user_id      text        NOT NULL,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  outcome      text        NOT NULL CHECK (outcome IN ('stored', 'consent_required')),
  code_count   integer     NOT NULL CHECK (code_count >= 0),
  received_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, intake_ref)
);
CREATE INDEX profile_intake_user_idx ON identity.profile_intake (user_id);
GRANT SELECT, INSERT ON identity.profile_intake TO yourtal_app;
GRANT USAGE, SELECT ON SEQUENCE identity.profile_intake_id_seq TO yourtal_app;

ALTER TABLE identity.profile_intake ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON identity.profile_intake
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- DSAR: the intake log has no DELETE grant (it is evidence), so erasure runs here.
CREATE FUNCTION platform.erase_profile_subject(subject text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, identity
AS $$
DECLARE
  erased integer := 0;
  n integer;
BEGIN
  DELETE FROM identity.profile_attribute WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; erased := erased + n;
  DELETE FROM identity.profile_intake WHERE user_id = subject;
  GET DIAGNOSTICS n = ROW_COUNT; erased := erased + n;
  RETURN erased;
END;
$$;
REVOKE ALL ON FUNCTION platform.erase_profile_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_profile_subject(text) TO yourtal_app;

-- Studio targeting on the deeper profile: empty targets everyone, as districts do.
ALTER TABLE campaign.campaigns
  ADD COLUMN target_occupations jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(target_occupations) = 'array'),
  ADD COLUMN target_spend_categories jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(target_spend_categories) = 'array');

-- The uplift a session earns, frozen at its start like its terms version.
ALTER TABLE watch.session
  ADD COLUMN uplift_bps integer NOT NULL DEFAULT 0 CHECK (uplift_bps BETWEEN 0 AND 10000);

-- The seeded uplifts (owner 2026-12-07: L2 +10%, L3 +20%, L4 +30%), two-person
-- settings like every F12 value, changeable per region in the staff console.
INSERT INTO platform.region_setting (region, key, value, set_by, approved_by, effective_from) VALUES
  ('AU', 'profile_levels',
   '{"enabled": true, "upliftBps": {"2": 1000, "3": 2000, "4": 3000}, "minReach": 10}'::jsonb,
   'founder', 'owner-2026-12-07', now()),
  ('ID', 'profile_levels',
   '{"enabled": true, "upliftBps": {"2": 1000, "3": 2000, "4": 3000}, "minReach": 10}'::jsonb,
   'founder', 'owner-2026-12-07', now());
