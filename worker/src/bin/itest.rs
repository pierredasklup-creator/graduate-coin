//! Integration test of the real worker. Plays the user against a local Solana validator
//! (program deployed by the worker itself) and Bitcoin regtest + ord, while
//! `graduate-worker run` does its job in the background. Writes ITEST.md.

use anyhow::{anyhow, bail, Context, Result};
use borsh::BorshDeserialize;
use graduate::{curve_pda, ix, order_pda, unit, Curve, RedeemOrder, ORDER_SETTLED};
use serde_json::{json, Value};
use solana_client::nonblocking::rpc_client::RpcClient;
use solana_sdk::{
    commitment_config::CommitmentConfig,
    native_token::LAMPORTS_PER_SOL,
    program_pack::Pack,
    pubkey::Pubkey,
    signature::{Keypair, Signer},
    transaction::Transaction,
};
use std::process::Command;
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

const RUNE: &str = "GRADUATE•LIVE•TEST•COIN";

fn env(k: &str, d: &str) -> String {
    std::env::var(k).unwrap_or_else(|_| d.to_string())
}

struct Ctx {
    rpc: RpcClient,
    api: String,
    program: Pubkey,
    lines: Vec<String>,
    checks: Vec<(String, bool)>,
}

impl Ctx {
    fn note(&mut self, s: impl Into<String>) {
        let s = s.into();
        println!("{s}");
        self.lines.push(s);
    }
    fn check(&mut self, name: &str, ok: bool, detail: impl Into<String>) {
        let d = detail.into();
        println!("[check] {} {name} {d}", if ok { "PASS" } else { "FAIL" });
        self.checks.push((format!("{name}: {d}"), ok));
    }
    async fn send(&self, ixs: &[solana_sdk::instruction::Instruction], payer: &Keypair, extra: &[&Keypair]) -> Result<String> {
        let bh = self.rpc.get_latest_blockhash().await?;
        let mut s: Vec<&Keypair> = vec![payer];
        s.extend_from_slice(extra);
        let tx = Transaction::new_signed_with_payer(ixs, Some(&payer.pubkey()), &s, bh);
        Ok(self.rpc.send_and_confirm_transaction(&tx).await.map_err(|e| anyhow!("{e}"))?.to_string())
    }
    async fn curve(&self, mint: &Pubkey) -> Result<Curve> {
        let a = self.rpc.get_account(&curve_pda(mint, &self.program).0).await?;
        Ok(Curve::deserialize(&mut &a.data[..])?)
    }
    async fn token_balance(&self, owner: &Pubkey, mint: &Pubkey) -> u64 {
        match self.rpc.get_account(&ix::ata(owner, mint)).await {
            Ok(a) => spl_token::state::Account::unpack(&a.data).map(|t| t.amount).unwrap_or(0),
            Err(_) => 0,
        }
    }
    fn get(&self, path: &str) -> Result<Value> {
        Ok(ureq::get(&format!("{}{}", self.api, path)).timeout(Duration::from_secs(30)).call()?.into_json()?)
    }
    fn post(&self, path: &str, body: Value) -> Result<Value> {
        Ok(ureq::post(&format!("{}{}", self.api, path)).timeout(Duration::from_secs(30)).send_json(body)?.into_json()?)
    }
}

fn cli(args: &[&str]) -> Result<String> {
    let base = [
        "-regtest".to_string(),
        format!("-rpcport={}", env("BTC_RPC_PORT", "18443")),
        format!("-rpcuser={}", env("BITCOIN_RPC_USER", "graduate")),
        format!("-rpcpassword={}", env("BITCOIN_RPC_PASSWORD", "graduate")),
    ];
    let out = Command::new(env("BITCOIN_CLI_BIN", "bitcoin-cli")).args(base).args(args).output()?;
    if !out.status.success() {
        bail!("bitcoin-cli {:?}: {}", args, String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn ord_user(args: &[&str]) -> Result<Value> {
    for _ in 0..15 {
        match ord_user_once(args) {
            Err(e) if e.to_string().contains("blocks behind") || e.to_string().contains("failed to synchronize") => {
                std::thread::sleep(Duration::from_secs(2));
            }
            other => return other,
        }
    }
    ord_user_once(args)
}

fn ord_user_once(args: &[&str]) -> Result<Value> {
    let out = Command::new(env("ORD_BIN", "ord"))
        .args([
            "--chain=regtest".to_string(),
            format!("--bitcoin-rpc-url=http://127.0.0.1:{}", env("BTC_RPC_PORT", "18443")),
            format!("--bitcoin-rpc-username={}", env("BITCOIN_RPC_USER", "graduate")),
            format!("--bitcoin-rpc-password={}", env("BITCOIN_RPC_PASSWORD", "graduate")),
            format!("--data-dir={}", env("ITEST_DATA", "./itest-data")),
            "wallet".into(),
            "--server-url".into(),
            env("ORD_SERVER_URL", "http://127.0.0.1:8080"),
            "--name".into(),
            "user".into(),
        ])
        .args(args)
        .output()?;
    if !out.status.success() {
        bail!("ord wallet user {:?}: {}", args, String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(serde_json::from_slice(&out.stdout)?)
}

fn user_rune_balance() -> u128 {
    ord_user(&["balance"])
        .ok()
        .and_then(|v| {
            v["runes"].as_object().and_then(|m| {
                m.iter().find(|(k, _)| k.replace('•', "") == RUNE.replace('•', "")).map(|(_, v)| v.clone())
            })
        })
        .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| Some(v.to_string())))
        .map(|s| {
            let (w, f) = s.trim_matches('"').split_once('.').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((s.trim_matches('"').to_string(), String::new()));
            let mut f = f;
            while f.len() < 6 {
                f.push('0');
            }
            format!("{w}{f}").parse().unwrap_or(0)
        })
        .unwrap_or(0)
}

async fn wait<F, Fut>(what: &str, secs: u64, mut f: F) -> Result<()>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    let t0 = Instant::now();
    while !f().await {
        if t0.elapsed() > Duration::from_secs(secs) {
            bail!("timed out after {secs}s waiting for {what}");
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    println!("  ({what}: {}s)", t0.elapsed().as_secs());
    Ok(())
}

async fn run(cx: &mut Ctx, mining: Arc<AtomicBool>) -> Result<()> {
    // ---- worker up ----
    let mut status = Value::Null;
    for _ in 0..60 {
        if let Ok(s) = cx.get("/api/status") {
            if s["synced"].as_bool() == Some(true) && s["reserve_funding_address"].is_string() {
                status = s;
                break;
            }
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    if status.is_null() {
        bail!("worker API never reported ready");
    }
    let worker = Pubkey::from_str(status["worker"].as_str().unwrap())?;
    cx.note(format!("Worker {worker}, program {}", cx.program));

    // ---- fund the reserve, keep mining ----
    let _ = cli(&["createwallet", "itest-miner"]);
    let miner = cli(&["-rpcwallet=itest-miner", "getnewaddress"])?;
    cli(&["generatetoaddress", "101", &miner])?;
    let funding = status["reserve_funding_address"].as_str().unwrap().to_string();
    cli(&["-rpcwallet=itest-miner", "sendtoaddress", &funding, "10"])?;
    {
        let (m, run) = (miner.clone(), mining.clone());
        std::thread::spawn(move || {
            while run.load(Ordering::SeqCst) {
                let _ = cli(&["generatetoaddress", "1", &m]);
                std::thread::sleep(Duration::from_secs(3));
            }
        });
    }
    cx.note("Reserve funded with 10 regtest BTC; mining a block every 3 s");

    // ---- launch and graduate on Solana ----
    let (alice, mint_kp) = (Keypair::new(), Keypair::new());
    let mint = mint_kp.pubkey();
    let sig = cx.rpc.request_airdrop(&alice.pubkey(), 50 * LAMPORTS_PER_SOL).await?;
    wait("airdrop", 60, || async { cx.rpc.confirm_transaction(&sig).await.unwrap_or(false) }).await?;
    let s = cx.send(&[ix::launch(&cx.program, &alice.pubkey(), &mint, 1_000_000_000, 6, RUNE, &worker, 2 * LAMPORTS_PER_SOL)], &alice, &[&mint_kp]).await?;
    cx.note(format!("Launch {RUNE} (graduates at 2 SOL): {s}"));
    let create = ix::create_ata_idempotent(&alice.pubkey(), &alice.pubkey(), &mint);
    let s = cx.send(&[create.clone(), ix::buy(&cx.program, &alice.pubkey(), &mint, LAMPORTS_PER_SOL, 0)], &alice, &[]).await?;
    cx.note(format!("Buy 1 SOL: {s}"));
    let s = cx.send(&[ix::buy(&cx.program, &alice.pubkey(), &mint, 3 * LAMPORTS_PER_SOL, 0)], &alice, &[]).await?;
    let c = cx.curve(&mint).await?;
    cx.note(format!("Buy 3 SOL (clipped): {s}"));
    cx.check("Curve graduated on the local validator", c.graduated, format!("{} SOL raised", c.real_sol as f64 / 1e9));

    // ---- the worker etches and records ----
    wait("worker to etch the Rune and record it on Solana", 900, || async { cx.curve(&mint).await.map(|c| c.etched).unwrap_or(false) }).await?;
    let c = cx.curve(&mint).await?;
    let reveal = hex::encode(c.etch_txid);
    let entry: Value = ureq::get(&format!("{}/rune/{}", env("ORD_SERVER_URL", "http://127.0.0.1:8080"), RUNE.replace('•', "")))
        .set("Accept", "application/json")
        .call()?
        .into_json()?;
    let premine = entry["entry"]["premine"].as_u64().unwrap_or(0);
    cx.check("Worker etched the Rune; ord indexes it with the full supply", entry["entry"]["etching"].as_str() == Some(reveal.as_str()) && premine == 1_000_000_000 * unit(6), format!("reveal {reveal}"));

    // ---- redeem ----
    ord_user(&["create"])?;
    let user_addr = ord_user(&["receive"])?["addresses"][0].as_str().unwrap().to_string();
    cli(&["-rpcwallet=itest-miner", "sendtoaddress", &user_addr, "1"])?;
    let amount = 5_000_000 * unit(6);
    let s = cx.send(&[ix::open_redeem(&cx.program, &alice.pubkey(), &mint, amount, &user_addr, 1)], &alice, &[]).await?;
    cx.note(format!("Redeem 5,000,000 to {user_addr}: {s}"));
    let order = order_pda(&mint, &alice.pubkey(), 1, &cx.program).0;
    wait("worker to pay and settle the order", 600, || async {
        match cx.rpc.get_account(&order).await {
            Ok(a) => RedeemOrder::deserialize(&mut &a.data[..]).map(|o| o.status == ORDER_SETTLED).unwrap_or(false),
            Err(_) => false,
        }
    })
    .await?;
    let o = RedeemOrder::deserialize(&mut &cx.rpc.get_account(&order).await?.data[..])?;
    cx.note(format!("Order settled with Bitcoin txid {}", hex::encode(o.btc_txid)));
    wait("user's wallet to show the Rune", 120, || async { user_rune_balance() == amount as u128 }).await?;
    cx.check("User received the native Rune", user_rune_balance() == amount as u128, "5,000,000");

    // ---- lock ----
    let dep = cx.post("/api/deposit-address", json!({ "wallet": alice.pubkey().to_string() }))?;
    let dep_addr = dep["address"].as_str().ok_or_else(|| anyhow!("no deposit address: {dep}"))?.to_string();
    let before = cx.token_balance(&alice.pubkey(), &mint).await;
    let v = ord_user(&["send", "--fee-rate", "1", &dep_addr, &format!("2000000:{RUNE}")])?;
    cx.note(format!("Lock: sent 2,000,000 to deposit address {dep_addr}: {}", v["txid"]));
    let lock = 2_000_000 * unit(6);
    wait("worker to mint SPL for the deposit", 600, || async { cx.token_balance(&alice.pubkey(), &mint).await == before + lock }).await?;
    cx.check("SPL minted for the locked Rune", cx.token_balance(&alice.pubkey(), &mint).await == before + lock, "2,000,000");

    // ---- API views ----
    let reserve = cx.get("/api/reserve")?;
    let row = reserve["coins"].as_array().and_then(|a| a.iter().find(|r| r["mint"] == mint.to_string()).cloned()).unwrap_or_default();
    cx.check("API proof of reserve: reserve + intake == SPL supply", row["matches"].as_bool() == Some(true), format!("reserve {} · supply {}", row["reserve_base_units"], row["spl_supply_base_units"]));
    let act = cx.get(&format!("/api/activity?wallet={}", alice.pubkey()))?;
    let ok = act["redeems"][0]["status"] == "settled" && act["deposits"][0]["status"] == "minted";
    cx.check("API activity shows the settled redeem and the minted deposit", ok, format!("redeem {} · deposit {}", act["redeems"][0]["status"], act["deposits"][0]["status"]));
    if cx.checks.iter().any(|c| !c.1) {
        bail!("a check failed");
    }
    Ok(())
}

#[tokio::main]
async fn main() {
    let program = Pubkey::from_str(&std::env::var("PROGRAM_ID").expect("PROGRAM_ID")).expect("PROGRAM_ID");
    let mut cx = Ctx {
        rpc: RpcClient::new_with_commitment(env("SOLANA_RPC_URL", "http://127.0.0.1:8899"), CommitmentConfig::confirmed()),
        api: env("API_URL", "http://127.0.0.1:8787"),
        program,
        lines: vec![],
        checks: vec![],
    };
    let mining = Arc::new(AtomicBool::new(true));
    let res = run(&mut cx, mining.clone()).await.context("integration test");
    mining.store(false, Ordering::SeqCst);
    let pass = res.is_ok() && !cx.checks.is_empty() && cx.checks.iter().all(|c| c.1);
    let mut md = format!("# Graduate phase 2: worker integration test\n\n**Result: {}**\n\n", if pass { "PASS" } else { "FAIL" });
    if let Err(e) = &res {
        md += &format!("> Stopped with an error: `{e:#}`\n\n");
    }
    md += "Local Solana validator (program deployed by the worker) · Bitcoin Core regtest · ord · `graduate-worker run`\n\n## Checks\n\n";
    for (c, ok) in &cx.checks {
        md += &format!("- {} {c}\n", if *ok { "PASS" } else { "FAIL" });
    }
    md += "\n## Log\n\n";
    for l in &cx.lines {
        md += &format!("- {l}\n");
    }
    let out = std::path::PathBuf::from(env("OUT_DIR_REPORT", "e2e-report"));
    let _ = std::fs::create_dir_all(&out);
    let _ = std::fs::write(out.join("ITEST.md"), md);
    if !pass {
        eprintln!("FAILED: {:?}", res.err());
        std::process::exit(1);
    }
}
