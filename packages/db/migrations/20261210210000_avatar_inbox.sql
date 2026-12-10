-- WP4 (build plan 2026-12-09, section 4 WP4-T1): the avatar's inbox for texts and post, and a
-- record of the mail a business sends to an avatar. Add-only.
--
--   1. identity.avatar_inbox_item: one text or one piece of post that reached the avatar's demo
--      number or P.O. Box (or was written by a business or a handover). `simulated` is true for
--      every item while the contacts are demo: nothing was dialled or posted.
--   2. identity.avatar_message: one row per message a business sends to an avatar (OD-11:
--      transactional only). It is the record, and its unique day bucket is the limit of one message
--      per target per day. Email is delivered through the email boundary to the avatar's own mailbox;
--      text and post also become an inbox item.
-- Both tables carry region_wall and yourtal_app grants only. The DSAR `avatar` domain
-- (packages/db/src/dsar-avatar-handlers.ts) erases both, with or without an avatar row.

CREATE TABLE identity.avatar_inbox_item (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      text        NOT NULL CHECK (char_length(user_id) > 0),
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  channel      text        NOT NULL CHECK (channel IN ('text', 'post')),
  -- What the member sees as the sender: a business name, "YourTal", a number the demo tool chose.
  sender_label text        NOT NULL CHECK (char_length(sender_label) BETWEEN 1 AND 120),
  business_id  text,
  subject      text        NOT NULL DEFAULT '' CHECK (char_length(subject) <= 200),
  body         text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  simulated    boolean     NOT NULL,
  source       text        NOT NULL CHECK (source IN ('business', 'staff_tool', 'vendor', 'handover')),
  state        text        NOT NULL DEFAULT 'unread'
                           CHECK (state IN ('unread', 'read', 'forward_requested', 'discarded')),
  -- Makes a notice or a parcel item once-only (a replayed "marked sent" writes nothing twice).
  dedupe_key   text        CHECK (dedupe_key IS NULL OR char_length(dedupe_key) BETWEEN 1 AND 200),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX avatar_inbox_item_dedupe ON identity.avatar_inbox_item (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX avatar_inbox_item_user_idx ON identity.avatar_inbox_item (user_id, created_at DESC, id DESC)
  WHERE state <> 'discarded';

CREATE TABLE identity.avatar_message (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text        NOT NULL CHECK (char_length(business_id) > 0),
  -- The avatar's owner: kept so the record is erased with the account. Never returned to a business.
  user_id     text        NOT NULL CHECK (char_length(user_id) > 0),
  region      text        NOT NULL CHECK (region IN ('AU', 'ID')),
  target_kind text        NOT NULL CHECK (target_kind IN ('entry', 'claim', 'prize')),
  target_id   text        NOT NULL CHECK (char_length(target_id) BETWEEN 1 AND 80),
  channel     text        NOT NULL CHECK (channel IN ('email', 'text', 'post')),
  subject     text        NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  body        text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  sent_by     text,
  created_day date        NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- One message per target per day, so two clicks (or a retry) cannot send twice.
CREATE UNIQUE INDEX avatar_message_one_per_target_day
  ON identity.avatar_message (business_id, target_kind, target_id, created_day);
CREATE INDEX avatar_message_business_day_idx ON identity.avatar_message (business_id, created_day);
CREATE INDEX avatar_message_user_idx ON identity.avatar_message (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON identity.avatar_inbox_item TO yourtal_app;
GRANT SELECT, INSERT, DELETE ON identity.avatar_message TO yourtal_app;

ALTER TABLE identity.avatar_inbox_item ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON identity.avatar_inbox_item
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

ALTER TABLE identity.avatar_message ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON identity.avatar_message
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
