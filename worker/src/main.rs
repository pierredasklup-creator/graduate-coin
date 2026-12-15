//! graduate-worker
//!
//!   init                      create the worker and program keys (kept in $DATA_DIR/keys)
//!   deploy-program <file.so>  deploy the Graduate program to the configured Solana cluster
//!   run                       run the worker loop and the API
//!   info                      print addresses and balances

mod api;
mod btc;
mod chain;
mod config;
mod db;
mod deploy;
mod tasks;

use anyhow::{anyhow, Context, Result};
use config::Config;
use solana_sdk::{
    pubkey::Pubkey,
    signature::{read_keypair_file, write_keypair_file, Keypair, Signer},
};
use std::path::Path;
use std::str::FromStr;
use std::sync::{atomic::AtomicBool, Arc};

fn load_or_create(path: &Path) -> Result<Keypair> {
    if path.exists() {
        return read_keypair_file(path).map_err(|e| anyhow!("read {}: {e}", path.display()));
    }
    std::fs::create_dir_all(path.parent().unwrap())?;
    let kp = Keypair::new();
    write_keypair_file(&kp, path).map_err(|e| anyhow!("write {}: {e}", path.display()))?;
    Ok(kp)
}

fn program_id(cfg: &Config) -> Result<Pubkey> {
    if let Some(p) = &cfg.program_id {
        return Pubkey::from_str(p).context("PROGRAM_ID");
    }
    Ok(load_or_create(&cfg.keys_dir().join("program.json"))?.pubkey())
}

#[tokio::main]
async fn main() -> Result<()> {
    let cfg = Config::from_env();
    std::fs::create_dir_all(&cfg.data_dir)?;
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("run");
    let worker = load_or_create(&cfg.keys_dir().join("worker.json"))?;
    match cmd {
        "init" => {
            let program = load_or_create(&cfg.keys_dir().join("program.json"))?;
            println!("WORKER_ADDRESS={}", worker.pubkey());
            println!("PROGRAM_ID={}", program.pubkey());
            println!("Keys are in {}. Back them up; they control the program and the worker.", cfg.keys_dir().display());
        }
        "deploy-program" => {
            let path = args.get(2).ok_or_else(|| anyhow!("usage: graduate-worker deploy-program <graduate.so>"))?;
            let so = std::fs::read(path).with_context(|| format!("read {path}"))?;
            let program = load_or_create(&cfg.keys_dir().join("program.json"))?;
            let rpc = solana_client::nonblocking::rpc_client::RpcClient::new_with_commitment(
                cfg.solana_rpc_url.clone(),
                solana_sdk::commitment_config::CommitmentConfig::confirmed(),
            );
            deploy::deploy(&rpc, &worker, &program, &so).await?;
        }
        "info" => {
            let pid = program_id(&cfg)?;
            let chain = chain::Chain::new(&cfg.solana_rpc_url, pid, worker);
            println!("Solana RPC      {}", cfg.solana_rpc_url);
            println!("Program         {pid}");
            println!("Worker          {}", chain.worker.pubkey());
            println!("Worker balance  {:.4} SOL", chain.worker_balance().await.unwrap_or(0) as f64 / 1e9);
            let b = btc::Btc::new(&cfg);
            println!("Bitcoin height  {:?}", b.height().ok());
            println!("ord height      {:?}", b.ord_height());
        }
        "run" => {
            let pid = program_id(&cfg)?;
            let st = Arc::new(tasks::State {
                db: db::Db::open(&cfg.data_dir.join("worker.db"))?,
                btc: btc::Btc::new(&cfg),
                chain: chain::Chain::new(&cfg.solana_rpc_url, pid, worker),
                etching_busy: AtomicBool::new(false),
                cfg: cfg.clone(),
            });
            tasks::log(format!("worker {} for program {pid} on {} / bitcoin {}", st.chain.worker.pubkey(), cfg.solana_rpc_url, cfg.network));

            let listener = tokio::net::TcpListener::bind(&cfg.api_addr).await?;
            tasks::log(format!("API listening on {}", cfg.api_addr));
            let app = api::router(st.clone());
            tokio::spawn(async move {
                if let Err(e) = axum::serve(listener, app).await {
                    eprintln!("API stopped: {e}");
                }
            });

            let mut wallets_ready = false;
            loop {
                if !wallets_ready {
                    let (b, r, i) = (st.btc.clone(), cfg.reserve_wallet.clone(), cfg.intake_wallet.clone());
                    match tasks::blk(move || -> Result<()> {
                        b.ensure_wallet(&r)?;
                        b.ensure_wallet(&i)?;
                        Ok(())
                    })
                    .await
                    {
                        Ok(()) => {
                            wallets_ready = true;
                            tasks::log("reserve and intake wallets ready");
                        }
                        Err(e) => tasks::log(format!("bitcoin wallets not ready yet: {e:#}")),
                    }
                }
                if wallets_ready {
                    if let Err(e) = tasks::tick(&st).await {
                        tasks::log(format!("tick error: {e:#}"));
                    }
                }
                tokio::time::sleep(std::time::Duration::from_secs(cfg.poll_secs)).await;
            }
        }
        other => return Err(anyhow!("unknown command {other}; use init, deploy-program, run or info")),
    }
    Ok(())
}
