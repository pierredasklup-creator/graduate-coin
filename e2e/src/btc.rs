//! Bitcoin side of the harness: a private regtest chain (Bitcoin Core) plus `ord`,
//! the reference Runes indexer and wallet. The worker uses ord's wallet as the reserve.

use anyhow::{anyhow, bail, Context, Result};
use serde_json::Value;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

pub struct Btc {
    pub dir: PathBuf,
    bitcoind: String,
    cli: String,
    ord: String,
    rpc_port: u16,
    ord_port: u16,
    procs: Vec<Child>,
    json_flag: bool,
    ord_up: bool,
}

const RPC_USER: &str = "graduate";
const RPC_PASS: &str = "graduate";

impl Btc {
    pub fn new(dir: PathBuf) -> Btc {
        Btc {
            dir,
            bitcoind: std::env::var("BITCOIND").unwrap_or_else(|_| "bitcoind".into()),
            cli: std::env::var("BITCOIN_CLI").unwrap_or_else(|_| "bitcoin-cli".into()),
            ord: std::env::var("ORD").unwrap_or_else(|_| "ord".into()),
            rpc_port: 18443,
            ord_port: 18080,
            procs: vec![],
            json_flag: false,
            ord_up: false,
        }
    }

    fn btc_dir(&self) -> PathBuf {
        self.dir.join("bitcoin")
    }
    fn ord_dir(&self) -> PathBuf {
        self.dir.join("ord")
    }

    /// Start bitcoind (regtest) and ord server; fund a miner wallet with 101 blocks.
    pub fn start(&mut self) -> Result<()> {
        std::fs::create_dir_all(self.btc_dir())?;
        std::fs::create_dir_all(self.ord_dir())?;
        let child = Command::new(&self.bitcoind)
            .args([
                "-regtest",
                &format!("-datadir={}", self.btc_dir().display()),
                &format!("-rpcport={}", self.rpc_port),
                "-port=18444",
                &format!("-rpcuser={RPC_USER}"),
                &format!("-rpcpassword={RPC_PASS}"),
                "-txindex=1",
                "-fallbackfee=0.0001",
                "-server=1",
                "-listen=0",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .context("start bitcoind (set BITCOIND to its path)")?;
        self.procs.push(child);
        let t0 = Instant::now();
        while self.cli(&["getblockchaininfo"]).is_err() {
            if t0.elapsed() > Duration::from_secs(60) {
                bail!("bitcoind did not start");
            }
            sleep(Duration::from_millis(500));
        }
        self.cli(&["createwallet", "miner"])?;
        self.mine(101)?;

        let help = Command::new(&self.ord).args(["server", "--help"]).output().context("run ord (set ORD to its path)")?;
        self.json_flag = String::from_utf8_lossy(&help.stdout).contains("--enable-json-api");
        let mut args = self.ord_global();
        args.push("server".into());
        args.push("--http-port".into());
        args.push(self.ord_port.to_string());
        if self.json_flag {
            args.push("--enable-json-api".into());
        }
        let child = Command::new(&self.ord)
            .args(&args)
            .stdout(Stdio::null())
            .stderr(std::fs::File::create(self.dir.join("ord-server.log"))?)
            .spawn()
            .context("start ord server")?;
        self.procs.push(child);
        self.ord_up = true;
        self.wait_sync()?;
        Ok(())
    }

    fn ord_global(&self) -> Vec<String> {
        vec![
            "--regtest".into(),
            "--index-runes".into(),
            format!("--bitcoin-rpc-url=http://127.0.0.1:{}", self.rpc_port),
            format!("--bitcoin-rpc-username={RPC_USER}"),
            format!("--bitcoin-rpc-password={RPC_PASS}"),
            format!("--bitcoin-data-dir={}", self.btc_dir().display()),
            format!("--data-dir={}", self.ord_dir().display()),
        ]
    }

    pub fn cli(&self, args: &[&str]) -> Result<String> {
        let mut base = vec![
            "-regtest".to_string(),
            format!("-rpcport={}", self.rpc_port),
            format!("-rpcuser={RPC_USER}"),
            format!("-rpcpassword={RPC_PASS}"),
        ];
        if matches!(args.first(), Some(&"getnewaddress") | Some(&"sendtoaddress") | Some(&"generatetoaddress")) {
            base.push("-rpcwallet=miner".into());
        }
        let out = Command::new(&self.cli).args(&base).args(args).output().context("run bitcoin-cli")?;
        if !out.status.success() {
            bail!("bitcoin-cli {:?}: {}", args, String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub fn height(&self) -> Result<u64> {
        Ok(self.cli(&["getblockcount"])?.parse()?)
    }

    /// Mine `n` blocks to the miner wallet and wait for ord to index them.
    pub fn mine(&self, n: u32) -> Result<()> {
        let addr = self.cli(&["getnewaddress"])?;
        self.cli(&["generatetoaddress", &n.to_string(), &addr])?;
        if self.ord_up {
            self.wait_sync()?;
        }
        Ok(())
    }

    fn http(&self, path: &str, json: bool) -> Result<String> {
        let url = format!("http://127.0.0.1:{}{}", self.ord_port, path);
        let mut req = ureq::get(&url).timeout(Duration::from_secs(10));
        if json {
            req = req.set("Accept", "application/json");
        }
        Ok(req.call()?.into_string()?)
    }

    /// Wait until ord has indexed the bitcoind tip.
    pub fn wait_sync(&self) -> Result<()> {
        let t0 = Instant::now();
        loop {
            let tip = self.height()?;
            if let Some(h) = self.http("/blockheight", false).ok().and_then(|s| s.trim().parse::<u64>().ok()) {
                if h >= tip {
                    return Ok(());
                }
            } else if let Some(n) = self.http("/blockcount", false).ok().and_then(|s| s.trim().parse::<u64>().ok()) {
                if n > tip {
                    return Ok(());
                }
            }
            if t0.elapsed() > Duration::from_secs(120) {
                bail!("ord server did not sync to height {tip}");
            }
            sleep(Duration::from_millis(400));
        }
    }

    /// Fetch JSON from the ord server, if its JSON API is available.
    pub fn ord_json(&self, path: &str) -> Option<Value> {
        self.http(path, true).ok().and_then(|s| serde_json::from_str(&s).ok())
    }

    fn wallet_args(&self, name: &str) -> Vec<String> {
        let mut a = self.ord_global();
        a.extend(["wallet".into(), "--server-url".into(), format!("http://127.0.0.1:{}", self.ord_port), "--name".into(), name.into()]);
        a
    }

    /// Run an ord wallet subcommand and parse its JSON output.
    pub fn wallet(&self, name: &str, args: &[&str]) -> Result<Value> {
        self.wait_sync()?;
        let out = Command::new(&self.ord).args(self.wallet_args(name)).args(args).output()?;
        if !out.status.success() {
            bail!("ord wallet {name} {:?}: {}", args, String::from_utf8_lossy(&out.stderr).trim());
        }
        serde_json::from_slice(&out.stdout).with_context(|| format!("parse ord output: {}", String::from_utf8_lossy(&out.stdout)))
    }

    pub fn create_wallet(&self, name: &str) -> Result<()> {
        self.wallet(name, &["create"])?;
        Ok(())
    }

    pub fn receive(&self, name: &str) -> Result<String> {
        let v = self.wallet(name, &["receive"])?;
        v.get("addresses")
            .and_then(|a| a.get(0))
            .or_else(|| v.get("address"))
            .and_then(|a| a.as_str())
            .map(str::to_string)
            .ok_or_else(|| anyhow!("no address in {v}"))
    }

    pub fn fund(&self, addr: &str, btc: &str) -> Result<String> {
        let txid = self.cli(&["sendtoaddress", addr, btc])?;
        self.mine(1)?;
        Ok(txid)
    }

    /// Etch a rune with ord's batch command. ord waits for the commitment to mature
    /// (6 confirmations), so blocks are mined while it runs.
    pub fn etch(&self, wallet: &str, batch_file: &str) -> Result<Value> {
        self.wait_sync()?;
        let mut child = Command::new(&self.ord)
            .args(self.wallet_args(wallet))
            .args(["batch", "--fee-rate", "1", "--batch", batch_file])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let t0 = Instant::now();
        sleep(Duration::from_secs(2));
        loop {
            if child.try_wait()?.is_some() {
                break;
            }
            if t0.elapsed() > Duration::from_secs(300) {
                let _ = child.kill();
                bail!("ord batch timed out");
            }
            let addr = self.cli(&["getnewaddress"])?;
            self.cli(&["generatetoaddress", "1", &addr])?;
            sleep(Duration::from_millis(1500));
        }
        let out = child.wait_with_output()?;
        if !out.status.success() {
            bail!("ord batch failed: {}", String::from_utf8_lossy(&out.stderr).trim());
        }
        self.mine(1)?;
        serde_json::from_slice(&out.stdout).with_context(|| format!("parse batch output: {}", String::from_utf8_lossy(&out.stdout)))
    }

    /// Send `amount` whole units of `rune` to `addr`; returns the txid.
    pub fn send_rune(&self, wallet: &str, addr: &str, amount: u64, rune: &str) -> Result<String> {
        let v = self.wallet(wallet, &["send", "--fee-rate", "1", addr, &format!("{amount}:{rune}")])?;
        v.get("txid").and_then(|t| t.as_str()).map(str::to_string).ok_or_else(|| anyhow!("no txid in {v}"))
    }

    /// Rune balance of an ord wallet, in base units.
    pub fn rune_balance(&self, wallet: &str, rune: &str, divisibility: u32) -> Result<u128> {
        let v = self.wallet(wallet, &["balance"])?;
        let runes = match v.get("runes") {
            Some(r) => r,
            None => return Ok(0),
        };
        let plain = rune.replace('•', "");
        let entry = runes.as_object().and_then(|m| m.iter().find(|(k, _)| k.replace('•', "") == plain).map(|(_, v)| v.clone()));
        match entry {
            None => Ok(0),
            Some(e) => parse_amount(&e, divisibility),
        }
    }

    /// Find the output index of `txid` that pays `addr`.
    pub fn vout_to(&self, txid: &str, addr: &str) -> Result<u32> {
        let tx: Value = serde_json::from_str(&self.cli(&["getrawtransaction", txid, "true"])?)?;
        for o in tx["vout"].as_array().ok_or_else(|| anyhow!("no vout"))? {
            if o["scriptPubKey"]["address"].as_str() == Some(addr) {
                return Ok(o["n"].as_u64().unwrap_or(0) as u32);
            }
        }
        bail!("tx {txid} has no output to {addr}")
    }

    pub fn confirmations(&self, txid: &str) -> Result<u64> {
        let tx: Value = serde_json::from_str(&self.cli(&["getrawtransaction", txid, "true"])?)?;
        Ok(tx["confirmations"].as_u64().unwrap_or(0))
    }

    pub fn ord_version(&self) -> String {
        Command::new(&self.ord).arg("--version").output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
    }
    pub fn core_version(&self) -> String {
        self.cli(&["-version"]).ok().and_then(|s| s.lines().next().map(str::to_string)).unwrap_or_default()
    }
}

/// Parse ord's rune amounts: a decimal string ("997000000" or "1.5"), a number,
/// or an object with a raw `amount` in base units.
pub fn parse_amount(v: &Value, divisibility: u32) -> Result<u128> {
    if let Some(o) = v.as_object() {
        if let Some(a) = o.get("amount") {
            return match a {
                Value::Number(n) => Ok(n.as_u64().ok_or_else(|| anyhow!("amount"))? as u128),
                Value::String(s) => Ok(s.parse()?),
                _ => bail!("bad amount {a}"),
            };
        }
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

impl Drop for Btc {
    fn drop(&mut self) {
        for c in self.procs.iter_mut().rev() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}
