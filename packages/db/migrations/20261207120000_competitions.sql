-- Owner requirement 2026-12-05/07 (docs/16 AA): competitions a business runs, entered with the
-- member's avatar, drawn by the business and audited by GOD. Add-only: a new `competition` schema.
--
-- Permits: a chance draw needs a state permit in AU (NSW, ACT, SA, NT issue them per promotion)
-- and has no standing permit in ID. `prizeDrawsEnabled` stays false in packages/jurisdiction;
-- production runs a competition only when an admin has recorded a granted permit for THAT
-- business and jurisdiction here. Outside production the API may run competitions in a clearly
-- named staging simulation (`mode = 'staging_simulation'`), refused on APP_ENV=production.
--
-- What a business sees of an entry is the avatar snapshot (name, Spambank address, and phone /
-- P.O. Box only when really issued): never the person's own details.
CREATE SCHEMA IF NOT EXISTS competition;
REVOKE ALL ON SCHEMA competition FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 1. Per-business permits, set by an admin
-- ---------------------------------------------------------------------------
CREATE TABLE competition.business_permit (
  business_id   uuid        NOT NULL REFERENCES business.business_accounts (id) ON DELETE CASCADE,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  -- An AU state or territory, or 'ID' for Indonesia.
  jurisdiction  text        NOT NULL CHECK (jurisdiction IN ('NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT', 'ID')),
  status        text        NOT NULL CHECK (status IN ('granted', 'revoked')),
  permit_ref    text        CHECK (length(permit_ref) BETWEEN 1 AND 80),
  set_by        text        NOT NULL,
  set_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, jurisdiction),
  CONSTRAINT business_permit_jurisdiction_in_region CHECK ((region = 'ID') = (jurisdiction = 'ID')),
  CONSTRAINT business_permit_granted_has_ref CHECK (status <> 'granted' OR permit_ref IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- 2. Competitions
-- ---------------------------------------------------------------------------
CREATE TABLE competition.competition (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid        NOT NULL REFERENCES business.business_accounts (id) ON DELETE CASCADE,
  region             text        NOT NULL CHECK (region IN ('AU', 'ID')),
  jurisdiction       text        NOT NULL CHECK (jurisdiction IN ('NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT', 'ID')),
  mode               text        NOT NULL CHECK (mode IN ('staging_simulation', 'permitted')),
  title              text        NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  prize_title        text        NOT NULL CHECK (length(prize_title) BETWEEN 1 AND 80),
  prize_description  text        NOT NULL DEFAULT '' CHECK (length(prize_description) <= 500),
  prize_valid_days   integer     NOT NULL DEFAULT 30 CHECK (prize_valid_days BETWEEN 1 AND 365),
  terms              text        NOT NULL CHECK (length(terms) BETWEEN 20 AND 5000),
  opens_at           timestamptz NOT NULL,
  closes_at          timestamptz NOT NULL,
  state              text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'drawn', 'cancelled')),
  -- Commit-reveal: the sha256 of the seed is fixed (and shown to entrants) at creation; the seed
  -- itself is read only by the draw and published with the result.
  seed_commitment    text        NOT NULL CHECK (seed_commitment ~ '^[0-9a-f]{64}$'),
  seed_secret        text        NOT NULL CHECK (seed_secret ~ '^[0-9a-f]{64}$'),
  created_by         text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competition_closes_after_opens CHECK (closes_at > opens_at),
  CONSTRAINT competition_runs_at_most_a_year CHECK (closes_at - opens_at <= interval '366 days'),
  CONSTRAINT competition_jurisdiction_in_region CHECK ((region = 'ID') = (jurisdiction = 'ID'))
);
CREATE INDEX competition_open_idx ON competition.competition (region, state, closes_at);
CREATE INDEX competition_business_idx ON competition.competition (business_id, created_at DESC);

-- One entry per member per competition (the UNIQUE is the rule, not the app).
CREATE TABLE competition.entry (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id  uuid        NOT NULL REFERENCES competition.competition (id) ON DELETE CASCADE,
  region          text        NOT NULL CHECK (region IN ('AU', 'ID')),
  user_id         text        NOT NULL,
  -- The business-facing avatar snapshot (businessFacingMemberSchema).
  avatar_name     text        NOT NULL CHECK (length(avatar_name) BETWEEN 3 AND 40),
  avatar_email    text,
  avatar_phone    text,
  avatar_po_box   text,
  entered_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, user_id)
);
CREATE INDEX entry_user_idx ON competition.entry (user_id, entered_at DESC);

CREATE TABLE competition.draw (
  competition_id   uuid        PRIMARY KEY REFERENCES competition.competition (id) ON DELETE CASCADE,
  region           text        NOT NULL CHECK (region IN ('AU', 'ID')),
  algorithm        text        NOT NULL,
  seed             text        NOT NULL CHECK (seed ~ '^[0-9a-f]{64}$'),
  entries_digest   text        NOT NULL CHECK (entries_digest ~ '^[0-9a-f]{64}$'),
  entry_count      integer     NOT NULL CHECK (entry_count >= 0),
  winner_index     integer     CHECK (winner_index >= 0),
  -- No FK: an erased winner keeps the audit row (index and digest prove the draw).
  winner_entry_id  uuid,
  drawn_by         text        NOT NULL,
  drawn_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT draw_winner_needs_entries CHECK ((entry_count = 0) = (winner_index IS NULL)),
  CONSTRAINT draw_winner_in_range CHECK (winner_index IS NULL OR winner_index < entry_count)
);

-- Everything that happened, for GOD's audit. Insert-only for the app.
CREATE TABLE competition.audit (
  id              bigserial   PRIMARY KEY,
  competition_id  uuid        NOT NULL REFERENCES competition.competition (id) ON DELETE CASCADE,
  region          text        NOT NULL CHECK (region IN ('AU', 'ID')),
  action          text        NOT NULL CHECK (action IN ('created', 'entered', 'drawn', 'winner_notified', 'prize_issued', 'cancelled')),
  actor_kind      text        NOT NULL CHECK (actor_kind IN ('business_user', 'member', 'system', 'staff')),
  actor_ref       text        NOT NULL,
  detail          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_competition_idx ON competition.audit (competition_id, id);

-- ---------------------------------------------------------------------------
-- 3. Grants and the region wall
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA competition TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON competition.business_permit TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON competition.competition TO yourtal_app;
GRANT SELECT, INSERT ON competition.entry TO yourtal_app;
GRANT SELECT, INSERT ON competition.draw TO yourtal_app;
GRANT SELECT, INSERT ON competition.audit TO yourtal_app;
GRANT USAGE, SELECT ON SEQUENCE competition.audit_id_seq TO yourtal_app;

ALTER TABLE competition.business_permit ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON competition.business_permit
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE competition.competition ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON competition.competition
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE competition.entry ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON competition.entry
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE competition.draw ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON competition.draw
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE competition.audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON competition.audit
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
