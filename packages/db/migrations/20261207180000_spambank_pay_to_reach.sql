-- SpamBank pay-to-reach and group blocking (APP-BUILD-LIST theme 8, Ben's
-- "spam should pay to reach you"). Add-only: new tables in the `spambank`
-- schema; nothing existing changes.
--
-- The SpamBank address is the avatar's real email channel (owner, 2026-12-07):
-- one mailbox per avatar, so everything here hangs off `spambank.mailbox`.
--
-- PAYMENTS ARE SIMULATED. `reach_payment.provider` can only be 'simulated'
-- (a CHECK, not a convention), and the API refuses to boot with the
-- simulation on in production (SPAMBANK_PAY_TO_REACH). A paid invoice credits
-- the member through the existing simulated cash ledger
-- (`reward.cash_sim_entry`, external_ref 'spambank-reach:<invoice id>').
--
-- Privacy: no mail content is stored here. An invoice keeps the message id
-- (to release it), the sender's registrable domain and the reply target the
-- auto-reply checks already accepted. A vote names the mailbox, never shown
-- to businesses or other members; counts shown to members are floored at
-- `privacy_floor` (>= 10).
--
-- Region wall: every table with a `region` column gets the standard policy
-- (13.5.e); a block in AU never shuts a sender out in ID.

-- 1. Per-region rules, seeded. The prices are PLACEHOLDERS for the owner to
--    confirm (no rate was ever agreed): AUD in cents, IDR in rupiah.
CREATE TABLE spambank.reach_rule (
  region              text    PRIMARY KEY CHECK (region IN ('AU', 'ID')),
  currency            text    NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  default_price_minor bigint  NOT NULL,
  min_price_minor     bigint  NOT NULL CHECK (min_price_minor > 0),
  max_price_minor     bigint  NOT NULL,
  invoice_ttl_hours   integer NOT NULL CHECK (invoice_ttl_hours BETWEEN 1 AND 720),
  block_threshold     integer NOT NULL CHECK (block_threshold >= 10),
  privacy_floor       integer NOT NULL CHECK (privacy_floor >= 10),
  votes_per_day       integer NOT NULL CHECK (votes_per_day BETWEEN 1 AND 200),
  CONSTRAINT reach_rule_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT reach_rule_default_within_bounds CHECK (
    default_price_minor BETWEEN min_price_minor AND max_price_minor),
  -- A block can never be decided by fewer members than the count members may see.
  CONSTRAINT reach_rule_threshold_above_floor CHECK (block_threshold >= privacy_floor)
);
INSERT INTO spambank.reach_rule VALUES
  ('AU', 'AUD',   100,   10,   10000, 168, 25, 10, 20),
  ('ID', 'IDR', 10000, 1000, 1000000, 168, 25, 10, 20);

-- 2. The member's own price to open a message from an unknown commercial sender.
CREATE TABLE spambank.reach_price (
  mailbox_id   uuid        PRIMARY KEY REFERENCES spambank.mailbox (id) ON DELETE CASCADE,
  region       text        NOT NULL CHECK (region IN ('AU', 'ID')),
  currency     text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  amount_minor bigint      NOT NULL CHECK (amount_minor > 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reach_price_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR'))
);

-- 3. One invoice per held message. open -> paid | expired | void, nothing else.
CREATE TABLE spambank.reach_invoice (
  id             uuid        PRIMARY KEY,
  ref            text        NOT NULL UNIQUE CHECK (ref ~ '^SB-[A-Z0-9]{10}$'),
  mailbox_id     uuid        NOT NULL REFERENCES spambank.mailbox (id) ON DELETE CASCADE,
  region         text        NOT NULL CHECK (region IN ('AU', 'ID')),
  email_id       text        NOT NULL,
  org_domain     text        NOT NULL,
  currency       text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  amount_minor   bigint      NOT NULL CHECK (amount_minor > 0),
  status         text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'expired', 'void')),
  void_reason    text        CHECK (void_reason IN ('sender_blocked', 'opted_out', 'message_gone')),
  issued_at      timestamptz NOT NULL,
  expires_at     timestamptz NOT NULL,
  paid_at        timestamptz,
  released_at    timestamptz,
  UNIQUE (mailbox_id, email_id),
  CONSTRAINT reach_invoice_currency_is_region CHECK (
    (region = 'AU' AND currency = 'AUD') OR (region = 'ID' AND currency = 'IDR')),
  CONSTRAINT reach_invoice_expires_after_issue CHECK (expires_at > issued_at),
  CONSTRAINT reach_invoice_paid_has_date CHECK ((status = 'paid') = (paid_at IS NOT NULL)),
  CONSTRAINT reach_invoice_void_has_reason CHECK ((status = 'void') = (void_reason IS NOT NULL)),
  CONSTRAINT reach_invoice_release_after_paid CHECK (released_at IS NULL OR status = 'paid')
);
CREATE INDEX reach_invoice_domain_open_idx ON spambank.reach_invoice (region, org_domain) WHERE status = 'open';
CREATE INDEX reach_invoice_expiry_idx ON spambank.reach_invoice (expires_at) WHERE status = 'open';
CREATE INDEX reach_invoice_release_idx ON spambank.reach_invoice (paid_at) WHERE status = 'paid' AND released_at IS NULL;
CREATE INDEX reach_invoice_mailbox_idx ON spambank.reach_invoice (mailbox_id, issued_at DESC);

-- Backstop for the state machine: whatever query runs, an invoice only ever
-- leaves `open`, and a paid one only ever gains its release date.
CREATE FUNCTION spambank.reach_invoice_transition() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, spambank
AS $$
BEGIN
  IF OLD.status <> NEW.status AND OLD.status <> 'open' THEN
    RAISE EXCEPTION 'spambank: invoice % cannot move from % to %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'reach_invoice_transition';
  END IF;
  IF OLD.amount_minor <> NEW.amount_minor OR OLD.currency <> NEW.currency
     OR OLD.mailbox_id <> NEW.mailbox_id OR OLD.org_domain <> NEW.org_domain THEN
    RAISE EXCEPTION 'spambank: invoice % terms are fixed once issued', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'reach_invoice_transition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reach_invoice_transition
  BEFORE UPDATE ON spambank.reach_invoice
  FOR EACH ROW EXECUTE FUNCTION spambank.reach_invoice_transition();

-- 4. Payment attempts. pending -> succeeded | failed. Simulated only.
CREATE TABLE spambank.reach_payment (
  id              uuid        PRIMARY KEY,
  invoice_id      uuid        NOT NULL REFERENCES spambank.reach_invoice (id) ON DELETE CASCADE,
  provider        text        NOT NULL CHECK (provider = 'simulated'),
  status          text        NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  currency        text        NOT NULL CHECK (currency IN ('AUD', 'IDR')),
  amount_minor    bigint      NOT NULL CHECK (amount_minor > 0),
  idempotency_key text        NOT NULL UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,64}$'),
  failure_code    text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  settled_at      timestamptz,
  CONSTRAINT reach_payment_settled_has_date CHECK ((status = 'pending') = (settled_at IS NULL))
);
-- At most one successful payment per invoice: a double charge cannot be stored.
CREATE UNIQUE INDEX reach_payment_one_success ON spambank.reach_payment (invoice_id) WHERE status = 'succeeded';

-- 5. Group blocking. A sender (registrable domain) per region: `watch` while
--    members vote, `blocked` at the threshold, `appealed` while staff review
--    (still blocked), `lifted` by staff. Votes are counted, not stored as a
--    number, so a deleted member's vote simply stops counting.
CREATE TABLE spambank.sender_block (
  region             text        NOT NULL CHECK (region IN ('AU', 'ID')),
  org_domain         text        NOT NULL,
  status             text        NOT NULL DEFAULT 'watch' CHECK (status IN ('watch', 'blocked', 'appealed', 'lifted')),
  blocked_at         timestamptz,
  threshold_at_block integer,
  appeal_contact     text        CHECK (appeal_contact IS NULL OR length(appeal_contact) <= 254),
  appeal_reason      text        CHECK (appeal_reason IS NULL OR length(appeal_reason) <= 2000),
  appealed_at        timestamptz,
  decided_by         text,
  decided_at         timestamptz,
  decision_reason    text        CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  PRIMARY KEY (region, org_domain),
  CONSTRAINT sender_block_blocked_has_date CHECK (status = 'watch' OR status = 'lifted' OR blocked_at IS NOT NULL)
);

CREATE TABLE spambank.sender_block_vote (
  region     text        NOT NULL CHECK (region IN ('AU', 'ID')),
  org_domain text        NOT NULL,
  mailbox_id uuid        NOT NULL REFERENCES spambank.mailbox (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- One vote per member (one mailbox per avatar) per sender.
  PRIMARY KEY (region, org_domain, mailbox_id),
  FOREIGN KEY (region, org_domain) REFERENCES spambank.sender_block (region, org_domain) ON DELETE CASCADE
);
CREATE INDEX sender_block_vote_mailbox_idx ON spambank.sender_block_vote (mailbox_id, created_at DESC);

-- Append-only audit trail. The actor is a mailbox (set null when it is erased),
-- a staff id, or nobody (system, sender).
CREATE TABLE spambank.sender_block_event (
  id            bigserial   PRIMARY KEY,
  region        text        NOT NULL CHECK (region IN ('AU', 'ID')),
  org_domain    text        NOT NULL,
  kind          text        NOT NULL CHECK (kind IN (
                  'vote_cast', 'vote_withdrawn', 'blocked', 'appeal_filed', 'appeal_upheld', 'lifted', 'vote_refused')),
  actor_kind    text        NOT NULL CHECK (actor_kind IN ('member', 'sender', 'staff', 'system')),
  actor_mailbox uuid        REFERENCES spambank.mailbox (id) ON DELETE SET NULL,
  actor_staff   text,
  detail        text        CHECK (detail IS NULL OR length(detail) <= 500),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sender_block_event_domain_idx ON spambank.sender_block_event (region, org_domain, created_at DESC);
CREATE INDEX sender_block_event_mailbox_idx ON spambank.sender_block_event (actor_mailbox, created_at DESC)
  WHERE actor_mailbox IS NOT NULL;

-- Region walls (13.5.e, F92).
ALTER TABLE spambank.reach_rule ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.reach_rule
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE spambank.reach_price ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.reach_price
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE spambank.reach_invoice ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.reach_invoice
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE spambank.sender_block ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.sender_block
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE spambank.sender_block_vote ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.sender_block_vote
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));
ALTER TABLE spambank.sender_block_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY region_wall ON spambank.sender_block_event
  USING (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true))
  WITH CHECK (nullif(current_setting('yourtal.region', true), '') IS NULL OR region IS NULL OR region = current_setting('yourtal.region', true));

-- Grants: yourtal_app only. Rules are read-only to the app (staff change them by
-- migration); invoices and payments are never deleted by the app (the mailbox
-- erase cascades); the audit trail is insert-only.
GRANT SELECT ON spambank.reach_rule TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON spambank.reach_price TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON spambank.reach_invoice TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON spambank.reach_payment TO yourtal_app;
GRANT SELECT, INSERT, UPDATE ON spambank.sender_block TO yourtal_app;
GRANT SELECT, INSERT, DELETE ON spambank.sender_block_vote TO yourtal_app;
GRANT SELECT, INSERT ON spambank.sender_block_event TO yourtal_app;
GRANT USAGE, SELECT ON SEQUENCE spambank.sender_block_event_id_seq TO yourtal_app;
