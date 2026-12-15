# Graduate phase 1: end-to-end test

**Result: PASS**  
19 of 19 checks passed.

| Setting | Value |
| --- | --- |
| Solana runtime | `solana-program-test (real SVM, SPL Token + ATA programs)` |
| Graduate program id | `11157t3sqMV725NVRLrVQbAu98Jjfk1uCKehJnXXQs` |
| Bitcoin | `Bitcoin Core RPC client version v29.0.0 (regtest)` |
| Runes indexer and wallet | `ord 0.23.3` |
| Rune | `GRADUATE•TEST•COIN` |
| Supply | `1,000,000,000 at 6 decimals` |

## Checks

| | Check | Detail |
| --- | --- | --- |
| PASS | Full supply minted at launch | 1,000,000,000 |
| PASS | Rune name under 13 letters is refused at launch | rejected with program error 1 |
| PASS | Curve graduates at exactly 80 SOL | 80.000 SOL |
| PASS | Exactly 80% of supply sold on the curve | 800,000,000 |
| PASS | Buying after graduation is refused | rejected with program error 3 |
| PASS | Reveal transaction confirmed | 1 confirmations |
| PASS | ord indexes the Rune with the right supply and divisibility | GRADUATE•TEST•COIN · premine 1,000,000,000 · divisibility 6 · etched in block 110 |
| PASS | Reserve holds the full Rune supply | 1,000,000,000 |
| PASS | Curve marked as etched | redeem and lock now open |
| PASS | SPL burned and supply reduced | 995,000,000 |
| PASS | Only the worker can settle an order | rejected with program error 8 |
| PASS | Order settled with payout txid recorded | 102bf40f…899fbd2f |
| PASS | User received the native Rune on Bitcoin | 5,000,000 |
| PASS | Worker verifies the deposit (3 confirmations, correct amount) | output 2 · reserve +2,000,000 · ord output view: {"GRADUATE•TEST•COIN":{"amount":2000000000000,"divisibility":6,"symbol":"¤"}} |
| PASS | SPL minted for the locked Rune | 2,000,000 |
| PASS | The same Bitcoin deposit cannot be minted twice | rejected with program error 13 |
| PASS | Refund refused before the 72-hour deadline | rejected with program error 12 |
| PASS | Unpaid order refunded in full | 1,000,000 |
| PASS | Proof of reserve: Rune balance at the reserve equals SPL supply | reserve 997,000,000 · SPL supply 997,000,000 |

## Steps, in order

| Chain | Action | Transaction | Detail |
| --- | --- | --- | --- |
| solana | Launch coin, mint full supply to curve vault | `2vpJHvrd1pPAVzJRhQBr8RuwucwgpSxYpQRZa2nymVfinwVDme8nhmrVPuFgWLC2CxzwSUd5jW5fHRrsvDogeakm` | mint 5pDfwJUF9M9P77DCokW1JHr7rhMXgdehwV9p5hGxsAGB |
| solana | Buy: alice pays 10 SOL | `22TPJQAZops7rjSVKEXeoZnuxPPESkTrjdfeAfSyhiEmGbgJVXDAKRU3bWUmC7tvJVCkVbrcttB2Pnnzx6Tpuf3s` | raised 9.900 SOL · mcap 47.5 SOL |
| solana | Buy: bob pays 15 SOL | `5MuaWyGLcDM9SfJrsnwXACCaw17sq2HNDk5jMdCBz9hiNvvsCA95BBXcP3kdraKoXdnUrZeiP3yEMNyeJFwaN75i` | raised 24.750 SOL · mcap 92.0 SOL |
| solana | Sell: bob sells half back to the curve | `2QohjNSSxb8zeYuy5nygj9PyUvAmrNqynxpKEiYRVXR8M5UC2W1zWpSSMGRT9aaizffHYDn6phMdr3mmt3v6RMET` | 112,309,519 tokens · raised now 16.109 SOL |
| solana | Buy: carol pays 25 SOL | `4DfGcjCmzhVHPqk32HQGgAQUB5kAXhZxVZaqFUSfD3W3oD4WT6mSkwbNa7zDAHAkuoHnfsow36BBiSzyHyKXPyor` | raised 40.859 SOL · mcap 156.8 SOL |
| solana | Buy: dave pays 20 SOL | `sdLSCbWmkcVikSHWLt5M83d1ikyJgz4V5uVNHaneSu8cfL6mFG6bZsjqDLaM7kBcvfZBmwrQ6ydsscGw5rco8PN` | raised 60.659 SOL · mcap 259.9 SOL |
| solana | Buy: alice pays 30 SOL | `5Z14RBWGVsCagMc7haV8zE2N1JN6Xt2TyuJ57G9ZQZBuwhC8jC2UYsDtD1mj9yR7GoHCvvsSEV1zse3NnyzdX2ya` | raised 80.000 SOL · mcap 385.7 SOL · GRADUATED |
| bitcoin | Fund reserve wallet (10 BTC) | `e29dfea37bcf78ac8b743cb623777ec3da50dfd70c26fd216882e1bdea237343` | bcrt1pug6t2jsvfelucx669quf802j5sxszudq4jawvr972skv02xs0rmsjh5w59 |
| bitcoin | Fund user's Taproot wallet (2 BTC) | `767f088c4c006d1eb49e8416b5b028fd550255f5df539463ad91bd4d3096bdff` | bcrt1pe8ltypunktexg0sjdy55m5dcdr2rky5rsrqggezkpzrz3069xznqtrd9fr |
| bitcoin | Etch: commit transaction (name commitment) | `5eb8ccb4ad90831c5598f019bcbae47df9cb622a0ef16083fef35c80e978c4f3` | matured 6 blocks before reveal |
| bitcoin | Etch: reveal transaction (Runestone in OP_RETURN) | `75007cd2ff06a1a388926093016a4d7be8356ab8df79366b723f545109e0787a` | rune GRADUATE•TEST•COIN |
| solana | Worker records the etch txid on the curve | `35PvbTwdXPwFNVvudxzLbWhsWDMENNM1ASkQMrAu6ZiGnZ5tyD1vg7dZsq3416YFJAAjyh3CKNbzhP4sAf7PeZoo` | 75007cd2…09e0787a |
| solana | Redeem: alice burns 5,000,000 SPL | `57uiY5U3DcRBXug6CWfeDEbRxGcXngGKsbH58vbb2eMTn789mED8MZJYfqMuskXmBY9rpmpuFUXM43KyPaBQ9naE` | to bcrt1pe8ltypunktexg0sjdy55m5dcdr2rky5rsrqggezkpzrz3069xznqtrd9fr |
| bitcoin | Reserve pays the Rune to the order's Taproot address | `102bf40fc00bd42fc19634d43a3ac732509159be372fc09cca369947899fbd2f` | Runestone edict, 1 confirmation |
| solana | Worker settles the order with the Bitcoin txid | `619J4sQ4PjLZrHkvvZAJufqDDVmovxTJJEAjgHq4amJuegsfiPeSaa2GcxRoMpUatGHxzY6oxzfqwADVdZyv2qSe` | 102bf40f…899fbd2f |
| bitcoin | Lock: user sends 2,000,000 Runes to the reserve deposit address | `70823268071f4f3a167691eb92d509850a6d6b50f8c67843f2585db405d65256` | 3 confirmations |
| solana | Worker mints 2,000,000 SPL to alice for the deposit | `5mWXyyyMFUXAH1ruC2dJfxgjsepSzsJePFJvnSZdcrpuBBVD4w5nAgHP2fZa3Fj41wq9GZjH5mi2JyPBekYjAAck` | 70823268…05d65256 |
| solana | Redeem: alice burns 1,000,000 SPL (worker will not pay) | `VJYdkPyacj5JadpLEZoTLFMv1np2X38XH4CUUaBUi1peAUNbzXj1wACb3YEKeCPfSK4fZhAALdVWqRJ8b44MY7S` | order 2 |
| solana | 72 hours later: anyone triggers the refund | `5T1NeALwhNKdZth8gaWMabe6aC4AEppowFzQYCMDCdRWnXtkGy4PYGDr8qYtkABZpEURusr4ubxLB3xvw9ECF5eJ` | order 2 |
