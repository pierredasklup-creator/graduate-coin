//! Configuration from environment variables.

use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Config {
    /// "signet" or "regtest"
    pub network: String,
    pub data_dir: PathBuf,
    pub solana_rpc_url: String,
    pub program_id: Option<String>,
    pub bitcoin_rpc_url: String,
    pub bitcoin_rpc_user: String,
    pub bitcoin_rpc_password: String,
    pub ord_server_url: String,
    pub ord_bin: String,
    pub bitcoin_cli_bin: String,
    pub api_addr: String,
    pub allowed_origin: String,
    pub poll_secs: u64,
    pub deposit_confs: u32,
    pub reserve_wallet: String,
    pub intake_wallet: String,
}

fn env(k: &str, d: &str) -> String {
    std::env::var(k).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| d.to_string())
}

impl Config {
    pub fn from_env() -> Config {
        let network = env("NETWORK", "signet");
        let default_rpc = if network == "regtest" { "http://127.0.0.1:18443" } else { "http://127.0.0.1:38332" };
        Config {
            data_dir: PathBuf::from(env("DATA_DIR", "./worker-data")),
            solana_rpc_url: env("SOLANA_RPC_URL", "https://api.devnet.solana.com"),
            program_id: std::env::var("PROGRAM_ID").ok().filter(|v| !v.is_empty()),
            bitcoin_rpc_url: env("BITCOIN_RPC_URL", default_rpc),
            bitcoin_rpc_user: env("BITCOIN_RPC_USER", "graduate"),
            bitcoin_rpc_password: env("BITCOIN_RPC_PASSWORD", "graduate"),
            ord_server_url: env("ORD_SERVER_URL", "http://127.0.0.1:8080"),
            ord_bin: env("ORD_BIN", "ord"),
            bitcoin_cli_bin: env("BITCOIN_CLI_BIN", "bitcoin-cli"),
            api_addr: env("API_ADDR", "0.0.0.0:8787"),
            allowed_origin: env("ALLOWED_ORIGIN", "*"),
            poll_secs: env("POLL_SECS", "15").parse().unwrap_or(15),
            deposit_confs: env("DEPOSIT_CONFS", "3").parse().unwrap_or(3),
            reserve_wallet: env("RESERVE_WALLET", "reserve"),
            intake_wallet: env("INTAKE_WALLET", "intake"),
            network,
        }
    }
    pub fn keys_dir(&self) -> PathBuf {
        self.data_dir.join("keys")
    }
}
