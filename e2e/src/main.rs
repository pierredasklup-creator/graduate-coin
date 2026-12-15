//! Phase 1 end-to-end run: launch a coin on Solana, fill its curve, etch the Rune on a
//! Bitcoin regtest chain with ord, then redeem (burn SPL -> receive Rune), lock
//! (send Rune -> mint SPL), refund an expired order, and check reserve == supply.
//!
//! Needs `bitcoind`, `bitcoin-cli` and `ord` (set BITCOIND, BITCOIN_CLI, ORD to override).
//! Writes REPORT.md and report.json to $OUT_DIR (default ./e2e-report). Exits 1 on failure.

use anyhow::{anyhow, bail, Result};
use graduate::{sellable, unit, virtual_tokens, GRAD_SOL, ORDER_OPEN, ORDER_REFUNDED, ORDER_SETTLED, VIRTUAL_SOL};
use graduate_e2e::{btc::Btc, report::Report, sol::{txid_bytes, Sol, TxFail}};
use solana_sdk::{native_token::LAMPORTS_PER_SOL, signature::{Keypair, Signer}};
use std::path::PathBuf;

const RUNE: &str = "GRADUATE•TEST•COIN";
const SUPPLY: u64 = 1_000_000_000;
const DECIMALS: u8 = 6;

const SIGIL: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#07060a"/><circle cx="50" cy="50" r="40" fill="none" stroke="#f7931a" stroke-width="2"/><path d="M50 18 L82 34 L50 50 L18 34 Z" fill="#f7931a"/><path d="M30 42 V58 C30 68 70 68 70 58 V42 L50 52 Z" fill="#efe3cc"/><rect x="74" y="56" width="8" height="8" fill="#ffd28a"/></svg>"##;

fn sol_str(lamports: u64) -> String {
    format!("{:.3} SOL", lamports as f64 / LAMPORTS_PER_SOL as f64)
}
fn tokens(base: u128) -> String {
    let whole = base / unit(DECIMALS) as u128;
    let s = whole.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}
fn mcap_sol(real_sol: u64, sold: u64, supply: u64) -> f64 {
    let vsol = (VIRTUAL_SOL + real_sol) as f64 / LAMPORTS_PER_SOL as f64;
    let vtok = (virtual_tokens(supply) - sold as u128) as f64;
    vsol / vtok * supply as f64
}
fn expect_fail(r: std::result::Result<String, TxFail>, code: u32) -> (bool, String) {
    match r {
        Ok(sig) => (false, format!("unexpectedly succeeded ({sig})")),
        Err(TxFail::Custom(c)) if c == code => (true, format!("rejected with program error {c}")),
        Err(e) => (false, format!("rejected for the wrong reason: {e}")),
    }
}

async fn run(r: &mut Report, out: &PathBuf) -> Result<()> {
    let (creator, worker, alice, bob, carol, dave, mint_kp) =
        (Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new());
    let mint = mint_kp.pubkey();
    let mut sol = Sol::start(&[&creator, &worker, &alice, &bob, &carol, &dave], 1_000).await?;
    let chain_dir = out.join("chain");
    let _ = std::fs::remove_dir_all(&chain_dir);
    let mut btc = Btc::new(chain_dir.clone());
    btc.start()?;

    r.meta("Solana runtime", "solana-program-test (real SVM, SPL Token + ATA programs)");
    r.meta("Graduate program id", sol.program_id.to_string());
    r.meta("Bitcoin", format!("{} (regtest)", btc.core_version()));
    r.meta("Runes indexer and wallet", btc.ord_version());
    r.meta("Rune", RUNE);
    r.meta("Supply", format!("{} at {} decimals", tokens(SUPPLY as u128 * unit(DECIMALS) as u128), DECIMALS));

    // ---------------- 1. launch ----------------
    let sig = sol.launch(&creator, &mint_kp, SUPPLY, DECIMALS, RUNE, &worker.pubkey()).await.map_err(|e| anyhow!("launch: {e}"))?;
    r.step("solana", "Launch coin, mint full supply to curve vault", sig, format!("mint {mint}"));
    let supply = sol.mint_supply(&mint).await?;
    r.check("Full supply minted at launch", supply == SUPPLY * unit(DECIMALS), tokens(supply as u128));
    let bad = Keypair::new();
    let (ok, d) = expect_fail(sol.launch(&creator, &bad, SUPPLY, DECIMALS, "SHORT•NAME", &worker.pubkey()).await, 1);
    r.check("Rune name under 13 letters is refused at launch", ok, d);

    // ---------------- 2. trade the curve ----------------
    let plan: [(&Keypair, &str, u64); 5] = [(&alice, "alice", 10), (&bob, "bob", 15), (&carol, "carol", 25), (&dave, "dave", 20), (&alice, "alice", 30)];
    for (i, (who, name, s)) in plan.iter().enumerate() {
        let sig = sol.buy(who, &mint, s * LAMPORTS_PER_SOL).await.map_err(|e| anyhow!("buy: {e}"))?;
        let c = sol.curve(&mint).await?;
        r.step("solana", format!("Buy: {name} pays {s} SOL"), sig, format!("raised {} · mcap {:.1} SOL{}", sol_str(c.real_sol), mcap_sol(c.real_sol, c.tokens_sold, c.supply), if c.graduated { " · GRADUATED" } else { "" }));
        if i == 1 {
            let held = sol.token_balance(&bob.pubkey(), &mint).await?;
            let sig = sol.sell(&bob, &mint, held / 2).await.map_err(|e| anyhow!("sell: {e}"))?;
            let c = sol.curve(&mint).await?;
            r.step("solana", "Sell: bob sells half back to the curve", sig, format!("{} tokens · raised now {}", tokens((held / 2) as u128), sol_str(c.real_sol)));
        }
        if c.graduated {
            break;
        }
    }
    let c = sol.curve(&mint).await?;
    r.check("Curve graduates at exactly 80 SOL", c.graduated && c.real_sol == GRAD_SOL, sol_str(c.real_sol));
    r.check("Exactly 80% of supply sold on the curve", c.tokens_sold == sellable(c.supply), tokens(c.tokens_sold as u128));
    let (ok, d) = expect_fail(sol.buy(&bob, &mint, LAMPORTS_PER_SOL).await, 3);
    r.check("Buying after graduation is refused", ok, d);

    // ---------------- 3. etch the Rune on Bitcoin ----------------
    for w in ["reserve", "user"] {
        btc.create_wallet(w)?;
    }
    let reserve_addr = btc.receive("reserve")?;
    let user_addr = btc.receive("user")?;
    let t = btc.fund(&reserve_addr, "10")?;
    r.step("bitcoin", "Fund reserve wallet (10 BTC)", t, reserve_addr.clone());
    let t = btc.fund(&user_addr, "2")?;
    r.step("bitcoin", "Fund user's Taproot wallet (2 BTC)", t, user_addr.clone());

    std::fs::write(chain_dir.join("sigil.svg"), SIGIL)?;
    let batch = format!(
        "mode: separate-outputs\netching:\n  rune: {RUNE}\n  divisibility: {DECIMALS}\n  premine: '{SUPPLY}'\n  supply: '{SUPPLY}'\n  symbol: '¤'\n  turbo: false\ninscriptions:\n  - file: {}\n",
        chain_dir.join("sigil.svg").display()
    );
    let batch_path = chain_dir.join("etch.yaml");
    std::fs::write(&batch_path, batch)?;
    let etched = btc.etch("reserve", batch_path.to_str().unwrap())?;
    let commit = etched["commit"].as_str().unwrap_or_default().to_string();
    let reveal = etched["reveal"].as_str().ok_or_else(|| anyhow!("no reveal txid in {etched}"))?.to_string();
    r.step("bitcoin", "Etch: commit transaction (name commitment)", commit.clone(), "matured 6 blocks before reveal");
    r.step("bitcoin", "Etch: reveal transaction (Runestone in OP_RETURN)", reveal.clone(), format!("rune {}", etched["rune"]["rune"].as_str().unwrap_or(RUNE)));
    r.check("Reveal transaction confirmed", btc.confirmations(&reveal)? >= 1, format!("{} confirmations", btc.confirmations(&reveal)?));
    let entry = btc.ord_json(&format!("/rune/{}", RUNE.replace('•', "")));
    if let Some(e) = entry.as_ref().and_then(|v| v.get("entry")) {
        let premine = e.get("premine").map(|p| graduate_e2e::btc::parse_amount(p, 0).unwrap_or(0)).unwrap_or(0);
        r.check(
            "ord indexes the Rune with the right supply and divisibility",
            premine == SUPPLY as u128 * unit(DECIMALS) as u128 && e["divisibility"].as_u64() == Some(DECIMALS as u64),
            format!("{} · premine {} · divisibility {} · etched in block {}", e["spaced_rune"].as_str().unwrap_or("?"), tokens(premine), e["divisibility"], e["block"]),
        );
    } else {
        r.meta("ord JSON API", "not available; Rune verified from wallet balance only");
    }
    let held = btc.rune_balance("reserve", RUNE, DECIMALS as u32)?;
    r.check("Reserve holds the full Rune supply", held == supply as u128, tokens(held));

    let sig = sol.record_etch(&worker, &mint, txid_bytes(&reveal)?).await.map_err(|e| anyhow!("record etch: {e}"))?;
    r.step("solana", "Worker records the etch txid on the curve", sig, short(&reveal));
    r.check("Curve marked as etched", sol.curve(&mint).await?.etched, "redeem and lock now open");

    // ---------------- 4. redeem: burn SPL -> receive Rune ----------------
    let amount = 5_000_000 * unit(DECIMALS);
    let before = sol.token_balance(&alice.pubkey(), &mint).await?;
    let sig = sol.open_redeem(&alice, &mint, amount, &user_addr, 1).await.map_err(|e| anyhow!("open redeem: {e}"))?;
    r.step("solana", "Redeem: alice burns 5,000,000 SPL", sig, format!("to {user_addr}"));
    let order_key = sol.order_key(&mint, &alice.pubkey(), 1);
    let order = sol.order(&order_key).await?;
    r.check("SPL burned and supply reduced", sol.token_balance(&alice.pubkey(), &mint).await? == before - amount && sol.mint_supply(&mint).await? == supply - amount, tokens((supply - amount) as u128));
    let paid = btc.send_rune("reserve", &order.btc_addr, amount / unit(DECIMALS), RUNE)?;
    btc.mine(1)?;
    r.step("bitcoin", "Reserve pays the Rune to the order's Taproot address", paid.clone(), "Runestone edict, 1 confirmation");
    let (ok, d) = expect_fail(sol.settle(&bob, &mint, &order_key, txid_bytes(&paid)?).await, 8);
    r.check("Only the worker can settle an order", ok, d);
    let sig = sol.settle(&worker, &mint, &order_key, txid_bytes(&paid)?).await.map_err(|e| anyhow!("settle: {e}"))?;
    r.step("solana", "Worker settles the order with the Bitcoin txid", sig, short(&paid));
    let o = sol.order(&order_key).await?;
    r.check("Order settled with payout txid recorded", o.status == ORDER_SETTLED && o.btc_txid == txid_bytes(&paid)?, short(&paid));
    let user_runes = btc.rune_balance("user", RUNE, DECIMALS as u32)?;
    r.check("User received the native Rune on Bitcoin", user_runes == amount as u128, tokens(user_runes));

    // ---------------- 5. lock: send Rune -> mint SPL ----------------
    let lock_amount = 2_000_000 * unit(DECIMALS);
    let deposit = btc.receive("reserve")?;
    let reserve_before = btc.rune_balance("reserve", RUNE, DECIMALS as u32)?;
    let dep_tx = btc.send_rune("user", &deposit, lock_amount / unit(DECIMALS), RUNE)?;
    btc.mine(3)?;
    r.step("bitcoin", "Lock: user sends 2,000,000 Runes to the reserve deposit address", dep_tx.clone(), format!("{} confirmations", btc.confirmations(&dep_tx)?));
    let vout = btc.vout_to(&dep_tx, &deposit)?;
    let reserve_after = btc.rune_balance("reserve", RUNE, DECIMALS as u32)?;
    let credited = reserve_after.saturating_sub(reserve_before);
    let mut detail = format!("output {vout} · reserve +{}", tokens(credited));
    if let Some(o) = btc.ord_json(&format!("/output/{dep_tx}:{vout}")) {
        if let Some(runes) = o.get("runes") {
            detail += &format!(" · ord output view: {}", runes);
        }
    }
    r.check("Worker verifies the deposit (3 confirmations, correct amount)", btc.confirmations(&dep_tx)? >= 3 && credited == lock_amount as u128, detail);
    let before = sol.token_balance(&alice.pubkey(), &mint).await?;
    let txb = txid_bytes(&dep_tx)?;
    let sig = sol.mint_locked(&worker, &mint, &alice.pubkey(), lock_amount, txb).await.map_err(|e| anyhow!("mint locked: {e}"))?;
    r.step("solana", "Worker mints 2,000,000 SPL to alice for the deposit", sig, short(&dep_tx));
    r.check("SPL minted for the locked Rune", sol.token_balance(&alice.pubkey(), &mint).await? == before + lock_amount, tokens(lock_amount as u128));
    let (ok, d) = expect_fail(sol.mint_locked(&worker, &mint, &alice.pubkey(), lock_amount, txb).await, 13);
    r.check("The same Bitcoin deposit cannot be minted twice", ok, d);

    // ---------------- 6. refund an order the worker never paid ----------------
    let ramount = 1_000_000 * unit(DECIMALS);
    let before = sol.token_balance(&alice.pubkey(), &mint).await?;
    let sig = sol.open_redeem(&alice, &mint, ramount, &user_addr, 2).await.map_err(|e| anyhow!("open redeem 2: {e}"))?;
    r.step("solana", "Redeem: alice burns 1,000,000 SPL (worker will not pay)", sig, "order 2");
    let o2 = sol.order_key(&mint, &alice.pubkey(), 2);
    let (ok, d) = expect_fail(sol.refund(&bob, &mint, &o2, &alice.pubkey()).await, 12);
    r.check("Refund refused before the 72-hour deadline", ok, d);
    sol.warp_seconds(72 * 3600 + 60).await?;
    let sig = sol.refund(&bob, &mint, &o2, &alice.pubkey()).await.map_err(|e| anyhow!("refund: {e}"))?;
    r.step("solana", "72 hours later: anyone triggers the refund", sig, "order 2");
    let o = sol.order(&o2).await?;
    r.check("Unpaid order refunded in full", o.status == ORDER_REFUNDED && sol.token_balance(&alice.pubkey(), &mint).await? == before, tokens(ramount as u128));
    let _ = ORDER_OPEN;

    // ---------------- 7. proof of reserve ----------------
    let spl_supply = sol.mint_supply(&mint).await?;
    let reserve = btc.rune_balance("reserve", RUNE, DECIMALS as u32)?;
    r.check("Proof of reserve: Rune balance at the reserve equals SPL supply", reserve == spl_supply as u128, format!("reserve {} · SPL supply {}", tokens(reserve), tokens(spl_supply as u128)));
    if !r.passed() {
        bail!("one or more checks failed");
    }
    Ok(())
}

fn short(id: &str) -> String {
    if id.len() > 20 { format!("{}…{}", &id[..8], &id[id.len() - 8..]) } else { id.to_string() }
}

#[tokio::main]
async fn main() {
    let out = PathBuf::from(std::env::var("OUT_DIR_REPORT").unwrap_or_else(|_| "e2e-report".into()));
    let mut r = Report::default();
    let res = run(&mut r, &out).await;
    let err = res.as_ref().err().map(|e| format!("{e:#}"));
    if let Some(e) = &err {
        eprintln!("ERROR: {e}");
    }
    r.write(&out, "Graduate phase 1: end-to-end test", err.as_deref()).expect("write report");
    println!("\nReport written to {}", out.join("REPORT.md").display());
    if err.is_some() || !r.passed() {
        std::process::exit(1);
    }
}
