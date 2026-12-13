# Graduate

Launch on Solana. Graduate to Bitcoin.

A front-end prototype of a Solana memecoin launchpad where coins trade on a bonding curve and, when the curve fills, graduate to Bitcoin by etching a real Rune, with two-way redemption (burn SPL to receive the Rune, lock the Rune to mint SPL). All coins, prices, addresses and transaction ids are sample data; no wallet or chain calls are made.

## What's in here

| Path | What it is |
| --- | --- |
| `index.html` | The whole site: home (3D scroll film), board, coin pages, launch form, docs. Built from `src/`. |
| `src/` | Source parts: `1-head.html` (styles), `2-body.html` (markup), `3-app.js` (app logic), `4-story.js` (3D film). |
| `vendor/three.min.js` | Three.js r128, served locally so the 3D film never depends on a CDN. |
| `media/graduation-film.mp4` | 20 s render of the 3D film. Plays in the "Watch a coin graduate" section and replaces the live 3D scene on devices without WebGL. |
| `media/og.jpg`, `media/graduation-poster.jpg`, `media/icon.svg` | Share card, video poster, favicon. |

## Edit and rebuild

Edit files in `src/`, then run `./build.sh` to regenerate `index.html`. It is a static site: any static host works, and Vercel deploys it as-is (no build step).
