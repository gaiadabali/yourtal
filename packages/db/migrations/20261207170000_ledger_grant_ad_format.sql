-- docs/16 AA7: a campaign grant records the ad's format (video, short,
-- image or audio) so a business is billed per format from the ledger itself.
-- Nullable: grants before this column, and every non-campaign grant, have none.
ALTER TABLE ledger.grant
  ADD COLUMN ad_format text
    CONSTRAINT grant_ad_format_known CHECK (ad_format IS NULL OR ad_format IN ('video', 'short', 'image', 'audio'));
