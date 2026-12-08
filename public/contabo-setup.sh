#!/usr/bin/env bash
# Installs Hovr on this server (Ubuntu/Debian), next to the TURN relay.
# Run as root:  curl -fsSL https://hovr.nextgenwizards.com/contabo-setup.sh | bash
set -euo pipefail
DOMAIN=hovr.nextgenwizards.com
REPO=git@github.com:Nextgenwizards/hovr.git
APP=/opt/hovr; DATA=/var/lib/hovr; PORT=3080
R="runuser -u hovr -- env HOME=/home/hovr"
trap 'echo "!! Setup stopped at line $LINENO. Send this to Claude."' ERR
ask() { local a; read -r -p "$1 [y/N] " a < /dev/tty; [[ "$a" =~ ^[Yy] ]]; }

echo "== Checking what already runs on ports 80/443 =="
WEB=$(ss -ltnpH '( sport = :80 or sport = :443 )' 2>/dev/null | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | sort -u | tr '\n' ' ' || true)
echo "Web server found: ${WEB:-none}"
case "$WEB" in
  ""|*caddy*) PROXY=caddy ;;
  *nginx*) PROXY=nginx ;;
  *) echo "Something else ($WEB) uses ports 80/443. Stopping so nothing breaks; send this message to Claude."; exit 1 ;;
esac
if [ -n "$WEB" ]; then
  ask "Add $DOMAIN to your existing $PROXY config? Other sites stay as they are." || exit 1
fi
ss -ltnH "( sport = :$PORT )" | grep -q . && { echo "Port $PORT is busy. Send this to Claude."; exit 1; }

echo "== Installing Node.js and git =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi

echo "== App user and GitHub access =="
id hovr >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/hovr --shell /usr/sbin/nologin hovr
mkdir -p "$APP" "$DATA" /home/hovr/.ssh; chown -R hovr:hovr "$APP" "$DATA" /home/hovr
ssh-keyscan -q github.com >> /home/hovr/.ssh/known_hosts 2>/dev/null || true; chown hovr:hovr /home/hovr/.ssh/known_hosts
[ -f /home/hovr/.ssh/id_ed25519 ] || $R ssh-keygen -q -t ed25519 -N '' -C "hovr@contabo" -f /home/hovr/.ssh/id_ed25519
GIT="$R git"
if ! $GIT ls-remote "$REPO" >/dev/null 2>&1; then
  echo
  echo ">>> Send this line to Claude in chat (it's a public key, safe to share):"
  cat /home/hovr/.ssh/id_ed25519.pub
  echo ">>> Waiting until GitHub accepts it (up to 30 minutes)..."
  for i in $(seq 1 180); do $GIT ls-remote "$REPO" >/dev/null 2>&1 && break; sleep 10; done
  $GIT ls-remote "$REPO" >/dev/null 2>&1 || { echo "Still no access. Run this script again later."; exit 1; }
fi
echo "GitHub access OK."

echo "== Downloading Hovr =="
[ -d "$APP/.git" ] || $GIT clone -q "$REPO" "$APP"
cd "$APP"
$GIT pull -q || true
$R npm ci --omit=dev --no-audit --no-fund
[ -d "$APP/node_modules/express" ] || { echo "!! npm install failed. Send this to Claude."; exit 1; }

echo "== Settings =="
IP=$(curl -fsS -4 https://api.ipify.org)
if [ ! -f /etc/hovr.env ]; then
  read -r -p "Admin email for Hovr: " ADMIN < /dev/tty
  {
    echo "PORT=$PORT"; echo "DATA_DIR=$DATA"; echo "ADMIN_EMAIL=$ADMIN"; echo "PUBLIC_URL=https://$DOMAIN"
    if [ -s /etc/hovr-turn-secret ]; then
      echo "TURN_URLS=turn:$IP:3478?transport=udp,turn:$IP:3478?transport=tcp"
      echo "TURN_SECRET=$(cat /etc/hovr-turn-secret)"
    fi
  } > /etc/hovr.env
  chmod 600 /etc/hovr.env
fi

cat > /etc/systemd/system/hovr.service <<UNIT
[Unit]
Description=Hovr virtual office
After=network.target
[Service]
User=hovr
WorkingDirectory=$APP
EnvironmentFile=/etc/hovr.env
ExecStart=/usr/bin/node server.js
Restart=always
[Install]
WantedBy=multi-user.target
UNIT

# Auto-update: every 2 minutes, pull new code from GitHub and restart if it changed.
cat > /usr/local/bin/hovr-update <<'UPD'
#!/usr/bin/env bash
set -e
cd /opt/hovr
runuser -u hovr -- env HOME=/home/hovr git fetch -q origin main
[ "$(runuser -u hovr -- env HOME=/home/hovr git rev-parse HEAD)" = "$(runuser -u hovr -- env HOME=/home/hovr git rev-parse origin/main)" ] && exit 0
runuser -u hovr -- env HOME=/home/hovr git reset -q --hard origin/main
runuser -u hovr -- env HOME=/home/hovr npm ci --omit=dev --no-audit --no-fund
systemctl restart hovr
echo "Hovr updated to $(runuser -u hovr -- env HOME=/home/hovr git rev-parse --short HEAD)"
UPD
chmod +x /usr/local/bin/hovr-update
cat > /etc/systemd/system/hovr-update.service <<'U'
[Service]
Type=oneshot
ExecStart=/usr/local/bin/hovr-update
U
cat > /etc/systemd/system/hovr-update.timer <<'U'
[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
U
systemctl daemon-reload
systemctl enable --now hovr hovr-update.timer >/dev/null 2>&1
systemctl restart hovr

echo "== HTTPS for $DOMAIN =="
if [ "$PROXY" = caddy ]; then
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
    : > /etc/caddy/Caddyfile
  fi
  grep -q "^$DOMAIN" /etc/caddy/Caddyfile || printf '\n%s {\n\treverse_proxy localhost:%s\n}\n' "$DOMAIN" "$PORT" >> /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
else
  cat > /etc/nginx/sites-available/hovr <<NG
server {
  listen 80;
  server_name $DOMAIN;
  location / {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
NG
  ln -sf /etc/nginx/sites-available/hovr /etc/nginx/sites-enabled/hovr
  nginx -t && systemctl reload nginx
  apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  echo "After the DNS change, run:  certbot --nginx -d $DOMAIN"
fi
if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 80/tcp; ufw allow 443/tcp; fi

sleep 2
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null && echo "Hovr is running on this server."
echo
echo "== Last step: point the domain here =="
echo "In your DNS for nextgenwizards.com, replace the 'hovr' CNAME with:  A  hovr  $IP"
journalctl -u hovr -n 20 --no-pager | grep -o 'admin setup link.*' | tail -1 || true
