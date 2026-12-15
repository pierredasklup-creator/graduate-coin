# Graduate phase 2: worker integration test

**Result: PASS**

Local Solana validator (program deployed by the worker) · Bitcoin Core regtest · ord · `graduate-worker run`

## Checks

- PASS Curve graduated on the local validator: 2 SOL raised
- PASS Worker etched the Rune; ord indexes it with the full supply: reveal 490df7fd437961967f0224d7b53ed085a41a811003c854e3832c47315a946953
- PASS User received the native Rune: 5,000,000
- PASS SPL minted for the locked Rune: 2,000,000
- PASS API proof of reserve: reserve + intake == SPL supply: reserve "997000000000000" · supply "997000000000000"
- PASS API activity shows the settled redeem and the minted deposit: redeem "settled" · deposit "minted"

## Log

- Worker AoFfPGqiK1ZSiwmHKmyTATweuqj5Wn6HvaSJQxHPjbVc, program ATv8eyqFPtgntiVwYiGrD7YjWuNNwCXYBgmJCgxb9zXd
- Reserve funded with 10 regtest BTC; mining a block every 3 s
- Launch GRADUATE•LIVE•TEST•COIN (graduates at 2 SOL): CBDGW9yfMW2vW9CvNGyMRUvY1oTNc8g5QfMKJakE1ufaDUp2kW2yXDQ3U9trp69SYzzzHv9ZHcKgKPCTzHGZ8XB
- Buy 1 SOL: 5YpANa5MQgG87iCejddWsbkdgUe8FDT518nR6EMxUM5tjzVyT1ut8Qwz3mKxq8vAroo9PyKszCwDqAv5Bxjaeeky
- Buy 3 SOL (clipped): za2Ct5vfouYZ54x8AT8kuPcJjYStoLkgWZjx6vURBAzBBWbRGmeb69iLEcSn1qyBvpH7Yg3ukUQPvaC3Yib2SDe
- Redeem 5,000,000 to bcrt1pr8j9kf3hxnlpse74ec99d9u5kxkqjudhec50dddcrd0tjetwn2wslyhff6: jiBi4SkE39GGLHtacT2iYGSiJ5zCr92AUNLrKG3YvJqXZgSN9iDz1xiffNKRzxYCXxdxabaefdQuMF34AN4budh
- Order settled with Bitcoin txid b1ab345c6ddb133c3f43262641f821517796d543304f581620fff1ccb1875a9c
- Lock: sent 2,000,000 to deposit address bcrt1pdmujvet5cg92eck5kcpr8txdmgvj2tcvzm2f7gwxttxrxh5pctjqjs3yn0: "ee9da38d0f61a17969ea935944daab2c6eee1df872c239a83c7f9daeec424486"
