//! The worker loop: etch graduated coins, pay open redeem orders, credit Rune deposits.

use crate::{btc::{format_amount, Btc}, chain::{txid_bytes, Chain}, config::Config, db::Db};
use anyhow::Result;
use graduate::{ix, unit, Curve, ORDER_OPEN};
use serde_json::Value;
use solana_sdk::{pubkey::Pubkey, signature::Signer};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub struct State {
    pub cfg: Config,
    pub db: Db,
    pub btc: Btc,
    pub chain: Chain,
    pub etching_busy: AtomicBool,
}

pub fn log(msg: impl AsRef<str>) {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    println!("[{t}] {}", msg.as_ref());
}

/// Run blocking Bitcoin/ord work off the async runtime.
pub async fn blk<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task panicked")
}

fn plain(rune: &str) -> String {
    rune.replace('•', "")
}

const SIGIL: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#07060a"/><circle cx="50" cy="50" r="40" fill="none" stroke="#f7931a" stroke-width="2"/><path d="M50 18 L82 34 L50 50 L18 34 Z" fill="#f7931a"/><path d="M30 42 V58 C30 68 70 68 70 58 V42 L50 52 Z" fill="#efe3cc"/><rect x="74" y="56" width="8" height="8" fill="#ffd28a"/></svg>"##;

pub async fn tick(st: &Arc<State>) -> Result<()> {
    let b = st.btc.clone();
    if !blk(move || b.ord_synced()).await {
        log("waiting for Bitcoin Core and ord to reach the chain tip");
        return Ok(());
    }
    let curves = st.chain.curves().await?;
    etch_graduated(st, &curves).await?;
    pay_redeems(st, &curves).await?;
    credit_deposits(st, &curves).await?;
    Ok(())
}

// ---------------- etching ----------------
async fn etch_graduated(st: &Arc<State>, curves: &[(Pubkey, Curve)]) -> Result<()> {
    for (mint, c) in curves.iter().filter(|(_, c)| c.graduated && !c.etched) {
        let m = mint.to_string();
        match st.db.etching(&m)? {
            None => {
                if st.etching_busy.load(Ordering::SeqCst) {
                    continue;
                }
                let (b, r) = (st.btc.clone(), c.rune.clone());
                let name = if blk(move || b.rune_entry(&r)).await.is_none() {
                    c.rune.clone()
                } else {
                    let alt = format!("{}•G", c.rune);
                    let (b, a) = (st.btc.clone(), alt.clone());
                    if blk(move || b.rune_entry(&a)).await.is_some() {
                        log(format!("{m}: rune {} and fallback {alt} are both taken; needs operator", c.rune));
                        continue;
                    }
                    log(format!("{m}: rune {} already etched by someone else, using {alt}", c.rune));
                    alt
                };
                if st.db.insert_etching(&m, &name)? {
                    spawn_etch(st.clone(), m, name, c.clone(), false);
                }
            }
            Some(e) if (e.status == "etching" || e.status == "failed") && !st.etching_busy.load(Ordering::SeqCst) => {
                // Restarted mid-etch, or retrying a failure: resume first so nothing is etched twice.
                spawn_etch(st.clone(), m, e.rune, c.clone(), true);
            }
            Some(e) if e.status == "revealed" => {
                let txid = e.reveal_txid.clone().unwrap_or_default();
                let (b, t) = (st.btc.clone(), txid.clone());
                if blk(move || b.confirmations(&t)).await.unwrap_or(0) >= 1 {
                    let ix = ix::record_etch(&st.chain.program_id, &st.chain.worker.pubkey(), mint, txid_bytes(&txid)?);
                    match st.chain.send(&[ix], &[]).await {
                        Ok(sig) => {
                            log(format!("{m}: etch recorded on Solana {sig}"));
                            st.db.update_etching(&m, "recorded", None, None, Some(&sig.to_string()), None)?;
                        }
                        Err(err) => log(format!("{m}: record_etch failed: {err}")),
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn spawn_etch(st: Arc<State>, mint: String, rune: String, c: Curve, resume_first: bool) {
    st.etching_busy.store(true, Ordering::SeqCst);
    tokio::spawn(async move {
        log(format!("{mint}: etching {rune} ({})", if resume_first { "resume/retry" } else { "new" }));
        let (b, cfg, r, m) = (st.btc.clone(), st.cfg.clone(), rune.clone(), mint.clone());
        let res = blk(move || -> Result<(Option<String>, String)> {
            if resume_first {
                if let Ok(v) = b.resume(&cfg.reserve_wallet) {
                    if let Some(e) = find_etching(&v["etchings"], &r) {
                        return Ok(e);
                    }
                }
            }
            let dir = cfg.data_dir.join("etch");
            std::fs::create_dir_all(&dir)?;
            let svg = dir.join(format!("{m}.svg"));
            std::fs::write(&svg, SIGIL)?;
            let whole = c.supply / unit(c.decimals);
            let yaml = format!(
                "mode: separate-outputs\netching:\n  rune: {r}\n  divisibility: {}\n  premine: '{whole}'\n  supply: '{whole}'\n  symbol: '¤'\n  turbo: false\ninscriptions:\n  - file: {}\n",
                c.decimals,
                svg.display()
            );
            let path = dir.join(format!("{m}.yaml"));
            std::fs::write(&path, yaml)?;
            let out = b.etch(&cfg.reserve_wallet, path.to_str().unwrap_or_default())?;
            Ok((out["commit"].as_str().map(str::to_string), out["reveal"].as_str().unwrap_or_default().to_string()))
        })
        .await;
        match res {
            Ok((commit, reveal)) if !reveal.is_empty() => {
                log(format!("{mint}: reveal broadcast {reveal}"));
                let _ = st.db.update_etching(&mint, "revealed", commit.as_deref(), Some(&reveal), None, None);
            }
            Ok(_) => {
                let _ = st.db.update_etching(&mint, "failed", None, None, None, Some("ord returned no reveal txid"));
            }
            Err(e) => {
                log(format!("{mint}: etch failed: {e:#}"));
                let _ = st.db.update_etching(&mint, "failed", None, None, None, Some(&format!("{e:#}")));
            }
        }
        st.etching_busy.store(false, Ordering::SeqCst);
    });
}

fn find_etching(list: &Value, rune: &str) -> Option<(Option<String>, String)> {
    list.as_array()?.iter().find(|e| e["rune"]["rune"].as_str().map(plain) == Some(plain(rune))).map(|e| {
        (e["commit"].as_str().map(str::to_string), e["reveal"].as_str().unwrap_or_default().to_string())
    })
}

// ---------------- redeem payouts ----------------
async fn pay_redeems(st: &Arc<State>, curves: &[(Pubkey, Curve)]) -> Result<()> {
    let orders = st.chain.orders().await?;
    for (key, o) in orders.iter().filter(|(_, o)| o.status == ORDER_OPEN) {
        let Some((mint, c)) = st.chain.mint_for_curve(curves, &o.curve) else { continue };
        let Some(e) = st.db.etching(&mint.to_string())?.filter(|e| e.status == "recorded") else { continue };
        let k = key.to_string();
        let existing = st.db.payout(&k)?;
        match existing.as_ref().map(|p| p.status.as_str()) {
            None | Some("retry") => {
                if existing.is_none() {
                    let (b, a) = (st.btc.clone(), o.btc_addr.clone());
                    if !blk(move || b.is_taproot(&a)).await {
                        st.db.claim_payout(&k, &mint.to_string(), &o.user.to_string(), o.amount, &o.btc_addr, "invalid_address")?;
                        log(format!("order {k}: {} is not a Taproot address on this network; user can refund after the deadline", o.btc_addr));
                        continue;
                    }
                    if !st.db.claim_payout(&k, &mint.to_string(), &o.user.to_string(), o.amount, &o.btc_addr, "sending")? {
                        continue;
                    }
                } else {
                    st.db.update_payout(&k, "sending", None, None, None)?;
                }
                let amount = format_amount(o.amount, c.decimals as u32);
                let (b, w, a, r, amt) = (st.btc.clone(), st.cfg.reserve_wallet.clone(), o.btc_addr.clone(), e.rune.clone(), amount.clone());
                match blk(move || b.send_rune(&w, &a, &amt, &r)).await {
                    Ok(txid) => {
                        log(format!("order {k}: paid {amount} {} to {} in {txid}", e.rune, o.btc_addr));
                        st.db.update_payout(&k, "sent", Some(&txid), None, None)?;
                    }
                    Err(err) => {
                        log(format!("order {k}: payout failed, will retry: {err:#}"));
                        st.db.update_payout(&k, "retry", None, None, Some(&format!("{err:#}")))?;
                    }
                }
            }
            Some("sent") => {
                let p = existing.unwrap();
                let txid = p.txid.unwrap_or_default();
                let (b, t) = (st.btc.clone(), txid.clone());
                if blk(move || b.confirmations(&t)).await.unwrap_or(0) >= 1 {
                    let ix = ix::settle(&st.chain.program_id, &st.chain.worker.pubkey(), mint, key, txid_bytes(&txid)?);
                    match st.chain.send(&[ix], &[]).await {
                        Ok(sig) => {
                            log(format!("order {k}: settled {sig}"));
                            st.db.update_payout(&k, "settled", None, Some(&sig.to_string()), None)?;
                        }
                        Err(err) => log(format!("order {k}: settle failed: {err}")),
                    }
                }
            }
            Some("sending") => {
                // The process stopped between claiming and recording a txid: never pay twice blindly.
                st.db.update_payout(&k, "needs_review", None, None, Some("stopped during payout; check the reserve wallet before retrying"))?;
            }
            _ => {}
        }
    }
    Ok(())
}

// ---------------- deposits (lock) ----------------
async fn credit_deposits(st: &Arc<State>, curves: &[(Pubkey, Curve)]) -> Result<()> {
    let mut runes: HashMap<String, (Pubkey, u8, String)> = HashMap::new();
    for e in st.db.etchings()?.into_iter().filter(|e| e.status == "recorded") {
        if let Ok(m) = Pubkey::from_str(&e.mint) {
            if let Some((_, c)) = curves.iter().find(|(k, _)| *k == m) {
                runes.insert(plain(&e.rune), (m, c.decimals, e.rune.clone()));
            }
        }
    }
    if runes.is_empty() {
        return Ok(());
    }
    for (addr, wallet) in st.db.deposit_addresses()? {
        let (b, a) = (st.btc.clone(), addr.clone());
        let outputs: Vec<Value> = blk(move || b.address_outputs(&a).iter().filter_map(|op| b.output(op)).collect()).await;
        let mut agg: HashMap<(String, Pubkey), (u64, u32, String)> = HashMap::new();
        for o in outputs {
            let txid = o["transaction"].as_str().unwrap_or_default().to_string();
            let confs = o["confirmations"].as_u64().unwrap_or(0) as u32;
            if let Some(map) = o["runes"].as_object() {
                for (name, pile) in map {
                    if let Some((mint, _dec, spaced)) = runes.get(&plain(name)) {
                        let amount = pile["amount"].as_u64().unwrap_or(0);
                        let e = agg.entry((txid.clone(), *mint)).or_insert((0, confs, spaced.clone()));
                        e.0 += amount;
                        e.1 = e.1.min(confs);
                    }
                }
            }
        }
        for ((txid, mint), (amount, confs, rune)) in agg {
            let m = mint.to_string();
            if let Some(c) = st.db.credit(&txid, &m)? {
                if c.status != "pending" {
                    continue;
                }
            }
            st.db.upsert_pending_credit(&txid, &m, &rune, amount, &wallet, confs)?;
            if confs < st.cfg.deposit_confs || amount == 0 || !st.db.claim_credit(&txid, &m)? {
                continue;
            }
            let Ok(recipient) = Pubkey::from_str(&wallet) else { continue };
            let w = st.chain.worker.pubkey();
            let ixs = [ix::create_ata_idempotent(&w, &recipient, &mint), ix::mint_locked(&st.chain.program_id, &w, &mint, &recipient, amount, txid_bytes(&txid)?)];
            match st.chain.send(&ixs, &[]).await {
                Ok(sig) => {
                    log(format!("deposit {txid}: minted {amount} base units of {m} to {wallet} ({sig})"));
                    st.db.update_credit(&txid, &m, "minted", Some(&sig.to_string()), None)?;
                }
                Err(err) if err.to_string().contains("0xd") => {
                    st.db.update_credit(&txid, &m, "minted", None, Some("already minted (receipt exists)"))?;
                }
                Err(err) => {
                    // mint_locked is idempotent per txid on chain, so retrying is safe.
                    log(format!("deposit {txid}: mint failed, will retry: {err}"));
                    st.db.update_credit(&txid, &m, "pending", None, Some(&err.to_string()))?;
                }
            }
        }
    }
    Ok(())
}
