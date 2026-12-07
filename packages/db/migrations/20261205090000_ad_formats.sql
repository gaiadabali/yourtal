-- Owner requirement 2026-12-05 (docs/16 Y): a campaign's creative is a video
-- (any shape, including Shorts), an image or an audio clip. Additive: every
-- existing row becomes ad_format = 'video' and keeps satisfying the CHECKs.
--
-- Image and audio campaigns have no HLS stream and no teaser, so the
-- "media required past draft" CHECK is rewritten per format. alt_text (image)
-- and transcript (audio) are required before review: the accessible text is
-- part of the creative, not an option.
-- Rollback: drop the added columns and restore the previous CHECK (only safe
-- while no image/audio campaign exists).

-- ---------------------------------------------------------------------------
-- 1. campaign.campaigns
-- ---------------------------------------------------------------------------
ALTER TABLE campaign.campaigns
  ADD COLUMN IF NOT EXISTS ad_format    text NOT NULL DEFAULT 'video',
  -- The image (display copy) or the audio file; NULL for video.
  ADD COLUMN IF NOT EXISTS media_url    text,
  ADD COLUMN IF NOT EXISTS alt_text     text,
  ADD COLUMN IF NOT EXISTS transcript   text,
  ADD COLUMN IF NOT EXISTS image_width  integer,
  ADD COLUMN IF NOT EXISTS image_height integer;

ALTER TABLE campaign.campaigns
  ADD CONSTRAINT campaigns_ad_format_valid CHECK (ad_format IN ('video', 'image', 'audio')),
  ADD CONSTRAINT campaigns_alt_text_len CHECK (alt_text IS NULL OR char_length(alt_text) <= 250),
  ADD CONSTRAINT campaigns_transcript_len CHECK (transcript IS NULL OR char_length(transcript) <= 20000),
  ADD CONSTRAINT campaigns_image_size_positive CHECK (
    (image_width IS NULL OR image_width > 0) AND (image_height IS NULL OR image_height > 0)
  );

ALTER TABLE campaign.campaigns DROP CONSTRAINT campaigns_media_required_past_draft;
ALTER TABLE campaign.campaigns ADD CONSTRAINT campaigns_media_required_past_draft CHECK (
  lifecycle_state = 'draft' OR (
    poster_url        IS NOT NULL AND
    estimated_bytes   IS NOT NULL AND
    estimated_data_mb IS NOT NULL AND
    (
      (ad_format = 'video' AND teaser_url IS NOT NULL AND hls_url IS NOT NULL AND aspect IS NOT NULL)
      OR (ad_format = 'image' AND media_url IS NOT NULL AND aspect IS NOT NULL
          AND btrim(coalesce(alt_text, '')) <> '')
      OR (ad_format = 'audio' AND media_url IS NOT NULL
          AND btrim(coalesce(transcript, '')) <> '')
    )
  )
);

-- ---------------------------------------------------------------------------
-- 2. studio.media_assets
-- ---------------------------------------------------------------------------
ALTER TABLE studio.media_assets
  ADD COLUMN IF NOT EXISTS format       text NOT NULL DEFAULT 'video',
  ADD COLUMN IF NOT EXISTS media_url    text,
  ADD COLUMN IF NOT EXISTS image_width  integer,
  ADD COLUMN IF NOT EXISTS image_height integer;

ALTER TABLE studio.media_assets
  ADD CONSTRAINT media_assets_format_valid CHECK (format IN ('video', 'image', 'audio'));

ALTER TABLE studio.media_assets DROP CONSTRAINT media_assets_ready_has_renditions;
ALTER TABLE studio.media_assets ADD CONSTRAINT media_assets_ready_has_renditions CHECK (
  status <> 'ready' OR (
    poster_url IS NOT NULL AND (
      (format = 'video' AND teaser_url IS NOT NULL AND hls_url IS NOT NULL)
      OR (format <> 'video' AND media_url IS NOT NULL)
    )
  )
);
