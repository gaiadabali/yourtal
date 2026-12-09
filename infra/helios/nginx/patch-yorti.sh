#!/bin/bash
# YORTI A11 (god/websites/redesign-2026-12-04/YORTI-ASSISTANT-PLAN.md, docs/32): add the website
# assistant's two exact locations and its chat rate-limit zone to the LIVE yourtal.gaiada.com vhost
# without replacing it (the live file carries Certbot's TLS paths and other drift from the repo copy).
#
# Inert on its own: the locations include /etc/nginx/yorti-proxy-secret.conf, which this script
# creates EMPTY (root, 0600). With no X-Yorti-Proxy header the API answers status {"ok":false} and
# chat 404 whatever app.env says. infra/helios/yorti-switch-on.sh writes the secret there later.
#
# Idempotent, backs up first (never next to the vhost: nginx includes sites-enabled/*), runs
# `nginx -t`, restores the backup if the test fails, reloads only on pass.
#   sudo patch-yorti.sh [vhost-file]   (default /etc/nginx/sites-enabled/yourtal.gaiada.com.conf)
# With a file argument it only edits that file (no include, backup, test or reload): for rehearsal
# and for keeping infra/helios/nginx/yourtal.gaiada.com.website.conf in step.
set -Eeuo pipefail
F=${1:-/etc/nginx/sites-enabled/yourtal.gaiada.com.conf}
live=$([ $# -eq 0 ] && echo 1 || true)
INC=/etc/nginx/yorti-proxy-secret.conf

if grep -q 'location = /api/assistant/yorti/chat' "$F"; then
  echo "already patched"
  exit 0
fi
if [ -n "$live" ]; then
  [ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
  install -d -m 700 /root/nginx-backups
  B="/root/nginx-backups/$(basename "$F").bak-yorti-$(date -u +%Y%m%dT%H%M%SZ)"
  cp -p "$F" "$B"
  echo "backup: $B"
  # The include must exist before `nginx -t`. Empty = no proxy header = YORTI off.
  if [ ! -e "$INC" ]; then
    install -m 600 -o root -g root /dev/null "$INC"
    echo "created empty $INC"
  fi
fi

python3 - "$F" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding="utf-8", newline="").read()

zone_anchor = "limit_req_zone $server_name zone=yt_oidc_site:1m rate=50r/s;\n"
zone = (
    "# YORTI chat (docs/32 section 5, A11): 20 a minute per client (IPv4, or IPv6 /64), in front of\n"
    "# the API's own per-client and per-session limits.\n"
    "limit_req_zone $yt_ip_key zone=yt_yorti_chat:10m rate=20r/m;\n"
)
loc_anchor = "  location /api/ {\n"
common = """    proxy_pass http://127.0.0.1:26301;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    # A browser's own copy never reaches the API; the include (root only) sets the real one.
    proxy_set_header X-Yorti-Proxy "";
    include /etc/nginx/yorti-proxy-secret.conf;
    proxy_hide_header X-Content-Type-Options;
    proxy_buffering off;
    proxy_cache off;
    gzip off;
    brotli off;
    proxy_connect_timeout 5s;
    proxy_send_timeout 30s;
    proxy_read_timeout 30s;
    client_max_body_size 16k;
    client_body_buffer_size 16k;
"""
block = (
"""  # --- YORTI, the website assistant (docs/32, plan A11) ------------------------
  # Two exact paths, one method each; any other /api/assistant/ path falls to /api/ below
  # (the app's 404). Inert until infra/helios/yorti-switch-on.sh: the include is empty, so no
  # X-Yorti-Proxy reaches the API and it answers status {"ok":false} and chat 404.
  # Client address: this vhost trusts X-Real-IP from 127.0.0.1 only and nothing sits in front
  # (DNS points at Helios), so $remote_addr is the TCP peer. Both forwarding headers are SET
  # from it, never passed through, so a forged X-Real-IP / X-Forwarded-For moves neither the
  # nginx limit key nor the API's request.ip (trustProxy reads X-Forwarded-For).
  # SSE: nothing buffered, cached or compressed; the API pings every 15 s, answers end by 25 s.
  # No add_header here: one would drop the server-level CSP and security headers. The API
  # sends Cache-Control: no-store; its nosniff is hidden because the server block adds one.
  location = /api/assistant/yorti/status {
    limit_except GET { deny all; }
"""
+ common +
"""  }

  location = /api/assistant/yorti/chat {
    limit_except POST { deny all; }
    limit_req zone=yt_yorti_chat burst=5 nodelay;
    limit_req_status 429;
"""
+ common +
"""  }

""")

assert s.count(zone_anchor) == 1, "anchor not found exactly once: " + zone_anchor
assert s.count(loc_anchor) == 1, "anchor not found exactly once: " + loc_anchor
s = s.replace(zone_anchor, zone_anchor + zone)
s = s.replace(loc_anchor, block + loc_anchor)
open(p, "w", encoding="utf-8", newline="").write(s)
PY
echo "patched: $F"

if [ -n "$live" ]; then
  if nginx -t; then
    systemctl reload nginx && echo "reloaded"
  else
    cp -p "$B" "$F"
    echo "nginx -t FAILED: restored $B, nothing reloaded"
    exit 1
  fi
fi
