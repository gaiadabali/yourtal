-- WP5 (build plan 2026-12-09, section 3.10 and 3.15). Add-only, DDL only.
--
-- 1. A basket `competition_entry` line names the competition it enters. Nullable: lines saved
--    before this migration keep NULL and their old holdings are left alone.
-- 2. A competition says who runs it: the business (default, today's behaviour) or GOD's house
--    draw. Every existing row stays 'business'.
-- 3. A broadcast-response code batch says whether it was said on TV or on radio, so reports can
--    split the channel. Nullable: older batches have no medium.
-- Region tables already carry region_wall and the grants these columns need.

ALTER TABLE reward.basket_line
  ADD COLUMN competition_id uuid REFERENCES competition.competition (id) ON DELETE SET NULL;
CREATE INDEX basket_line_competition_idx ON reward.basket_line (competition_id)
  WHERE competition_id IS NOT NULL;

ALTER TABLE competition.competition
  ADD COLUMN promoter text NOT NULL DEFAULT 'business'
    CHECK (promoter IN ('business', 'god'));

ALTER TABLE campaign.participation_code_batch
  ADD COLUMN medium text CHECK (medium IN ('tv', 'radio'));
