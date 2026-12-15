//! Bitcoin side: Bitcoin Core over RPC (via bitcoin-cli) and ord (server + wallet CLI).
//! The reserve is an ord wallet; deposits arrive at addresses of a separate "intake"
//! wallet that never spends, so a deposit can't be spent before it is credited.

use crate::config::Config;
use anyhow::{anyhow, bail, Context, Result};
use serde_json::Value;
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;

/// ord keeps each wallet in a database that only one process may open at a time.
/// The worker's loops and its HTTP API all call `ord wallet`, so calls are serialised.
static ORD_WALLET: Mutex<()> = Mutex::new(());

#[derive(Clone)]
pub struct Btc {
    cfg: Config,
}

impl Btc {
    pub fn new(cfg: &Config) -> Btc {
        Btc { cfg: cfg.clone() }
    }

    fn rpc_host_port(&self) -> (String, String) {
        let u = self.cfg.bitcoin_rpc_url.trim_start_matches("http://").trim_start_matches("https://");
        let hp = u.split('/').next().unwrap_or(u);
        match hp.rsplit_once(':') {
            Some((h, p)) => (h.to_string(), p.to_string()),
            None => (hp.to_string(), if self.cfg.network == "regtest" { "18443".into() } else { "38332".into() }),
        }
    }

    /// Run bitcoin-cli against the configured node.
    pub fn cli(&self, wallet: Option<&str>, args: &[&str]) -> Result<String> {
        let (host, port) = self.rpc_host_port();
        let mut a = vec![
            format!("-{}", self.cfg.network),
            format!("-rpcconnect={host}"),
            format!("-rpcport={port}"),
            format!("-rpcuser={}", self.cfg.bitcoin_rpc_user),
            format!("-rpcpassword={}", self.cfg.bitcoin_rpc_password),
        ];
        if let Some(w) = wallet {
            a.push(format!("-rpcwallet={w}"));
        }
        let out = Command::new(&self.cfg.bitcoin_cli_bin).args(&a).args(args).output().context("run bitcoin-cli")?;
        if !out.status.success() {
            bail!("bitcoin-cli {:?}: {}", args, String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub fn height(&self) -> Result<u64> {
        Ok(self.cli(None, &["getblockcount"])?.parse()?)
    }

    /// True for a valid Taproot (witness v1) address on this network.
    pub fn is_taproot(&self, addr: &str) -> bool {
        self.cli(None, &["validateaddress", addr])
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .map(|v| v["isvalid"].as_bool() == Some(true) && v["witness_version"].as_u64() == Some(1))
            .unwrap_or(false)
    }

    pub fn confirmations(&self, txid: &str) -> Result<u64> {
        let tx: Value = serde_json::from_str(&self.cli(None, &["getrawtransaction", txid, "true"])?)?;
        Ok(tx["confirmations"].as_u64().unwrap_or(0))
    }

    fn http(&self, path: &str, json: bool) -> Result<String> {
        let url = format!("{}{}", self.cfg.ord_server_url.trim_end_matches('/'), path);
        let mut req = ureq::get(&url).timeout(Duration::from_secs(20));
        if json {
            req = req.set("Accept", "application/json");
        }
        Ok(req.call()?.into_string()?)
    }
    pub fn ord_json(&self, path: &str) -> Option<Value> {
        self.http(path, true).ok().and_then(|s| serde_json::from_str(&s).ok())
    }
    pub fn ord_height(&self) -> Option<u64> {
        self.http("/blockheight", false).ok().and_then(|s| s.trim().parse().ok())
    }
    /// ord has indexed the node's tip.
    pub fn ord_synced(&self) -> bool {
        match (self.height(), self.ord_height()) {
            (Ok(h), Some(o)) => o >= h,
            _ => false,
        }
    }

    /// The indexed entry for a rune name (spacers optional), if it exists.
    pub fn rune_entry(&self, rune: &str) -> Option<Value> {
        self.ord_json(&format!("/rune/{}", rune.replace('•', ""))).and_then(|v| v.get("entry").cloned())
    }

    /// Unspent outpoints held by an address (ord must run with --index-addresses).
    pub fn address_outputs(&self, addr: &str) -> Vec<String> {
        self.ord_json(&format!("/address/{addr}"))
            .and_then(|v| v.get("outputs").and_then(|o| o.as_array().cloned()))
            .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
            .unwrap_or_default()
    }
    pub fn output(&self, outpoint: &str) -> Option<Value> {
        self.ord_json(&format!("/output/{outpoint}"))
    }

    fn ord_global(&self) -> Vec<String> {
        vec![
            format!("--chain={}", self.cfg.network),
            format!("--bitcoin-rpc-url={}", self.cfg.bitcoin_rpc_url),
            format!("--bitcoin-rpc-username={}", self.cfg.bitcoin_rpc_user),
            format!("--bitcoin-rpc-password={}", self.cfg.bitcoin_rpc_password),
            format!("--data-dir={}", self.cfg.data_dir.join("ord").display()),
        ]
    }
    fn wallet_cmd(&self, name: &str) -> Command {
        let mut c = Command::new(&self.cfg.ord_bin);
        c.args(self.ord_global()).args(["wallet", "--server-url", &self.cfg.ord_server_url, "--name", name]);
        c
    }

    /// Run an ord wallet subcommand and parse its JSON output.
    /// Retries for up to ~30 s while ord is still indexing the newest block.
    pub fn wallet(&self, name: &str, args: &[&str]) -> Result<Value> {
        let mut attempt = 0;
        loop {
            let out = {
                let _guard = ORD_WALLET.lock().unwrap_or_else(|p| p.into_inner());
                self.wallet_cmd(name).args(args).output().context("run ord")?
            };
            if out.status.success() {
                return serde_json::from_slice(&out.stdout).with_context(|| format!("parse ord output: {}", String::from_utf8_lossy(&out.stdout)));
            }
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            // "Database already open": another process (an operator's manual `ord wallet`) holds the lock.
            if attempt < 15 && (err.contains("blocks behind") || err.contains("failed to synchronize") || err.contains("Database already open")) {
                attempt += 1;
                std::thread::sleep(Duration::from_secs(2));
                continue;
            }
            bail!("ord wallet {name} {:?}: {}", args, err);
        }
    }

    /// Create the ord wallet if Bitcoin Core does not have it yet.
    pub fn ensure_wallet(&self, name: &str) -> Result<()> {
        let dir: Value = serde_json::from_str(&self.cli(None, &["listwalletdir"])?)?;
        let exists = dir["wallets"].as_array().map(|a| a.iter().any(|w| w["name"].as_str() == Some(name))).unwrap_or(false);
        if !exists {
            self.wallet(name, &["create"])?;
        }
        Ok(())
    }

    /// The reserve's public funding address: created once and then reused, so the
    /// address the website publishes stays the same.
    pub fn funding_address(&self, name: &str) -> Result<String> {
        let path = self.cfg.data_dir.join(format!("{name}-funding-address"));
        if let Ok(a) = std::fs::read_to_string(&path) {
            if !a.trim().is_empty() {
                return Ok(a.trim().to_string());
            }
        }
        let a = self.receive(name)?;
        std::fs::write(&path, &a).context("store funding address")?;
        Ok(a)
    }

    pub fn receive(&self, name: &str) -> Result<String> {
        let v = self.wallet(name, &["receive"])?;
        v["addresses"].get(0).and_then(|a| a.as_str()).map(str::to_string).ok_or_else(|| anyhow!("no address in {v}"))
    }

    /// Cardinal (spendable, non-asset) sats in a wallet.
    pub fn cardinal_sats(&self, name: &str) -> Result<u64> {
        Ok(self.wallet(name, &["balance"])?["cardinal"].as_u64().unwrap_or(0))
    }

    /// Rune balance of a wallet in base units.
    pub fn rune_balance(&self, name: &str, rune: &str, divisibility: u32) -> Result<u128> {
        let v = self.wallet(name, &["balance"])?;
        let plain = rune.replace('•', "");
        let entry = v["runes"].as_object().and_then(|m| m.iter().find(|(k, _)| k.replace('•', "") == plain).map(|(_, v)| v.clone()));
        match entry {
            None => Ok(0),
            Some(e) => parse_amount(&e, divisibility),
        }
    }

    /// Send runes; `amount` is a decimal string in whole units. Returns the txid.
    pub fn send_rune(&self, name: &str, addr: &str, amount: &str, rune: &str) -> Result<String> {
        let v = self.wallet(name, &["send", "--fee-rate", "2", addr, &format!("{amount}:{rune}")])?;
        v["txid"].as_str().map(str::to_string).ok_or_else(|| anyhow!("no txid in {v}"))
    }

    /// Etch with ord's batch command. Blocks until the reveal is broadcast
    /// (ord waits for the commitment to mature: 6 blocks, about an hour on signet).
    pub fn etch(&self, name: &str, batch_file: &str) -> Result<Value> {
        self.wallet(name, &["batch", "--fee-rate", "2", "--batch", batch_file])
    }

    /// Continue etchings that were waiting when the process stopped.
    pub fn resume(&self, name: &str) -> Result<Value> {
        self.wallet(name, &["resume"])
    }
}

/// ord prints rune amounts as decimal strings ("997000000" or "1.5") or as
/// `{amount, divisibility, symbol}` objects with `amount` in base units.
pub fn parse_amount(v: &Value, divisibility: u32) -> Result<u128> {
    if let Some(a) = v.as_object().and_then(|o| o.get("amount")) {
        return match a {
            Value::Number(n) => Ok(n.as_u64().ok_or_else(|| anyhow!("amount"))? as u128),
            Value::String(s) => Ok(s.parse()?),
            _ => bail!("bad amount {a}"),
        };
    }
    let s = match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => bail!("unrecognised rune amount {v}"),
    };
    let s = s.split_whitespace().next().unwrap_or("").replace(',', "");
    let (whole, frac) = s.split_once('.').unwrap_or((&s, ""));
    let mut frac = frac.to_string();
    if frac.len() > divisibility as usize {
        bail!("too many decimals in {s}");
    }
    while frac.len() < divisibility as usize {
        frac.push('0');
    }
    Ok(format!("{whole}{frac}").parse()?)
}

/// Base units -> decimal string ord accepts ("5000000", "1.5").
pub fn format_amount(base: u64, divisibility: u32) -> String {
    let unit = 10u64.pow(divisibility);
    let (w, f) = (base / unit, base % unit);
    if f == 0 {
        return w.to_string();
    }
    let frac = format!("{f:0width$}", width = divisibility as usize);
    format!("{w}.{}", frac.trim_end_matches('0'))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn amounts_round_trip() {
        assert_eq!(format_amount(5_000_000_000_000, 6), "5000000");
        assert_eq!(format_amount(1_500_000, 6), "1.5");
        assert_eq!(parse_amount(&Value::String("1.5".into()), 6).unwrap(), 1_500_000);
        assert_eq!(parse_amount(&serde_json::json!({"amount": 2000000000000u64, "divisibility": 6}), 6).unwrap(), 2_000_000_000_000);
    }
}
