-- Owner decision 2026-12-05: an avatar name that was ever given out is retired
-- for ever, like a Spambank address. This replaces "the name is freed" in
-- 20261204120000_identity_avatar.sql: a regenerated name and the name of a
-- deleted account both go here. Add-only: one new table and one trigger.
--
-- Only the name's key and when it was retired: no user id and no region, so
-- the table holds nothing about a person and needs no region wall.

CREATE TABLE identity.avatar_retired_name (
  name_key   text        PRIMARY KEY CHECK (name_key ~ '^[a-z]{6,24}([1-9][0-9])?$'),
  retired_at timestamptz NOT NULL DEFAULT now()
);

-- Backstop for the app's own check: no avatar can take a retired name, whatever
-- code writes it. Raised as a unique violation so the app's retry-on-taken
-- path handles it.
CREATE FUNCTION identity.avatar_refuse_retired_name() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, identity
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM identity.avatar_retired_name r WHERE r.name_key = NEW.name_key) THEN
    RAISE EXCEPTION 'avatar: the name % is retired and is never given out again', NEW.name_key
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'avatar_name_key_retired';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER avatar_name_not_retired
  BEFORE INSERT OR UPDATE OF name_key ON identity.avatar
  FOR EACH ROW EXECUTE FUNCTION identity.avatar_refuse_retired_name();

-- Insert-only for the app: a retired name is never un-retired.
GRANT SELECT, INSERT ON identity.avatar_retired_name TO yourtal_app;
