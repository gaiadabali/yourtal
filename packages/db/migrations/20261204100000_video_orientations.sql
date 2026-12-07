-- Portrait, landscape and square video. Until now a square upload was stored as
-- '16:9' and every player box was 16:9. Adds the real picture size beside the
-- shape bucket (so 4:5 or 4:3 needs no further migration) and allows '1:1'.
--
-- Additive and idempotent: new columns are nullable (a row encoded before this
-- keeps NULL and the player falls back to its bucket), no backfill is needed
-- because every existing '16:9' / '9:16' value stays valid. Re-probing old
-- assets to find squares stored as '16:9' is optional and not done here.
-- Rollback: drop the four columns, restore the two-value CHECK (only safe while
-- no row holds '1:1').
ALTER TABLE campaign.campaigns
  ADD COLUMN IF NOT EXISTS video_width  integer CHECK (video_width  IS NULL OR video_width  > 0),
  ADD COLUMN IF NOT EXISTS video_height integer CHECK (video_height IS NULL OR video_height > 0);

ALTER TABLE campaign.campaigns DROP CONSTRAINT IF EXISTS campaigns_aspect_valid;
ALTER TABLE campaign.campaigns
  ADD CONSTRAINT campaigns_aspect_valid CHECK (aspect IN ('16:9', '9:16', '1:1'));

ALTER TABLE studio.media_assets
  ADD COLUMN IF NOT EXISTS width  integer CHECK (width  IS NULL OR width  > 0),
  ADD COLUMN IF NOT EXISTS height integer CHECK (height IS NULL OR height > 0);
