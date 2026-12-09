#!/bin/bash
# YORTI switch-on (plan A11, docs/32). Run ONLY after the owner approves going live; never part of a
# deploy. Needs, already in place: nginx/patch-yorti.sh applied, the API release that carries
# modules/assistant (status answers {"ok":false} locally), and YT_ASSISTANT_OPENROUTER_API_KEY in
# app.env (the owner's key; this script never reads or prints it).
#
# What it does, as root on Helios:
#   1. backs up app.env and the nginx include,
#   2. makes a new 48-hex proxy secret and a 32-hex log salt (openssl rand), held in shell variables
#      only, never echoed, never on a command line,
#   3. writes the secret into /etc/nginx/yorti-proxy-secret.conf (root, 0600) and sets
#      YT_ASSISTANT_DRIVER=live, YT_ASSISTANT_PROXY_SECRET, YT_ASSISTANT_LOG_SALT and
#      YT_ASSISTANT_ORIGINS=https://yourtal.gaiada.com in app.env (any old copies replaced),
#   4. nginx -t (restores both backups and stops if it fails), graceful reload,
#   5. restarts yourtal-api from the live ecosystem with --update-env (Node re-reads --env-file),
#   6. checks GET https://yourtal.gaiada.com/api/assistant/yorti/status answers {"ok":true}.
# If 5 or 6 fails it runs yorti-switch-off.sh, so the box ends either fully on or fully off.
# Re-running it rotates the secret and the salt (the salt changes the daily hashes; that is fine).
#   sudo bash yorti-switch-on.sh
set -Eeuo pipefail
set +x
umask 077

ENV_FILE=/opt/yourtal/secrets/app.env
INC=/etc/nginx/yorti-proxy-secret.conf
VHOST=/etc/nginx/sites-enabled/yourtal.gaiada.com.conf
ECOSYSTEM=/home/uyourtal/ecosystem.config.cjs
ORIGIN=https://yourtal.gaiada.com
STATUS_URL=$ORIGIN/api/assistant/yorti/status
LOCAL_STATUS=http://127.0.0.1:26301/api/assistant/yorti/status
HERE=$(cd "$(dirname "$0")" && pwd)
TS=$(date -u +%Y%m%dT%H%M%SZ)

die() { echo "ABORT: $*" >&2; exit 1; }

# --- preflight: change nothing until every check passes ----------------------------------------
[ "$(id -u)" = 0 ] || die "run as root"
[ -f "$ENV_FILE" ] || die "$ENV_FILE missing"
[ -f "$INC" ] || die "$INC missing: apply nginx/patch-yorti.sh first"
grep -q 'location = /api/assistant/yorti/chat' "$VHOST" || die "vhost not patched: run nginx/patch-yorti.sh"
grep -q 'include /etc/nginx/yorti-proxy-secret.conf' "$VHOST" || die "vhost does not include $INC"
grep -Eq '^YT_ASSISTANT_OPENROUTER_API_KEY=.+' "$ENV_FILE" || die "YT_ASSISTANT_OPENROUTER_API_KEY not set in app.env"
[ -f "$HERE/yorti-switch-off.sh" ] || die "yorti-switch-off.sh must sit next to this script"
command -v openssl >/dev/null || die "openssl not found"
# The release must carry the module: off, it answers {"ok":false}; an old build answers Nest's 404.
local_status=$(curl -sS --max-time 5 "$LOCAL_STATUS" || true)
case "$local_status" in
  *'"ok":false'*|*'"ok":true'*) ;;
  *) die "the running API has no assistant routes (got: ${local_status:0:80}); deploy the release first" ;;
esac

# --- backups -----------------------------------------------------------------------------------
cp -p "$ENV_FILE" "$ENV_FILE.bak-$TS-yorti-on"
install -d -m 700 /root/nginx-backups
cp -p "$INC" "/root/nginx-backups/yorti-proxy-secret.conf.bak-$TS"
echo "backups: $ENV_FILE.bak-$TS-yorti-on, /root/nginx-backups/yorti-proxy-secret.conf.bak-$TS"

restore() {
  cp -p "$ENV_FILE.bak-$TS-yorti-on" "$ENV_FILE"
  cp -p "/root/nginx-backups/yorti-proxy-secret.conf.bak-$TS" "$INC"
}

# --- secrets: shell variables only -------------------------------------------------------------
SECRET=$(openssl rand -hex 24)
SALT=$(openssl rand -hex 16)
[ ${#SECRET} -eq 48 ] && [ ${#SALT} -eq 32 ] || die "openssl rand gave an unexpected length"

# nginx include: written to a temp file beside it, then moved (never a half-written include).
tmp_inc=$(mktemp /etc/nginx/.yorti-proxy-secret.XXXXXX)
printf 'proxy_set_header X-Yorti-Proxy "%s";\n' "$SECRET" > "$tmp_inc"
chown root:root "$tmp_inc"; chmod 600 "$tmp_inc"
mv -f "$tmp_inc" "$INC"

# app.env: drop any old copies of the four names, append the new values; same owner and mode.
tmp_env=$(mktemp "$(dirname "$ENV_FILE")/.app.env.XXXXXX")
grep -Ev '^(YT_ASSISTANT_DRIVER|YT_ASSISTANT_PROXY_SECRET|YT_ASSISTANT_LOG_SALT|YT_ASSISTANT_ORIGINS)=' "$ENV_FILE" > "$tmp_env" || true
{
  printf 'YT_ASSISTANT_DRIVER=live\n'
  printf 'YT_ASSISTANT_PROXY_SECRET=%s\n' "$SECRET"
  printf 'YT_ASSISTANT_LOG_SALT=%s\n' "$SALT"
  printf 'YT_ASSISTANT_ORIGINS=%s\n' "$ORIGIN"
} >> "$tmp_env"
chown --reference="$ENV_FILE" "$tmp_env"; chmod 600 "$tmp_env"
mv -f "$tmp_env" "$ENV_FILE"
unset SECRET SALT
echo "wrote app.env (4 names) and $INC; values not shown"

# --- nginx ---------------------------------------------------------------------------------------
if ! nginx -t 2>/dev/null; then
  restore
  die "nginx -t failed: app.env and the include restored, nothing reloaded"
fi
systemctl reload nginx
echo "nginx reloaded"

# --- API -----------------------------------------------------------------------------------------
sudo -u uyourtal -H pm2 startOrReload "$ECOSYSTEM" --only yourtal-api --update-env >/dev/null
echo "yourtal-api restarted"
healthy=""
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:26301/api/health >/dev/null 2>&1; then healthy=1; break; fi
  sleep 2
done
if [ -z "$healthy" ]; then
  echo "API not healthy after 60 s: switching off" >&2
  bash "$HERE/yorti-switch-off.sh"
  exit 1
fi

# --- public check ----------------------------------------------------------------------------------
got=$(curl -sS --max-time 10 "$STATUS_URL" || true)
if [ "$got" = '{"ok":true}' ]; then
  echo "OK: $STATUS_URL -> $got"
  echo "Next: the SSE timing check (curl -N) and plan A9; kill switch: bash $HERE/yorti-switch-off.sh"
else
  echo "status check failed (got: ${got:0:80}): switching off" >&2
  bash "$HERE/yorti-switch-off.sh"
  exit 1
fi
