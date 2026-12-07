-- docs/16 AA: the discount library's purchase-intent search ("running shoes") ranks coupons by
-- full-text match first and trigram similarity second, so a typo ("runing shoos") still finds
-- them. pg_trgm ships with Postgres (contrib) and is a trusted extension. Add-only.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE INDEX listings_title_trgm_idx ON store.listings
  USING GIN (lower(title || ' ' || category) public.gin_trgm_ops);
