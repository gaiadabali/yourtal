-- Owner decisions 2026-12-04 (docs/16 R-1..R-4): campaigns ask 3-10 questions
-- (5 by default), pay each correct answer its share of the reward
-- (`per_question`), and let viewers retry for their best score, paying only
-- the difference. Additive: every existing row stays valid, and live
-- campaigns keep their frozen older terms (grandfathered) until an edit mints
-- a new terms version.

-- ---------------------------------------------------------------------------
-- 1. The `per_question` scoring rule, on the catalogue and the frozen terms
-- ---------------------------------------------------------------------------
ALTER TABLE campaign.campaigns DROP CONSTRAINT campaigns_scoring_rule_check;
ALTER TABLE campaign.campaigns ADD CONSTRAINT campaigns_scoring_rule_check
  CHECK (scoring_rule IN ('base_only', 'base_plus_accuracy_bonus', 'per_question'));
ALTER TABLE campaign.campaigns ADD CONSTRAINT campaigns_per_question_count CHECK (
  scoring_rule IS DISTINCT FROM 'per_question' OR question_count BETWEEN 3 AND 10
);

ALTER TABLE campaign.terms_version DROP CONSTRAINT terms_version_scoring_rule_check;
ALTER TABLE campaign.terms_version ADD CONSTRAINT terms_version_scoring_rule_check
  CHECK (scoring_rule IN ('base_only', 'base_plus_accuracy_bonus', 'per_question'));
-- Every new terms version is `per_question` (the app writes nothing else
-- now), so this is the "at least 3" rule for new terms without touching the
-- 0-2 counts frozen on older rows.
ALTER TABLE campaign.terms_version ADD CONSTRAINT terms_per_question_count CHECK (
  scoring_rule <> 'per_question' OR question_count BETWEEN 3 AND 10
);

-- ---------------------------------------------------------------------------
-- 2. Quiz attempts: attempt 1 is the in-content checkpoints, 2+ are retries
-- ---------------------------------------------------------------------------
CREATE TABLE watch.quiz_attempt (
  id                uuid        PRIMARY KEY,
  session_id        uuid        NOT NULL REFERENCES watch.session (id),
  user_id           uuid        NOT NULL,
  campaign_id       uuid        NOT NULL,
  terms_version     integer     NOT NULL,
  attempt_no        integer     NOT NULL CHECK (attempt_no >= 1),
  kind              text        NOT NULL CHECK (kind IN ('in_content', 'retry')),
  -- The questions a retry asked, in order. Scoring needs them and the app
  -- cannot read question_response back (INSERT only).
  question_ids      uuid[]      NOT NULL DEFAULT '{}',
  asked             integer     NOT NULL CHECK (asked >= 0),
  correct           integer     CHECK (correct >= 0 AND correct <= asked),
  started_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz,
  submitted_at      timestamptz,
  -- An open retry left to run out is closed as a score of 0.
  abandoned         boolean     NOT NULL DEFAULT false,
  -- What the ledger paid for this attempt (the first grant's share, or a top-up).
  paid_points       bigint      CHECK (paid_points >= 0),
  topup_state       text        CHECK (topup_state IN ('none', 'granted', 'refused')),
  topup_refusal     text,

  CONSTRAINT quiz_attempt_once UNIQUE (session_id, attempt_no),
  CONSTRAINT quiz_attempt_first_is_in_content CHECK ((attempt_no = 1) = (kind = 'in_content')),
  CONSTRAINT quiz_attempt_submitted_has_score CHECK (submitted_at IS NULL OR correct IS NOT NULL),
  CONSTRAINT quiz_attempt_retry_expires CHECK (kind = 'in_content' OR expires_at IS NOT NULL)
);
-- One open retry per session at a time: a second start waits for the first to finish.
CREATE UNIQUE INDEX quiz_attempt_one_open_retry
  ON watch.quiz_attempt (session_id) WHERE kind = 'retry' AND submitted_at IS NULL;
CREATE INDEX quiz_attempt_user_started_idx ON watch.quiz_attempt (user_id, started_at);
CREATE INDEX quiz_attempt_campaign_idx ON watch.quiz_attempt (campaign_id, attempt_no);

GRANT SELECT, INSERT, UPDATE ON watch.quiz_attempt TO yourtal_app;

-- The live retry reserve: the difference between the reward and what the best
-- score has paid, held on the campaign's allocation until the window ends.
ALTER TABLE watch.session ADD COLUMN retry_reserve_hold_id text;

-- Attempt 1 for every session already completed, so reports count first
-- attempts the same way before and after this migration.
INSERT INTO watch.quiz_attempt
  (id, session_id, user_id, campaign_id, terms_version, attempt_no, kind,
   asked, correct, started_at, submitted_at, topup_state)
SELECT gen_random_uuid(), s.id, s.user_id, s.campaign_id, s.terms_version, 1, 'in_content',
       s.questions_asked, LEAST(s.questions_correct, s.questions_asked), s.started_at,
       s.completed_at, 'none'
  FROM watch.session s
 WHERE s.state = 'completed';

-- ---------------------------------------------------------------------------
-- 3. Responses carry their attempt and position
-- ---------------------------------------------------------------------------
-- In-content answers keep attempt_id NULL and the old once-per-session rule;
-- a retry may ask a question the viewer has seen before, once per attempt.
-- Partial indexes rather than a backfill: no rewrite of a populated table.
ALTER TABLE campaign.question_response
  ADD COLUMN attempt_id uuid REFERENCES watch.quiz_attempt (id),
  ADD COLUMN position   integer CHECK (position >= 0);
ALTER TABLE campaign.question_response DROP CONSTRAINT question_answered_once_per_session;
CREATE UNIQUE INDEX question_answered_once_per_session
  ON campaign.question_response (session_id, question_id) WHERE attempt_id IS NULL;
CREATE UNIQUE INDEX question_answered_once_per_attempt
  ON campaign.question_response (attempt_id, question_id) WHERE attempt_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Aggregates a business report may read (never per-user)
-- ---------------------------------------------------------------------------
-- Retries are counted apart from times_asked/times_correct, which stay
-- first-attempt only: the leak detector and the brand headline read those.
ALTER TABLE campaign.question
  ADD COLUMN retry_asked   bigint NOT NULL DEFAULT 0 CHECK (retry_asked >= 0),
  ADD COLUMN retry_correct bigint NOT NULL DEFAULT 0 CHECK (retry_correct >= 0),
  ADD CONSTRAINT question_retry_correct_within_asked CHECK (retry_correct <= retry_asked);

-- The first-attempt funnel per question position: reached (issued),
-- attempted (an answer arrived in time), correct, time to answer.
CREATE TABLE campaign.question_position_stat (
  campaign_id    uuid    NOT NULL REFERENCES campaign.campaigns (id) ON DELETE CASCADE,
  position       integer NOT NULL CHECK (position >= 0),
  reached        bigint  NOT NULL DEFAULT 0 CHECK (reached >= 0),
  attempted      bigint  NOT NULL DEFAULT 0 CHECK (attempted >= 0),
  correct        bigint  NOT NULL DEFAULT 0 CHECK (correct >= 0),
  timed_out      bigint  NOT NULL DEFAULT 0 CHECK (timed_out >= 0),
  latency_ms_sum bigint  NOT NULL DEFAULT 0 CHECK (latency_ms_sum >= 0),
  PRIMARY KEY (campaign_id, position),
  CONSTRAINT question_position_correct_within_attempted CHECK (correct <= attempted)
);
GRANT SELECT, INSERT, UPDATE ON campaign.question_position_stat TO yourtal_app;

-- "Reached question N" needs when a checkpoint was first shown.
ALTER TABLE watch.checkpoint_issue ADD COLUMN issued_at timestamptz NOT NULL DEFAULT now();

-- ---------------------------------------------------------------------------
-- 5. The per-viewer running total, in the value zone
-- ---------------------------------------------------------------------------
-- One row per viewer per campaign, written with the first `per_question`
-- grant and moved only by a top-up, under a row lock in the grant's own
-- transaction. paid_points can never pass max_points (R), so no sequence of
-- retries can pay more than the reward. No backfill: no `per_question` grant
-- exists before this migration, and older grants are not eligible for top-ups.
CREATE TABLE ledger.campaign_earning (
  user_id       text        NOT NULL,
  campaign_id   uuid        NOT NULL,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  terms_version integer     NOT NULL CHECK (terms_version >= 1),
  -- The earning session the first grant paid; retries must belong to it.
  session_id    text        NOT NULL,
  question_count integer    NOT NULL CHECK (question_count BETWEEN 1 AND 20),
  max_points    bigint      NOT NULL CHECK (max_points >= 0),
  paid_points   bigint      NOT NULL CHECK (paid_points >= 0),
  best_correct  integer     NOT NULL CHECK (best_correct >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, campaign_id),
  CONSTRAINT campaign_earning_within_max CHECK (paid_points <= max_points),
  CONSTRAINT campaign_earning_best_within_count CHECK (best_correct <= question_count)
);
GRANT SELECT, INSERT, UPDATE ON ledger.campaign_earning TO yourtal_ledger;
REVOKE DELETE ON ledger.campaign_earning FROM yourtal_ledger;

ALTER TABLE ledger.campaign_earning ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON ledger.campaign_earning
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- A top-up is its own action (`watch_score_topup`) keyed by the attempt id,
-- so grant_external_ref_once makes each attempt payable once and the
-- one-reward-per-campaign index on `watch_completed` stays untouched.

-- The fake ledger's mirror of the running total (LEDGER_MODE=fake).
CREATE TABLE platform.ledger_fake_campaign_earning (
  user_id       uuid        NOT NULL,
  campaign_id   uuid        NOT NULL,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  terms_version integer     NOT NULL,
  session_id    text        NOT NULL,
  question_count integer    NOT NULL CHECK (question_count BETWEEN 1 AND 20),
  max_points    bigint      NOT NULL CHECK (max_points >= 0),
  paid_points   bigint      NOT NULL CHECK (paid_points >= 0),
  best_correct  integer     NOT NULL CHECK (best_correct >= 0),
  PRIMARY KEY (user_id, campaign_id),
  CONSTRAINT ledger_fake_campaign_earning_within_max CHECK (paid_points <= max_points)
);
GRANT SELECT, INSERT, UPDATE ON platform.ledger_fake_campaign_earning TO yourtal_app;
ALTER TABLE platform.ledger_fake_campaign_earning ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON platform.ledger_fake_campaign_earning
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- ---------------------------------------------------------------------------
-- 6. The retry controls, as two-person-approved region settings (F12)
-- ---------------------------------------------------------------------------
INSERT INTO platform.region_setting (region, key, value, set_by, approved_by, effective_from) VALUES
  ('AU', 'quiz_retry_policy',
   '{"enabled": true, "retryWindowHours": 168, "cooldownSeconds": [0, 0, 30, 120, 600], "dailyRetryCap": 30, "rewatchAfterFailedRetries": 3}'::jsonb,
   'founder', 'owner-2026-12-04', now()),
  ('ID', 'quiz_retry_policy',
   '{"enabled": true, "retryWindowHours": 168, "cooldownSeconds": [0, 0, 30, 120, 600], "dailyRetryCap": 30, "rewatchAfterFailedRetries": 3}'::jsonb,
   'founder', 'owner-2026-12-04', now());

-- ---------------------------------------------------------------------------
-- 7. DSAR: a subject's attempts go with their sessions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION platform.erase_watch_subject(subject text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, watch, campaign
AS $$
DECLARE
  subject_id uuid;
  total integer := 0;
  n integer;
BEGIN
  IF subject IS NULL OR length(subject) = 0 THEN
    RAISE EXCEPTION 'watch: a subject is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  BEGIN
    subject_id := subject::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN 0;
  END;

  DELETE FROM campaign.question_response
   WHERE session_id IN (SELECT id FROM watch.session WHERE user_id = subject_id);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM watch.quiz_attempt
   WHERE session_id IN (SELECT id FROM watch.session WHERE user_id = subject_id);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM watch.checkpoint_nonce
   WHERE session_id IN (SELECT id FROM watch.session WHERE user_id = subject_id);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM watch.checkpoint_issue
   WHERE session_id IN (SELECT id FROM watch.session WHERE user_id = subject_id);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM watch.coverage
   WHERE session_id IN (SELECT id FROM watch.session WHERE user_id = subject_id);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM watch.session WHERE user_id = subject_id;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION platform.erase_watch_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.erase_watch_subject(text) TO yourtal_app;
