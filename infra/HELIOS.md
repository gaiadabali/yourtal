# Helios staging layout

Helios (`server-c`) is shared with ~30 client sites. Reach it with
`ssh helios-w` (`gaiada-setups/access/`). YourTal touches only `/opt/yourtal`,
`/home/uyourtal`, the `yourtal.gaiada.com` vhost and `yourtal*` units, and
everything it runs sits in `yourtal.slice` (2 cores, 4 GB).

## What runs where

| Part                                 | Runs as          | How                                                                          | Updated by            |
| ------------------------------------ | ---------------- | ---------------------------------------------------------------------------- | --------------------- |
| Postgres 18, Valkey, Cerbos, RustFS  | root (docker)    | `docker-compose.helios.yml` in `/opt/yourtal/stack`, `yourtal-stack.service` | `bootstrap.sh` (rare) |
| web, api, worker                     | `uyourtal` (pm2) | `infra/helios/ecosystem.config.cjs`, Node 24 from `/opt/yourtal/node`        | every release         |
| ledger, voucher                      | `uyourtal` (pm2) | static Go binaries in the release's `bin/`                                   | every release         |
| migrations, role passwords, policies | `uyourtal`       | the release's `deploy/pre-reload.sh`                                         | every release         |

The Go services run from the release, not from compose, so a ledger or voucher
change ships with the merge that made it and needs no root step.

## A release

`release.yml` builds one tarball (the agent swaps one `current` per site user,
so everything rides together):

```
apps/web/…  node_modules/   Next standalone (server.js)
api/        worker/         dist/ + production node_modules (pnpm deploy)
bin/ledger  bin/voucher     CGO-free linux/amd64
migrations/ policies/       deploy/  REVISION
```

Merchant redemption API: nginx sends `POST /v1/vouchers/*` (authorize, capture, void,
refund; HMAC-signed per call) to the voucher service on 26303, and nothing else of
it. Public base URL: `https://yourtal.gaiada.com/v1/vouchers`. The site file is
installed by hand like the rest of the vhost (backup, `nginx -t`, reload).

Signed HLS: nginx has no `secure_link`, so each `/media/hls/` request is checked by
the api (`auth_request` to `/api/internal/hls-auth`, `shared/media-auth`).

`gaiada-poll` installs it through `gaiada-deploy`, which (patched 2026-09-26,
`gaiada-setups/patches/pre-reload-hook.md`) runs `deploy/pre-reload.sh`
**before** the swap: `atlas migrate apply`, `ALTER ROLE … PASSWORD` from
`app.env`, a boot check (`deploy/boot-check.sh`: the new api answers
`/api/health` 200 at its own `REVISION` on port 26309, and `worker --check`
imports every job), then an rsync of `policies/` into `/opt/yourtal/shared/policies`,
which Cerbos watches. A failure there fails the deploy and the old release keeps
serving. Then it swaps `current`, reloads the five pm2 processes named in
`.gaiadeploy.yml` and health-checks the web port, rolling back on failure.

## Backups (2.3.c)

`yourtal-backup.timer` runs `infra/helios/backup.sh` nightly as root: a
`pg_dump -Fc` of `yourtal`, a tar of the voucher keyring, and a copy of
`app.env`, all under `/opt/yourtal/backups/<UTC date>/` (mode 0700/0600),
pruned after 7 days. The dump and keyring are always taken together — a
dump is unreadable without the keyring generation it was sealed under, and
vice versa. Bootstrapped by `bootstrap.sh`.

`infra/helios/restore-rehearsal.sh` restores the newest backup into a
scratch database (`yourtal_restore`, same container), checks the
`voucher.code_custody` row count and the keyring's checksums against the
live ones, then runs `bin/voucher-verify-backup` (built alongside `ledger`
and `voucher` by `release.yml`, `services/voucher/cmd/voucher-verify-backup`)
against the restore to actually decrypt a sample of sealed voucher codes —
counts only, never a code or a key. Pass `--allow-empty` while staging has
no vouchers yet; the default is strict (zero rows fails). Run it by hand
after any bootstrap or restore-affecting change:
`sudo /opt/yourtal/bin/restore-rehearsal.sh --allow-empty`.

### Restore test and monitoring (3.9.h)

`restore-rehearsal.sh` now also counts `oidc.subject`, `oidc.app_consent`,
`oidc.sign_in_log`, `oidc.model` and the identity tables live vs restored
(fails if a durable table is empty in the restore but not live) and drops
`yourtal_restore` on exit (`--keep` to inspect). Run it after any change to
the backup and at least monthly:
`sudo /opt/yourtal/bin/restore-rehearsal.sh --allow-empty`.

Uptime: `monitor/uptime.sh` checks OIDC discovery (issuer, `jwks_uri` keys),
TLS expiry and, with `YT_CHECK_BACKUP=1`, backup age. On Helios it runs from
root's cron through a copy of SnapApp's `alert.sh` (mails once on failure and
once on recovery, using `ALERT_EMAIL_TO` and the SMTP settings that monitor
already has): `/opt/yourtal/monitor/{alert.sh,uptime.sh}`, state in
`/var/lib/yourtal-monitor`. `.github/workflows/oidc-uptime.yml` checks
discovery every 15 minutes from GitHub, off the box.

nginx: `/oidc/` rate limits key on the IPv6 /64 (`$yt_ip_key`) and share a
50 r/s site-wide ceiling (`yt_oidc_site`). The live vhost differs from
`nginx/yourtal.gaiada.com.conf` (Certbot TLS blocks), so apply
with `nginx/patch-3.9h.sh`, not by copying the file.

## Storage cut-over to RustFS (7.9.c, F58/F60)

`infra/helios/rustfs-cutover.sh` is a one-time, reviewed-then-run script
(never automatic, never part of a deploy). Takes the new
`docker-compose.helios.yml` as its one argument — it installs that file
itself, backing up the live one with a timestamp first. Backs up app.env
and takes a full `backup.sh` run, brings up a temporary RustFS on a
scratch port attached to the real `yourtal_rustfs` volume and provisions
it, mirrors every object from the old store with `mc mirror` **twice**
(the second pass catches most writes made during the first — the runbook
covers what window remains, acceptable on staging), verifying object count
and total bytes match before anything switches over. Only then: stops the
old store, brings up the real `rustfs` service on its former port, and
verifies again — this time against the real service itself (a live
`ListObjectsV2` sweep, not the migration container) — before switching
app.env's `S3_ACCESS_KEY`/`S3_SECRET_KEY` (never `S3_ENDPOINT` — same
host, same port throughout), restarting `yourtal-api`/`yourtal-worker`
under the site user's own pm2, and smoke-testing (api health, a real
public object through nginx, and the full presigned-upload round trip via
`rustfs-smoke-test.mjs`). F60 (founder, 2026-09-28): the old store is
genuinely discontinued, not kept as a rollback — once every check above
passes, its container and `minio.env` are removed; only its data volume is
left for the coordinator to delete once 7.9.d's Check passes. Run as
root, from a copy of `main`'s `infra/helios/`:
`sudo bash rustfs-cutover.sh /path/to/new/docker-compose.helios.yml`.

## Drift detection (2.2.c)

`GET /api/health` returns `revision`: the release SHA, read once at API boot
from `REVISION` at the artifact root (pm2's `cwd`; `health.service.ts`).
`.github/workflows/staging-drift.yml` runs daily, compares it to `main`'s
latest release-relevant commit, and fails loudly (with a 30-minute grace
window) if the poller has stopped picking up releases.

## YORTI, the website assistant (A11, docs/32)

nginx on `yourtal.gaiada.com` has two exact locations in front of the api (26301):
`GET /api/assistant/yorti/status` and `POST /api/assistant/yorti/chat`, any other
method 403. Applied 2026-12-09 with `nginx/patch-yorti.sh` (idempotent; backs up
to `/root/nginx-backups/`, `nginx -t`, restores on failure). Never copy the repo
vhost over the live one: they differ (Certbot TLS paths and more), so the patch
script is the durable route. There is no CloudPanel on this box; the vhost is a
plain root-owned file. `nginx/yourtal.gaiada.com.website.conf` carries the same
block so a rebuild from the repo keeps it.

- SSE: no buffering, no cache, no gzip or brotli, 30 s read/send timeout; 16 KB
  body (413 from nginx). No `add_header` in these locations, so the server's CSP
  and security headers apply unchanged; the api's own `nosniff` is hidden to avoid
  a third copy.
- Rate limit: `yt_yorti_chat`, 20 a minute per client (`$yt_ip_key`: IPv4, or
  IPv6 /64), burst 5, then 429 from nginx. Nothing sits in front of Helios and the
  vhost trusts `X-Real-IP` from 127.0.0.1 only, so `$remote_addr` is the TCP peer.
  `X-Real-IP` and `X-Forwarded-For` are set from it, never passed through.
- Proxy gate: the locations strip any browser-sent `X-Yorti-Proxy`, then include
  `/etc/nginx/yorti-proxy-secret.conf` (root, 0600). Empty = off: no header reaches
  the api, which then answers status `{"ok":false}` and chat 404.

Switching on (owner approval only, never part of a deploy), as root from a copy of
`main`'s `infra/helios/`: `sudo bash yorti-switch-on.sh`. It checks the key and the
release first, backs up `app.env` and the include, generates the proxy secret and
log salt with `openssl rand` (never printed), sets `YT_ASSISTANT_DRIVER=live`,
`YT_ASSISTANT_PROXY_SECRET`, `YT_ASSISTANT_LOG_SALT` and
`YT_ASSISTANT_ORIGINS=https://yourtal.gaiada.com`, reloads nginx, restarts
`yourtal-api` from `/home/uyourtal/ecosystem.config.cjs` (the live pm2 definition)
with `--update-env`, and requires `{"ok":true}` from the public status URL; if
anything fails it runs the kill switch. Kill switch: `sudo bash yorti-switch-off.sh`
(empties the include and reloads nginx first, then drops `YT_ASSISTANT_DRIVER` and
`YT_ASSISTANT_PROXY_SECRET` and restarts the api).

Log retention (D3): `/etc/logrotate.d/yourtal-api` (repo copy
`helios/logrotate-yourtal-api`) rotates the api's pm2 logs daily, keeps 30, deletes
older ones. Before 2026-12-09 nothing rotated them (no pm2-logrotate, no logrotate
rule; files grew from 2026-10-30). Web, worker, ledger and voucher logs are still
unrotated.

## Secrets

- `/opt/yourtal/secrets/app.env` (0600, `uyourtal`): every runtime variable,
  read by Node through `--env-file` and by the Go services through
  `deploy/run-with-env.sh`. Values stay free of spaces and quotes.
- `/opt/yourtal/secrets/keyring/` (0400 files): the voucher master keys.
  Generated once; losing them makes every stored voucher code unreadable, so
  they are backed up with the database (2.3.c).
- `/opt/yourtal/stack/{secrets,rustfs}.env` (0600, root): container credentials.

The migrations create roles with passwords that are public in this repo; every
deploy replaces them with the ones in `app.env`.

## One-time setup

```bash
# from a checkout of main, copy the files bootstrap needs, then run it as root
tar -czf - docker-compose.helios.yml infra policies | ssh helios-w 'rm -rf /tmp/yt && mkdir /tmp/yt && tar -xzf - -C /tmp/yt && bash /tmp/yt/infra/helios/bootstrap.sh /tmp/yt'
```

It installs Node 24 and `atlas` (lifted from the same pinned image the dev
wrapper uses) under `/opt/yourtal`, `ffmpeg`, generates the secrets and the
keyring, and starts the datastores. After the first release is on disk:

```bash
sudo -u uyourtal -H pm2 delete yourtal-web
sudo -u uyourtal -H pm2 start /home/uyourtal/current/deploy/ecosystem.config.cjs
sudo -u uyourtal -H pm2 save
```

Repeat the delete + start for a process whose ecosystem entry changed: `pm2
reload` keeps the old definition.

## Host prerequisites

- **ffmpeg on `PATH`** for the worker's media jobs (installed by bootstrap).
- **Node 24** (`.nvmrc`) at `/opt/yourtal/node`. The system Node (22) belongs
  to the other sites and is left alone. No pnpm on the box: the release carries
  its `node_modules`.
