-- Avatar identity, first release: every member gets an avatar that businesses
-- deal with instead of them. A generated name (never typed by the member), and
-- slots for a phone number and a P.O. Box that a contact provider fills once one
-- is contracted. The email is the Spambank address and is read from
-- spambank.mailbox, not copied here. Add-only: one new table, nothing existing
-- is touched.
--
-- `name_key` is the name lower-cased without spaces and is unique across both
-- regions, so no two members ever share a name. A deleted account's row goes
-- (the avatar DSAR domain), but its name is retired for ever, never freed
-- (identity.avatar_retired_name, 20261205110000).
--
-- Regenerations: at most 3 in a rolling 24 hours, counted from
-- `regen_window_started_at`; the app enforces it and the CHECK backs it.
--
-- `contacts_provider` names who issued the phone and P.O. Box, so a deletion
-- releases them through the same provider. A simulated provider's demo values
-- are not unique (they reach nobody); a real provider's are.

CREATE TABLE identity.avatar (
  user_id                 text        PRIMARY KEY CHECK (char_length(user_id) > 0),
  region                  text        NOT NULL CHECK (region IN ('AU', 'ID')),
  name                    text        NOT NULL CHECK (name ~ '^[A-Z][a-z]{2,11} [A-Z][a-z]{2,11}( [1-9][0-9])?$'),
  name_key                text        NOT NULL UNIQUE,
  phone                   text        CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{6,14}$'),
  phone_ref               text        CHECK (phone_ref IS NULL OR char_length(phone_ref) BETWEEN 1 AND 200),
  po_box                  text        CHECK (po_box IS NULL OR char_length(po_box) BETWEEN 3 AND 200),
  po_box_ref              text        CHECK (po_box_ref IS NULL OR char_length(po_box_ref) BETWEEN 1 AND 200),
  contacts_provider       text        CHECK (contacts_provider IS NULL OR contacts_provider ~ '^[a-z][a-z0-9_-]{1,39}$'),
  regen_window_started_at timestamptz,
  regen_count             integer     NOT NULL DEFAULT 0 CHECK (regen_count BETWEEN 0 AND 3),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avatar_name_key_matches CHECK (name_key = lower(replace(name, ' ', ''))),
  CONSTRAINT avatar_phone_has_ref CHECK ((phone IS NULL) = (phone_ref IS NULL)),
  CONSTRAINT avatar_po_box_has_ref CHECK ((po_box IS NULL) = (po_box_ref IS NULL)),
  CONSTRAINT avatar_contacts_have_provider
    CHECK ((phone IS NULL AND po_box IS NULL) OR contacts_provider IS NOT NULL),
  CONSTRAINT avatar_regen_window
    CHECK ((regen_count = 0) = (regen_window_started_at IS NULL))
);

CREATE UNIQUE INDEX avatar_phone_unique
  ON identity.avatar (phone) WHERE phone IS NOT NULL AND contacts_provider <> 'simulated';
CREATE UNIQUE INDEX avatar_po_box_unique
  ON identity.avatar (po_box) WHERE po_box IS NOT NULL AND contacts_provider <> 'simulated';

-- The region wall (13.5.e), as on every other table with a region column.
ALTER TABLE identity.avatar ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON identity.avatar
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON identity.avatar TO yourtal_app;
