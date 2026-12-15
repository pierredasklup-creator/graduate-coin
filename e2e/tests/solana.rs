//! Solana-only checks of the Graduate program in the real Solana runtime.
//! Bitcoin txids are stand-ins here; the full run (`cargo run --bin e2e`) uses real ones.

use graduate::{sellable, unit, GRAD_SOL, ORDER_OPEN, ORDER_REFUNDED, ORDER_SETTLED};
use graduate_e2e::sol::{Sol, TxFail};
use solana_sdk::{native_token::LAMPORTS_PER_SOL, signature::{Keypair, Signer}};

const RUNE: &str = "GRADUATE•TEST•COIN";

fn code(r: Result<String, TxFail>) -> Option<u32> {
    match r {
        Err(TxFail::Custom(c)) => Some(c),
        _ => None,
    }
}

#[tokio::test]
async fn full_curve_redeem_lock_refund() {
    let (creator, worker, a, b, mint_kp) = (Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new());
    let mint = mint_kp.pubkey();
    let mut s = Sol::start(&[&creator, &worker, &a, &b], 1_000).await.unwrap();
    let u = unit(6);

    // invalid name refused
    let bad = Keypair::new();
    assert_eq!(code(s.launch(&creator, &bad, 1_000_000_000, 6, "SHORT•NAME", &worker.pubkey()).await), Some(1));

    s.launch(&creator, &mint_kp, 1_000_000_000, 6, RUNE, &worker.pubkey()).await.unwrap();
    assert_eq!(s.mint_supply(&mint).await.unwrap(), 1_000_000_000 * u);

    // redeem before graduation is refused
    assert_eq!(code(s.record_etch(&worker, &mint, [9; 32]).await), Some(4));

    s.buy(&a, &mint, 30 * LAMPORTS_PER_SOL).await.unwrap();
    let held = s.token_balance(&a.pubkey(), &mint).await.unwrap();
    assert!(held > 0);
    let sol_before = s.ctx.banks_client.get_balance(a.pubkey()).await.unwrap();
    s.sell(&a, &mint, held / 3).await.unwrap();
    assert!(s.ctx.banks_client.get_balance(a.pubkey()).await.unwrap() > sol_before, "seller received SOL");

    s.buy(&b, &mint, 40 * LAMPORTS_PER_SOL).await.unwrap();
    s.buy(&a, &mint, 60 * LAMPORTS_PER_SOL).await.unwrap(); // clipped at the threshold
    let c = s.curve(&mint).await.unwrap();
    assert!(c.graduated);
    assert_eq!(c.real_sol, GRAD_SOL);
    assert_eq!(c.tokens_sold, sellable(c.supply));
    assert_eq!(code(s.buy(&b, &mint, LAMPORTS_PER_SOL).await), Some(3));

    // only the worker can record the etch, and only once
    assert_eq!(code(s.record_etch(&a, &mint, [7; 32]).await), Some(8));
    s.record_etch(&worker, &mint, [7; 32]).await.unwrap();
    assert_eq!(code(s.record_etch(&worker, &mint, [7; 32]).await), Some(6));

    // redeem
    let addr = "bcrt1pqqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9ccrydpk8qarc0sjsffyp";
    let before = s.token_balance(&a.pubkey(), &mint).await.unwrap();
    assert_eq!(code(s.open_redeem(&a, &mint, 100 * u, addr, 1).await), Some(9), "below minimum");
    assert_eq!(code(s.open_redeem(&a, &mint, 20_000 * u, "bc1qnotataproot", 1).await), Some(10), "not taproot");
    s.open_redeem(&a, &mint, 5_000_000 * u, addr, 1).await.unwrap();
    assert_eq!(s.token_balance(&a.pubkey(), &mint).await.unwrap(), before - 5_000_000 * u);
    let o1 = s.order_key(&mint, &a.pubkey(), 1);
    assert_eq!(s.order(&o1).await.unwrap().status, ORDER_OPEN);
    assert_eq!(code(s.settle(&b, &mint, &o1, [1; 32]).await), Some(8));
    s.settle(&worker, &mint, &o1, [1; 32]).await.unwrap();
    assert_eq!(s.order(&o1).await.unwrap().status, ORDER_SETTLED);
    assert_eq!(code(s.settle(&worker, &mint, &o1, [1; 32]).await), Some(11), "cannot settle twice");

    // lock
    let before = s.token_balance(&b.pubkey(), &mint).await.unwrap();
    s.mint_locked(&worker, &mint, &b.pubkey(), 2_000_000 * u, [2; 32]).await.unwrap();
    assert_eq!(s.token_balance(&b.pubkey(), &mint).await.unwrap(), before + 2_000_000 * u);
    assert_eq!(code(s.mint_locked(&worker, &mint, &b.pubkey(), 2_000_000 * u, [2; 32]).await), Some(13), "replay");
    assert_eq!(code(s.mint_locked(&a, &mint, &a.pubkey(), 1, [3; 32]).await), Some(8), "only worker");
    assert_eq!(s.receipt(&mint, &[2; 32]).await.unwrap().amount, 2_000_000 * u);

    // refund
    let before = s.token_balance(&a.pubkey(), &mint).await.unwrap();
    s.open_redeem(&a, &mint, 1_000_000 * u, addr, 2).await.unwrap();
    let o2 = s.order_key(&mint, &a.pubkey(), 2);
    assert_eq!(code(s.refund(&b, &mint, &o2, &a.pubkey()).await), Some(12));
    s.warp_seconds(72 * 3600 + 60).await.unwrap();
    s.refund(&b, &mint, &o2, &a.pubkey()).await.unwrap();
    assert_eq!(s.order(&o2).await.unwrap().status, ORDER_REFUNDED);
    assert_eq!(s.token_balance(&a.pubkey(), &mint).await.unwrap(), before);

    // supply accounting: 1e9 - 5e6 burned + 2e6 locked (refund restored)
    assert_eq!(s.mint_supply(&mint).await.unwrap(), (1_000_000_000 - 5_000_000 + 2_000_000) * u);
}

#[tokio::test]
async fn small_test_network_threshold() {
    let (creator, worker, a, mint_kp) = (Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new());
    let mint = mint_kp.pubkey();
    let mut s = Sol::start(&[&creator, &worker, &a], 100).await.unwrap();
    let two = 2 * LAMPORTS_PER_SOL;
    assert_eq!(code(s.launch_with(&creator, &Keypair::new(), 1_000_000_000, 6, RUNE, &worker.pubkey(), 1).await), Some(9), "threshold too small");
    assert_eq!(code(s.launch_named(&creator, &Keypair::new(), 1_000_000_000, 6, RUNE, &worker.pubkey(), two, "Moth", "moth").await), Some(16), "lowercase ticker");
    assert_eq!(code(s.launch_named(&creator, &Keypair::new(), 1_000_000_000, 6, RUNE, &worker.pubkey(), two, "", "MOTH").await), Some(16), "empty name");
    s.launch_named(&creator, &mint_kp, 1_000_000_000, 6, RUNE, &worker.pubkey(), two, "Mempool Moth", "MOTH").await.unwrap();
    let c = s.curve(&mint).await.unwrap();
    assert_eq!((c.name.as_str(), c.ticker.as_str()), ("Mempool Moth", "MOTH"));
    assert!(c.created_at > 0);
    s.buy(&a, &mint, LAMPORTS_PER_SOL).await.unwrap();
    assert!(!s.curve(&mint).await.unwrap().graduated);
    s.buy(&a, &mint, 5 * LAMPORTS_PER_SOL).await.unwrap(); // clipped at 2 SOL
    let c = s.curve(&mint).await.unwrap();
    assert!(c.graduated);
    assert_eq!(c.real_sol, two);
    assert_eq!(c.tokens_sold, sellable(c.supply));
}
