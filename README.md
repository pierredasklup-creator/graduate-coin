# Graduate

Launch on Solana. Graduate to Bitcoin.

A Solana memecoin launchpad where coins trade on a bonding curve and, when the curve fills, graduate to Bitcoin by etching a real Rune, with two-way redemption (burn SPL to receive the Rune, lock the Rune to mint SPL).

The site has two modes, chosen by `config.js`:

- **Demo** (default, `programId: null`): a simulation. All coins, prices, addresses and transaction ids are sample data; no wallet or chain calls are made.
- **Live**: set `programId` and `api` in `config.js`. The board reads real curves from Solana, visitors sign with their own wallet (Phantom, Solflare, Backpack), and redeem, lock and proof of reserve go through the worker's API. CI tests this mode end to end in a real browser (see `site-e2e/`).

## What's in here

| Path | What it is |
| --- | --- |
| `index.html` | The whole site: home (3D scroll film), board, coin pages, launch form, docs. Built from `src/`. |
| `config.js` | Demo or live mode: Solana RPC, program id, worker API URL. Not inlined, so switching modes needs no rebuild. |
| `src/` | Source parts: `1-head.html` (styles), `2-body.html` (markup), `3-app.js` (app logic), `3-live.js` (live mode: chain reads, wallet, transactions, worker API), `4-story.js` (3D film). |
| `vendor/solana-web3.min.js` | @solana/web3.js 1.98.4 browser build, loaded only in live mode. |
| `site-e2e/` | Browser test of live mode against a local validator, Bitcoin regtest, ord and the worker (runs in the Phase 2 workflow). |
| `vendor/three.min.js` | Three.js r128, served locally so the 3D film never depends on a CDN. |
| `media/graduation-film.mp4` | 20 s render of the 3D film. Plays in the "Watch a coin graduate" section and replaces the live 3D scene on devices without WebGL. |
| `media/og.jpg`, `media/graduation-poster.jpg`, `media/icon.svg` | Share card, video poster, favicon. |

## Edit and rebuild

Edit files in `src/`, then run `./build.sh` to regenerate `index.html`. It is a static site: any static host works, and Vercel deploys it as-is (no build step).

## Phase 1: end-to-end test of the mechanism

`programs/graduate` is the on-chain Solana program (native Rust, no framework). `e2e/` is a harness that proves the whole route works, on private test chains:

1. **Launch** a coin: SPL mint created, full supply minted to the curve vault, Rune name validated (13–28 letters).
2. **Trade** the bonding curve (buy and sell) until it **graduates** at exactly 80 SOL with exactly 80% of supply sold. Further buys are refused.
3. **Etch** the Rune on a Bitcoin regtest chain with `ord` (commit, 6-block maturity, reveal with the Runestone), premining the full supply to the reserve wallet. The worker records the reveal txid on the curve.
4. **Redeem**: burn SPL on Solana, the reserve pays the native Rune to the user's Taproot address, the worker settles the order with the Bitcoin txid. Only the worker can settle.
5. **Lock**: the user sends Runes to the reserve deposit address; after 3 confirmations the worker mints SPL. The same Bitcoin txid cannot be minted twice.
6. **Refund**: an order the worker never pays can be refunded by anyone after 72 hours.
7. **Proof of reserve**: the reserve's Rune balance equals the SPL supply.

The Solana side runs in Solana's real runtime (`solana-program-test`, with the SPL Token and ATA programs); the Bitcoin side is Bitcoin Core in regtest plus `ord` as the reference Runes indexer and wallet. Nothing touches a public network and no real funds are used.

### Run it

- **In GitHub Actions** (no setup): the `Phase 1 end-to-end` workflow runs on every push to `main` or `phase1-e2e`, or by hand from the Actions tab. The report appears in the run summary and is committed to the `e2e-results` branch (`REPORT.md`, `report.json`).
- **Locally**: install Rust, Bitcoin Core 29 (`bitcoind`, `bitcoin-cli`) and `ord` 0.23, then:

```sh
cargo test --release -p graduate -p graduate-e2e   # program + Solana runtime tests
cargo run  --release --bin e2e                      # full run with Bitcoin regtest; writes e2e-report/REPORT.md
```

Set `BITCOIND`, `BITCOIN_CLI` and `ORD` if the binaries are not on your PATH.

### Not covered yet (phase 2)

Public testnets (Solana devnet, Bitcoin signet), a long-running worker service with Postgres advisory locks, the 2-of-3 reserve, fees on redeem and lock, and wiring the website to real wallets.
