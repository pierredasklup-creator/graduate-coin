#!/usr/bin/env bash
# Step 1 of 2. Run once on a fresh Oracle Cloud Ubuntu VM:  ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "== Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi

echo "== Opening ports 80 and 443 in the VM firewall (Oracle images block them by default)"
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p tcp --dport "$p" -j ACCEPT
done
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq iptables-persistent >/dev/null 2>&1 || true
sudo netfilter-persistent save >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  ip=$(curl -fsS https://api.ipify.org)
  cat > .env <<ENV
PUBLIC_HOST=${ip//./-}.sslip.io
BITCOIN_RPC_USER=graduate
BITCOIN_RPC_PASSWORD=$(openssl rand -hex 24)
SOLANA_RPC_URL=https://api.devnet.solana.com
ALLOWED_ORIGIN=https://graduate-launchpad.vercel.app
ENV
  chmod 600 .env
  echo "== Wrote deploy/.env (public host ${ip//./-}.sslip.io)"
fi

echo "== Building the image (first time: 30-60 minutes)"
sudo docker compose build

echo "== Starting Bitcoin Core (signet) and ord; they now sync for a few hours"
sudo docker compose up -d bitcoind ord

echo "== Creating the worker and program keys"
sudo docker compose run --rm worker graduate-worker init | tee keys.txt

cat <<'NEXT'

Done with step 1.
  1. Fund the WORKER_ADDRESS above with about 3 devnet SOL: https://faucet.solana.com (choose Devnet)
  2. Wait for sync: ./status.sh  (until "synced": true; a few hours the first time)
  3. Then run step 2: ./go-live.sh
NEXT
