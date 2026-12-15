# Website live-mode e2e: 11/11 checks passed

The real site (index.html) in live mode, in headless Chromium, against a local Solana validator, Bitcoin regtest, ord and the worker. A test wallet signs with a throwaway keypair.

| | Check | Detail |
|---|---|---|
| PASS | Board lists curves read from the validator | 1 coin(s) · Solana localnet · Bitcoin regtest |
| PASS | Wallet connects and shows the on-chain balance | 7ks9…bVK2 · 20.00 SOL |
| PASS | Launch from the form creates a curve on-chain | mint 99HHrbG2Hpm8GLGkS92RHf8ARS6r4HizRLj84tKiyFrM |
| PASS | Buy 0.5 SOL through the curve | 447,364,017 BMOTH in the wallet |
| PASS | Sell half back | 2 trades in the history (parsed from program logs) |
| PASS | Buy that fills the curve graduates it | 2 / 2 SOL, curve frozen |
| PASS | Worker etches the Rune; the site shows the reveal tx | reveal 160f75c0a06a77b65d15e229b8684678895396e3f3d0fd3b66729f194a1d89b4 |
| PASS | Redeem to a regtest Taproot address settles on both chains | ord wallet received 1,000,000 BROWSER•MOTH•LAUNCH•TEST |
| PASS | Lock: deposit address from the worker; SPL minted after confirmations | +500,000 BMOTH SPL |
| PASS | Proof of reserve on the home page shows the new Rune as fully backed | BROWSER•MOTH•LAUNCH•TEST 999.5M 999.5M ✓ equal |
| PASS | No script errors in the page | none |

## Log

```
Test wallet 7ks9WgyW6FoSXSxvYenbtky3BpeGtcu3cWK59XAAbVK2 funded with 20 SOL
Redeem destination (ord wallet "user"): bcrt1pg5z8vxgsyhnj5hv2g33nf09yaxej40caqkc4xlajdrgvqz02hwrq64jy8l
Sent 500,000 BROWSER•MOTH•LAUNCH•TEST to bcrt1pe2sq426ucps3yvk7e2g8sq4cgkmlafyvkg26lawp5sk3clxmynyqj6hmyz: a1f8cecf4d5deddf4876b77f21c99d0c0b5385bc3f558348613613f51b4ec90a
```

Screenshots are in the `site` folder next to this report.