# Phase 2 test deployment on an Oracle Cloud Always Free VM

This runs the Bitcoin side of Graduate on Bitcoin **signet** (a public test network) and connects it to the Graduate program on Solana **devnet**. Everything uses free test coins.

What runs on the VM, in Docker:

| Service | What it does |
| --- | --- |
| `bitcoind` | Bitcoin Core on signet |
| `ord` | Runes indexer (reference implementation), with rune and address indexes |
| `worker` | Graduate worker: etches the Rune when a curve graduates, pays redemptions, mints SPL for Rune deposits, serves the API |
| `caddy` | HTTPS in front of the API, using a free `sslip.io` hostname (no domain needed) |

All keys (the worker's Solana key, the program key and the Bitcoin reserve wallet) are created on the VM and never leave it.

## 1. Create the VM (about 15 minutes)

1. Sign up at **cloud.oracle.com** for the Free Tier. You'll pick a home region; Ampere capacity varies by region.
2. **Compute → Instances → Create instance**
   - **Image:** Canonical Ubuntu 24.04
   - **Shape:** Ampere `VM.Standard.A1.Flex`, **4 OCPUs, 24 GB memory** (all free). If you get "out of capacity", try another availability domain, try again later, or use 2 OCPUs / 12 GB.
   - **Networking:** keep the default VCN with a public IPv4 address.
   - **SSH keys:** let it generate a key pair and download both files.
   - **Boot volume:** set a custom size of **150 GB** (the free tier includes 200 GB in total).
3. **Open ports 80 and 443:** open the instance's subnet → its **Security List** → **Add Ingress Rules**: source `0.0.0.0/0`, TCP, destination port `80`; add a second rule for `443`.

## 2. Step 1 on the VM (one command, then wait)

```sh
ssh -i <downloaded-private-key> ubuntu@<public-ip>
git clone https://github.com/pierredasklup-creator/graduate-coin.git
cd graduate-coin/deploy && ./setup.sh
```

`setup.sh` installs Docker, opens the VM firewall for 80/443, writes `deploy/.env` (random RPC password, your `sslip.io` hostname), builds the image (first build **30–60 minutes**), starts Bitcoin Core and ord, and creates the keys. It prints:

- `WORKER_ADDRESS`: fund it with **about 3 devnet SOL** at **faucet.solana.com** (choose Devnet). That pays for deploying the program and the worker's transaction fees.
- `PROGRAM_ID`: the Graduate program's address on devnet.

Back up `deploy/keys.txt`, and the keys themselves with:

```sh
sudo docker compose cp worker:/data/worker/keys ./keys-backup && chmod -R go-rwx keys-backup
```

## 3. Wait for sync

```sh
./status.sh
```

Bitcoin Core first downloads signet, then ord indexes it. Expect **a few hours** the first time. It's ready when `Bitcoin height` and `ord height` match.

## 4. Step 2: go live

```sh
./go-live.sh
```

This downloads the program that CI built (checking its SHA-256), deploys it to devnet with the worker key, and starts the worker and the HTTPS API. It prints your API URL, e.g. `https://1-2-3-4.sslip.io/api/status`.

Last step: open that URL, copy `reserve_funding_address`, and send it some **signet BTC** from a signet faucet. The reserve pays Bitcoin network fees for etchings and payouts (a few thousand sats each).

## 5. Connect the website

Send the API URL to Claude, or do it yourself: put the `program_id` from `https://<your host>/api/status` and the API URL into `config.js` in the repo root, commit, and redeploy the site:

```js
programId: '<program_id from /api/status>',
api: 'https://<your host>',
```

The worker only answers browsers from `ALLOWED_ORIGIN` in `.env` (the Vercel site by default).

## Day to day

| Task | Command |
| --- | --- |
| Status, balances, recent log | `./status.sh` |
| Follow the worker log | `sudo docker compose logs -f worker` |
| Restart everything | `sudo docker compose restart` |
| Update to the latest code | `git pull && sudo docker compose build && sudo docker compose up -d` |

## What to expect on signet

- Blocks arrive about every 10 minutes. Etching needs the commitment to mature for 6 blocks, so a graduated coin reaches Bitcoin **about an hour** after its curve fills.
- Redemptions pay out in the next block and settle on Solana after 1 confirmation. Rune deposits are credited after 3 confirmations.
- Test coins on devnet use a small graduation threshold (set at launch), so a few faucet SOL are enough to graduate one.

## Safety notes

This is a test deployment. The reserve is a single hot wallet on the VM; the 2-of-3 reserve, fees and an audit come before any mainnet use. Don't send real bitcoin to any address it shows.
