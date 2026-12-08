-- Owner 2026-12-08: YourTal is 18+ only. The audience 'teen' no longer exists in the
-- application, but the old CHECK constraints (20260925190000) still allow it, and we never edit
-- an old migration. So any stored 'teen' audience is relabelled 'adult' here, and the original
-- value is kept in a new nullable `legacy_audience` column for audit. Add-only: nothing is
-- dropped. The code never reads 'teen' back after this runs.
ALTER TABLE campaign.campaigns ADD COLUMN legacy_audience text;
ALTER TABLE store.listings     ADD COLUMN legacy_audience text;

UPDATE campaign.campaigns SET legacy_audience = audience, audience = 'adult' WHERE audience = 'teen';
UPDATE store.listings     SET legacy_audience = audience, audience = 'adult' WHERE audience = 'teen';
