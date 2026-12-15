#!/usr/bin/env bash
# Step 2 of 2: deploy the program to devnet and start the worker and the HTTPS API.
set -euo pipefail
cd "$(dirname "$0")"
REL=https://github.com/pierredasklup-creator/graduate-coin/releases/download/program-latest
echo "== Downloading the program built by CI and checking its checksum"
curl -fsSL -o graduate.so "$REL/graduate.so"
curl -fsSL -o graduate.so.sha256 "$REL/graduate.so.sha256"
sha256sum -c graduate.so.sha256

echo "== Deploying the program to devnet (keys stay on this VM)"
sudo docker compose run --rm -v "$PWD/graduate.so:/graduate.so:ro" worker graduate-worker deploy-program /graduate.so

echo "== Starting the worker and the HTTPS API"
sudo docker compose up -d worker caddy
# shellcheck disable=SC1091
. ./.env
cat <<DONE

Live. API: https://${PUBLIC_HOST}/api/status
Fund the reserve: send signet BTC to "reserve_funding_address" shown there (a signet faucet works).
Send me the API URL above and I'll connect the website to it.
DONE
