#!/usr/bin/env bash
# Show sync progress, balances and the last worker log lines.
cd "$(dirname "$0")"
sudo docker compose ps
echo
sudo docker compose exec -T bitcoind bitcoin-cli -signet -rpcuser="$(grep BITCOIN_RPC_USER .env | cut -d= -f2)" -rpcpassword="$(grep BITCOIN_RPC_PASSWORD .env | cut -d= -f2)" getblockchaininfo 2>/dev/null | grep -E '"(blocks|headers|verificationprogress)"' || echo "bitcoind starting"
sudo docker compose run --rm worker graduate-worker info 2>/dev/null | grep -v '^$' || true
echo
sudo docker compose logs --tail 20 worker 2>/dev/null || true
