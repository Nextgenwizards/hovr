#!/usr/bin/env bash
# Sets up a TURN relay (coturn) for Hovr on an Ubuntu/Debian server.
# Run as root:  curl -fsSL https://hovr.nextgenwizards.com/turn-setup.sh | bash
set -euo pipefail

IP=$(curl -fsS -4 https://api.ipify.org || hostname -I | awk '{print $1}')
SECRET_FILE=/etc/hovr-turn-secret
[ -s "$SECRET_FILE" ] || openssl rand -hex 32 > "$SECRET_FILE"
chmod 600 "$SECRET_FILE"
SECRET=$(cat "$SECRET_FILE")

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq coturn >/dev/null

# Also listen on 443 if nothing else uses it (helps on strict office networks).
EXTRA=""
if ! ss -ltn | grep -q ':443 '; then EXTRA="alt-listening-port=443"; fi

cat > /etc/turnserver.conf <<CONF
listening-port=3478
$EXTRA
external-ip=$IP
realm=hovr
use-auth-secret
static-auth-secret=$SECRET
fingerprint
no-cli
no-tls
no-dtls
min-port=49152
max-port=65535
total-quota=200
stale-nonce=600
# never relay into private networks
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
log-file=/var/log/turnserver.log
simple-log
CONF

# 443 is a privileged port: let coturn bind it.
mkdir -p /etc/systemd/system/coturn.service.d
printf '[Service]\nAmbientCapabilities=CAP_NET_BIND_SERVICE\n' > /etc/systemd/system/coturn.service.d/hovr.conf
[ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn

if command -v ufw >/dev/null && ufw status | grep -q active; then
  ufw allow 3478/udp; ufw allow 3478/tcp; ufw allow 49152:65535/udp
  [ -n "$EXTRA" ] && ufw allow 443/tcp
fi

systemctl daemon-reload
systemctl enable coturn >/dev/null 2>&1
systemctl restart coturn
sleep 1
systemctl is-active --quiet coturn && echo "coturn is running."

URLS="turn:$IP:3478?transport=udp,turn:$IP:3478?transport=tcp"
[ -n "$EXTRA" ] && URLS="$URLS,turn:$IP:443?transport=tcp"
echo
echo "=== Paste these two lines into Railway > hovr > Variables > Raw Editor ==="
echo "TURN_URLS=$URLS"
echo "TURN_SECRET=$SECRET"
