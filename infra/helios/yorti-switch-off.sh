#!/bin/bash
# YORTI kill switch (plan A11, docs/32). Safe to run at any time, as often as needed.
#   1. empties /etc/nginx/yorti-proxy-secret.conf and reloads nginx: from that moment no request
#      carries X-Yorti-Proxy, so the API answers 404 on both routes (the edge cut-off, seconds),
#   2. removes YT_ASSISTANT_DRIVER and YT_ASSISTANT_PROXY_SECRET from app.env (backup first) and
#      restarts yourtal-api, so status answers {"ok":false} and chat 404, the shipped-off state.
# The OpenRouter key, the log salt and the origins stay in app.env (harmless while off; the owner
# removes the key by hand if wanted). Prints no value.
#   sudo bash yorti-switch-off.sh
set -Eeuo pipefail
set +x
umask 077

ENV_FILE=/opt/yourtal/secrets/app.env
INC=/etc/nginx/yorti-proxy-secret.conf
ECOSYSTEM=/home/uyourtal/ecosystem.config.cjs
STATUS_URL=https://yourtal.gaiada.com/api/assistant/yorti/status
TS=$(date -u +%Y%m%dT%H%M%SZ)

[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }

# 1. Edge first. The file must stay (the vhost includes it); empty means off.
install -d -m 700 /root/nginx-backups
[ -f "$INC" ] && cp -p "$INC" "/root/nginx-backups/yorti-proxy-secret.conf.bak-$TS-off"
install -m 600 -o root -g root /dev/null "$INC"
if nginx -t 2>/dev/null; then
  systemctl reload nginx
  echo "nginx: include emptied, reloaded"
else
  echo "nginx -t failed for a reason other than this include; nothing reloaded. Check nginx -t." >&2
fi

# 2. The API.
cp -p "$ENV_FILE" "$ENV_FILE.bak-$TS-yorti-off"
tmp_env=$(mktemp "$(dirname "$ENV_FILE")/.app.env.XXXXXX")
grep -Ev '^(YT_ASSISTANT_DRIVER|YT_ASSISTANT_PROXY_SECRET)=' "$ENV_FILE" > "$tmp_env" || true
chown --reference="$ENV_FILE" "$tmp_env"; chmod 600 "$tmp_env"
mv -f "$tmp_env" "$ENV_FILE"
echo "app.env: YT_ASSISTANT_DRIVER and YT_ASSISTANT_PROXY_SECRET removed (backup $ENV_FILE.bak-$TS-yorti-off)"
sudo -u uyourtal -H pm2 startOrReload "$ECOSYSTEM" --only yourtal-api --update-env >/dev/null
echo "yourtal-api restarted"

for _ in $(seq 1 30); do
  curl -fsS --max-time 3 http://127.0.0.1:26301/api/health >/dev/null 2>&1 && break
  sleep 2
done
got=$(curl -sS --max-time 10 "$STATUS_URL" || true)
echo "status now: ${got:0:80}"
case "$got" in
  *'"ok":true'*) echo "STILL ON: check app.env and pm2 by hand" >&2; exit 1 ;;
esac
echo "YORTI is off"
