# Go-live runbook: the "unbuilt-16" release

Status: prepared 2026-12-10 on `chore/unbuilt-16-release`. Nothing in this document has been run on Helios.
The owner says go; the lead then follows this runbook top to bottom.

What ships: one merge of `release/unbuilt-16` into `main`. It carries WP1 (#151), WP5 (#150, #152),
WP3 (#153), WP2 (#154) and WP4 (#155). Every new capability sits behind a switch that is **off** by default
(see section 5). The only changes members see with all switches at their defaults are the ones in section 7.

## 1. Preconditions

- [ ] The owner has said go, in writing, in the ticket.
- [ ] `main` has not moved since this prep, or `git merge origin/main` into `release/unbuilt-16` has been
      re-run and the verification in section 9 repeated for what the merge touched.
      (When this was prepared, `origin/main` was `009dcf0b` and already inside the branch: the merge was a no-op.)
- [ ] CI is green on the release PR (`release/unbuilt-16` into `main`): quality, integration, contracts, go,
      authz, perf-budget. A cached or assumed pass does not count (`release.yml` re-runs the gate itself).
- [ ] No other release or manual migration is in flight (`gaiada-poll-production` idle, nobody editing `app.env`).
- [ ] Disk: at least 5 GB free on Helios `/opt` (`df -h /opt`). A full dump is about 30 MB today.
- [ ] You can `ssh helios` as root. Do all of section 3 and 4 in one shell session.
- [ ] Migration directory ready: the five files below, exactly as on the merge commit
      (`git show <merge-sha>:packages/db/migrations/...`). Do not hand-edit them: Atlas checks `atlas.sum`.

The migrations in this release, in apply order (the live database is at `20261208100000_adults_only`):

| #   | Migration                                              | Adds                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `20261209170000_wp5_competition_links`                 | `reward.basket_line.competition_id`, `competition.competition.promoter`, `campaign.participation_code_batch.medium`                                                                                                         |
| 2   | `20261210090000_reward_cash_out_and_terms`             | `reward.member_payout_account`, `reward.cash_payout`, `reward.terms_acceptance`; `platform.erase_reward_subject` rewritten                                                                                                  |
| 3   | `20261210110000_reward_handovers_loyalty`              | handover columns on `reward.basket_line` and `competition.competition`; `reward.holding_pickup`, `holding_claim`, `loyalty_programme`, `loyalty_account`, `loyalty_credit`; `platform.erase_reward_subject` rewritten again |
| 4   | `20261210200000_reward_outlets_uplift_settlement_swap` | uplift columns on `reward.campaign_basket`, `reward.outlet_settlement`, `reward.trade_counter`, swap columns on `reward.trade_offer`; four CHECK constraints and one unique index replaced                                  |
| 5   | `20261210210000_avatar_inbox`                          | `identity.avatar_inbox_item`, `identity.avatar_message`                                                                                                                                                                     |

## 2. Why migrations go first, by hand

Rule (build plan section 5, rules 4 and 5): agents never apply migrations; the lead applies them on Helios
after a `pg_dump`. The release's pre-reload step (`infra/helios/pre-reload.sh`) also runs `atlas migrate apply`
with the owner credential, so a release that carries a migration would otherwise migrate unattended. If the
migrations are already applied, that step finds nothing to do and the deploy carries on. The dump must exist
before either happens.

## 3. Backup first (pg_dump)

On Helios, as root. The nightly job is `/opt/yourtal/bin/backup.sh` (timer `yourtal-backup`, about 11:30 UTC).
Do not rely on it for this: take a fresh dump taken minutes before the migrations, in the same format.

```bash
D=/opt/yourtal/backups/pre-unbuilt-16-$(date -u +%Y%m%dT%H%M%SZ)
install -d -m 700 "$D"
docker exec yourtal-postgres pg_dump -U yourtal -Fc yourtal > "$D/yourtal.dump.tmp" \
  && mv "$D/yourtal.dump.tmp" "$D/yourtal.dump"
cp -p /opt/yourtal/secrets/app.env "$D/app.env"      # the flag state to restore against; never print it
chmod 600 "$D"/*
ls -l "$D"; [ -s "$D/yourtal.dump" ] && echo "dump non-empty"
docker exec -i yourtal-postgres pg_restore -U yourtal -l < "$D/yourtal.dump" | wc -l   # table of contents reads back
echo "$D"                                          # write this path in the ticket
```

Store: `/opt/yourtal/backups/pre-unbuilt-16-<UTC stamp>/` on Helios (root, mode 700). The nightly prune only
touches dated directories older than 7 days under `backups/`; this one is a `pre-*` name, so it is **kept until
the owner says delete it** (the prune uses `find ... -mtime +7` on every directory in `backups/`, so move or copy
the dump off-box if the release slips past a week). Optional: `scp` it to the office machine too.

Record the live revision and migration state before touching anything:

```bash
docker exec yourtal-postgres psql -U yourtal yourtal -Atc \
  "select count(*), max(version) from atlas_schema_revisions.atlas_schema_revisions"
# expected today: 172 | 20261208100000
curl -fsS https://member.yourtal.gaiada.com/api/health        # note the revision
```

## 4. Apply the migrations by hand

All five are additive: new tables, columns that are nullable or carry a default, new indexes, and CHECK
constraints widened (dropped and re-added in the same file, so every widened set contains the old values). None
drops a table or column, none rewrites data, and the old release's code runs unchanged against the new schema.
That is also why rollback (section 8) can leave them in place.

What blocks writes: each migration runs in a transaction. `ALTER TABLE ... ADD COLUMN ... DEFAULT` on Postgres 18
is a metadata change (no rewrite). The CHECK drop/add and `DROP INDEX` / `CREATE UNIQUE INDEX` statements in
migration 4 take brief ACCESS EXCLUSIVE locks on `reward.cash_pool_event`, `reward.trade_offer` and
`reward.trade_audit`, and validate the new constraint against existing rows (demo-sized tables). Expect writes to
those three tables to wait for under a second. Nothing else blocks. Do it in a quiet hour anyway.

Expected timing: the whole chain (5 files) applied in 1.2 s on a schema-only copy of the live database (empty
tables, so row-dependent steps are not measured; the tables the constraints touch are demo-sized). On Helios
expect a few seconds plus the connection.

Command, as the site user, from a copy of the migrations taken from the merge commit (not from `main` after
other changes):

```bash
# on your machine: git archive <merge-sha> packages/db/migrations | gzip > /tmp/yt-migrations.tgz ; scp it to helios
mkdir -p /root/yt-mig && tar -xzf /root/yt-migrations.tgz -C /root/yt-mig
sudo -u uyourtal bash -c 'set -a; . /opt/yourtal/secrets/app.env; set +a;
  /opt/yourtal/bin/atlas migrate status --dir file:///root/yt-mig/packages/db/migrations --url "$DATABASE_OWNER_URL"'
# expect: 5 pending (the five above), 0 mismatched
sudo -u uyourtal bash -c 'set -a; . /opt/yourtal/secrets/app.env; set +a;
  /opt/yourtal/bin/atlas migrate apply --dir file:///root/yt-mig/packages/db/migrations --url "$DATABASE_OWNER_URL" --allow-dirty'
```

`--allow-dirty` is what `pre-reload.sh` uses, for the same reason: the init script creates schemas and roles
outside the migration history. If `app.env` is not readable by `uyourtal` on this host, use whatever `pre-reload.sh`
does (it runs as the site user); never echo the URL.

Verify (all read-only):

```bash
docker exec yourtal-postgres psql -U yourtal yourtal -Atc \
  "select count(*), max(version) from atlas_schema_revisions.atlas_schema_revisions"
# expect: 177 | 20261210210000
docker exec yourtal-postgres psql -U yourtal yourtal -Atc \
  "select to_regclass('reward.cash_payout'), to_regclass('reward.holding_claim'), to_regclass('reward.outlet_settlement'), to_regclass('identity.avatar_inbox_item')"
curl -fsS https://member.yourtal.gaiada.com/api/health     # the OLD release still answers 200
```

If a migration fails: Atlas stops at it and rolls that file back (it is one transaction). Stop. Do not merge.
Report the file and the error to the lead; restore from the dump only if the schema is half-applied in a way
`atlas migrate status` cannot explain.

## 5. Switches (env flags)

All live in `/opt/yourtal/secrets/app.env`. A name that is unset takes its default. The api refuses to boot on
a bad combination (listed), which `pre-reload.sh`'s boot check turns into a failed deploy that leaves the old
release serving. After any `app.env` change: `startOrReload --update-env` (the env is not re-read otherwise).
Do not change any of these as part of the merge: the merge ships with every one at its default. Flipping is a
separate, per-switch decision (last column) made after the smoke tests in section 6.

| Name                                                | Default                                        | What flipping it on does                                                                                                                                                                                                                             | Production guard                                                            | Who decides          |
| --------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------- |
| `REWARD_CASH_TOPUP_ENABLED`                         | `false`                                        | Brings back the member "Top up" demo cash route. Off: top-up is removed and the API answers `top_up_disabled`. Recommended: stay off (it makes demo cash from nothing; owner decision OD-3).                                                         | allowed                                                                     | Owner                |
| `REWARD_CASH_OUT_RAIL`                              | `book`                                         | `payout` sends demo cash-outs through the payout-accounts driver (paysim on staging) to the member's own payout account, Australia only. `book` marks them paid after the holdback, a book entry only.                                               | `payout` refused at boot when `APP_ENV=production`                          | Owner (OD-4)         |
| `WALLET_TERMS_PUBLISHED` (+ `WALLET_TERMS_VERSION`) | `false`, unset                                 | Gates cash-out, outlet spends and priced trades behind acceptance of the wallet terms. Needs the legal team's text and a version string.                                                                                                             | boot refuses `PUBLISHED=true` with no `VERSION`                             | Owner + legal (OD-5) |
| `REWARD_HANDOVERS`                                  | `false`                                        | Handover methods (counter, post, email) for freebies, gifts and prizes: pickers in Studio and the finish-screen list. Methods are stored either way.                                                                                                 | allowed                                                                     | Owner                |
| `LOYALTY_PARTNER_DRIVER`                            | `record_only`                                  | `simulated` keeps a demo points balance per avatar-held loyalty account. `record_only` is today's behaviour.                                                                                                                                         | `simulated` refused at boot when `APP_ENV=production`                       | Owner (OD-8)         |
| `GOD_DRAW` (+ `GOD_DRAW_BUSINESS_ID`)               | `false`, unset                                 | GOD's own draw, one per state, staff-run from Staff > Competitions; members auto-entered on their first rewarded completion. Without GOD's permits it stays a demo.                                                                                  | boot refuses `GOD_DRAW=true` with no business id; permit gate still applies | Owner (OD-9)         |
| `COMPETITIONS_STAGING_MODE`                         | unset on Helios today (existing flag, not new) | Competitions without permits run as the demo. This release only relabels it: "Demo (no permit)". Leave as it is.                                                                                                                                     | existing                                                                    | Owner                |
| `CHANNEL_BREAKDOWN`                                 | `false`                                        | The "channels in this plan" split (TV and radio apart) on a campaign report.                                                                                                                                                                         | allowed                                                                     | Owner                |
| `PARTNER_OUTLETS`                                   | `false`                                        | Studio manages outlets; campaign budget pays the "up to $2" uplift (soonest-ending campaign first); weekly outlet settlements are closed and paid through the disbursement driver. Demo cash still needs `REWARD_CASH_SIM_ENABLED` (true on Helios). | allowed                                                                     | Owner (OD-6)         |
| `TRADE_SWAP`                                        | `false`                                        | Swaps of a prize, instant gift or freebie between two members.                                                                                                                                                                                       | allowed                                                                     | Owner (OD-7)         |
| `AVATAR_INBOX`                                      | `false`                                        | The avatar's inbox for text and post (`/api/me/avatar/inbox`), the staff tool that writes demo items, parcel items for postal handovers. All demo: nothing reaches a real phone or box.                                                              | allowed                                                                     | Owner                |
| `AVATAR_MESSAGES`                                   | `false`                                        | Businesses send transactional messages to an avatar (email to its Spambank mailbox, text and post into the inbox). Needs `AVATAR_INBOX` for the member to read text and post.                                                                        | allowed                                                                     | Owner (OD-11)        |

No other new variables appear in the diff (`apps/api/src/config/env.schema.ts` and `.env.example` were compared
against `main`). `WP5-T2` (basket competition entries now enter a real draw) has no flag on purpose: it repairs
a live defect, and the owner can veto it before the merge.

Host state read on 2026-12-09 (names and set/unset only; the Staff > Simulations page re-checks it live):
`APP_ENV=staging`, `REWARD_CASH_SIM_ENABLED=true`, `PAYSIM_ENABLED=true`, `COMPETITIONS_STAGING_MODE` unset,
`AVATAR_CONTACTS_DRIVER` unset (simulated outside production). Re-check these before the merge: the
Simulations page is the source of truth, not this paragraph.

## 6. The merge, the rollout and the smoke tests

1. Merge the release PR (`release/unbuilt-16` into `main`) as one merge. The owner clicks this, not an agent.
2. `release.yml` runs on push to `main`: it re-runs the gate, builds the artifact, boots the artifact's api and
   worker once, and publishes a `deploy/production-*` release.
3. `gaiada-poll-production` on Helios (poller, pull-based; no SSH from CI) picks the release up, verifies the
   checksum and hands it to `gaiada-deploy`, which runs `pre-reload.sh` as the site user, then swaps `current`
   and reloads pm2. `pre-reload.sh` order: `atlas migrate apply` (a no-op now), role passwords, boot check of
   the new api and worker on a scratch port with `--strict`, the demo seed (a no-op once done), Cerbos
   policies rsync. Any failure fails the deploy and the old release keeps serving. Do not run `update.sh`.
   Watch with `journalctl -u gaiada-poll-production -n 50 --no-pager` (read-only).
4. Smoke tests, all read-only, from any machine:

```bash
B=https://member.yourtal.gaiada.com
curl -fsS "$B/api/health"                          # 200; revision equals the merge sha
curl -fsS -o /dev/null -w '%{http_code}\n' "$B/"   # 200
curl -fsS -o /dev/null -w '%{http_code}\n' "$B/wallet"      # 200 or a redirect to sign-in, never 5xx
curl -sS  -o /dev/null -w '%{http_code}\n' "$B/api/staff/simulations"   # 401 (needs a staff sign-in)
curl -sS  -o /dev/null -w '%{http_code}\n' "$B/api/me/avatar/inbox"     # 401 when signed out; signed in with AVATAR_INBOX off: 200 {"available":false,"items":[]}; never 5xx
```

Then, signed in as a **staff** account, open Staff > Simulations (`/staff/simulations`). It lists every demo
leg with an on/off state: wallet cash, cash-out payout, business deposit, partner outlets, payment
simulation, avatar contacts, avatar email, competition draws, loyalty credit, GOD draw. Expected with the
defaults in section 5: wallet cash on, payment simulation on, partner outlets off, GOD draw off, loyalty
credit off, competition draws as today. The page is the proof the new switches are off; if any is
"invalid" the value in `app.env` is wrong.

Signed in as a **test member** (adult, with demo cash), confirm the day-one changes in section 7, and that
a cash-out request still works end to end. Do not use a real member's account. 5. `pm2 list` (read-only): api, worker and web `online`, restart count not climbing.

## 7. What members see on day one (all switches at their defaults)

- A "Demo" badge wherever demo money, demo contacts or a demo draw appear (wallet, cash-out, outlets, trade, loyalty,
  avatar contacts), with copy such as "Demo cash. It works everywhere in YourTal, but no real money moves."
- Cash-out shows "Done (demo payout)" instead of a bare "Paid", with "Demo payout. Nothing is paid into a real bank
  account." This closes build-plan risk 1 (members believing real money arrived).
- The wallet "Top up" button is gone; the top-up route answers `top_up_disabled` (OD-3).
- Basket competition entries now enter a real draw (WP5-T2): a basket line that names a competition delivers one
  entry, replays add none. A running campaign whose line has no competition delivers nothing and logs a warning
  (the old holding no draw read is no longer written).
- The competition badge says "Demo (no permit)" instead of "Staging simulation".
- Staff, Studio and Admin gain screens for the new features, but the member-facing features (handovers, outlets,
  swaps, avatar inbox, GOD draw, channel split, loyalty balances) are invisible until their switch is flipped.
- Costs nothing to existing data: no existing holding, balance or entry is rewritten.

## 8. Rollback

Code: revert the merge commit on `main` (`git revert -m 1 <merge-sha>`, open a PR, merge; `release.yml` publishes
the previous code as a new `deploy/production-*` release and the poller installs it). Or, faster, flip the
relevant switch off in `app.env` and `startOrReload --update-env`.

Switches: every new capability is off by default, so "flags off" is the default state; to undo a flip, remove
the line or set it to its default and reload.

Migrations stay. This is safe because they are additive: the previous release does not reference any new table or
column, new columns carry defaults or are nullable, and the widened CHECK constraints contain every old value, so
old code reads and writes exactly as before. The one rewritten function, `platform.erase_reward_subject`, is a
strict superset of the old one (it erases the same tables plus the new ones), so a DSAR erase stays correct under
either release. Do not drop the new tables: they may hold demo rows the owner wants to keep.

Only if the schema itself is damaged (a half-applied migration): stop the poller, restore `"$D/yourtal.dump"`
into a scratch database first, compare, and only then replace the live database with the owner's explicit
confirmation. That is a state-destroying operation and is not part of the normal rollback.

## 9. Verification already done on the merged tree

Run on server-f on 2026-12-10, one full run on the merged tree (`origin/main` `009dcf0b` was already inside
`release/unbuilt-16`, so `git merge origin/main` was a no-op and nothing needed resolving).

| Check                                                                               | Result                                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| line endings, Prettier format, typecheck + lint (19 packages)                       | pass                                                                            |
| migrate from scratch + seed; `atlas.sum` re-hash                                    | pass; `atlas.sum` already correct                                               |
| OpenAPI update + Go regen, `openapi:go:check` / `verify`, then no file drift        | pass, no drift                                                                  |
| Cerbos `policy:test`                                                                | 1225 of 1225                                                                    |
| `packages/db` tests (includes `dsar-me-tables` 10 tests and `dsar-avatar-handlers`) | 326 of 326, no skips                                                            |
| idempotency, paysim `test:pg`                                                       | pass                                                                            |
| `apps/api`                                                                          | 3262 of 3262 (336 files), no skips                                              |
| all other packages (web, contracts, ...) via turbo                                  | pass                                                                            |
| Go modules: tidy, vet, build, sqlc diff                                             | pass                                                                            |
| Web bundle (200 KB hard gate per route)                                             | "All routes within the hard gate" (largest listed 183.4 KB)                     |
| Migration chain on the live schema                                                  | see below                                                                       |
| Boot with all new flags unset (defaults)                                            | worker `--check` ok (32 jobs); api answered 200; also with `APP_ENV=production` |

Migration chain on the live schema: a schema-only `pg_dump` of the live database (read-only, no data) plus the
Atlas revision rows was loaded into a throwaway Postgres 18.6, which Atlas reported at version
`20261208100000`, 172 files executed, 5 pending. `atlas migrate apply` ran all five in order without error
(1.2 s) and ended at `20261210210000`, 177 files, 0 pending. Compared with a database built from the full chain,
the table/column/index/constraint/function inventories have the same size (6314 rows); the differences seen
(first 30 diff lines inspected) are old, unrelated naming drift in `store`, `voucher` and `identity.passkey`
(constraint names after earlier column renames, a CHECK printed with different brackets) and runtime `pgboss`
partitions. Nothing in the new objects differs.

Not run: Playwright and axe at 390 px and 1280 px (light and dark), and the ledger and voucher Go service tests
(no `services/` file changed in this release).

## 10. Owner decisions still open

- Go itself, and the order: one merge, then switches flipped one by one after the smoke tests.
- OD-3 top-up: recommended off (the default). Confirm.
- OD-4 cash-out rail: `book` (default) or `payout` on staging. Neither is allowed in production for `payout`.
- OD-5 wallet terms: the legal team's text and a version string. Until then terms gate nothing.
- OD-6 and OD-7: partner outlets uplift from campaign budget, and swaps. Both off until the owner says.
- OD-8 loyalty driver `simulated`, OD-9 GOD draw (needs the house business account id and permits for anything
  beyond a demo), OD-11 avatar messages.
- WP5-T2 veto window: basket entries entering real draws ships without a flag.
- The id-ID lines written by each package are listed in the PRs (#150 to #155) for a native review.
- Fact rows: `facts.ts` rows marked SIMULATED by this release (entries, loyalty, wallet-2, trade) stay as written;
  moving any to LIVE needs the owner's signature in `APPROVED_ON` and the switch on.
- Not exercised by any run: Playwright/axe at 390 px and 1280 px (light and dark). Do this on a dev stack or
  staging before flipping a UI-heavy switch.
