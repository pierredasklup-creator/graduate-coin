//! Worker state in SQLite. Every external action is keyed by a unique id
//! (mint, order account, Bitcoin txid) so a restart never repeats a payout or a mint.

use anyhow::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;

pub struct Db(Mutex<Connection>);

#[derive(Debug, Clone, Serialize)]
pub struct Etching {
    pub mint: String,
    pub rune: String,
    pub status: String,
    pub commit_txid: Option<String>,
    pub reveal_txid: Option<String>,
    pub record_sig: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Payout {
    pub order_key: String,
    pub mint: String,
    pub user: String,
    pub amount: u64,
    pub btc_addr: String,
    pub status: String,
    pub txid: Option<String>,
    pub settle_sig: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Credit {
    pub txid: String,
    pub mint: String,
    pub rune: String,
    pub amount: u64,
    pub recipient: String,
    pub confirmations: u32,
    pub status: String,
    pub sig: Option<String>,
    pub error: Option<String>,
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

impl Db {
    pub fn open(path: &Path) -> Result<Db> {
        let c = Connection::open(path)?;
        c.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS etchings(mint TEXT PRIMARY KEY, rune TEXT NOT NULL, status TEXT NOT NULL, commit_txid TEXT, reveal_txid TEXT, record_sig TEXT, error TEXT, updated INTEGER);
             CREATE TABLE IF NOT EXISTS payouts(order_key TEXT PRIMARY KEY, mint TEXT NOT NULL, user TEXT NOT NULL, amount INTEGER NOT NULL, btc_addr TEXT NOT NULL, status TEXT NOT NULL, txid TEXT, settle_sig TEXT, error TEXT, updated INTEGER);
             CREATE TABLE IF NOT EXISTS deposit_addrs(address TEXT PRIMARY KEY, wallet TEXT NOT NULL UNIQUE, created INTEGER);
             CREATE TABLE IF NOT EXISTS credits(txid TEXT NOT NULL, mint TEXT NOT NULL, rune TEXT NOT NULL, amount INTEGER NOT NULL, recipient TEXT NOT NULL, confirmations INTEGER NOT NULL, status TEXT NOT NULL, sig TEXT, error TEXT, updated INTEGER, PRIMARY KEY(txid, mint));",
        )?;
        Ok(Db(Mutex::new(c)))
    }

    // ---- etchings ----
    pub fn etching(&self, mint: &str) -> Result<Option<Etching>> {
        let c = self.0.lock().unwrap();
        Ok(c.query_row("SELECT mint,rune,status,commit_txid,reveal_txid,record_sig,error FROM etchings WHERE mint=?1", [mint], |r| {
            Ok(Etching { mint: r.get(0)?, rune: r.get(1)?, status: r.get(2)?, commit_txid: r.get(3)?, reveal_txid: r.get(4)?, record_sig: r.get(5)?, error: r.get(6)? })
        })
        .optional()?)
    }
    pub fn etchings(&self) -> Result<Vec<Etching>> {
        let c = self.0.lock().unwrap();
        let mut st = c.prepare("SELECT mint,rune,status,commit_txid,reveal_txid,record_sig,error FROM etchings ORDER BY updated")?;
        let rows = st.query_map([], |r| {
            Ok(Etching { mint: r.get(0)?, rune: r.get(1)?, status: r.get(2)?, commit_txid: r.get(3)?, reveal_txid: r.get(4)?, record_sig: r.get(5)?, error: r.get(6)? })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    pub fn insert_etching(&self, mint: &str, rune: &str) -> Result<bool> {
        let c = self.0.lock().unwrap();
        Ok(c.execute("INSERT OR IGNORE INTO etchings(mint,rune,status,updated) VALUES(?1,?2,'etching',?3)", params![mint, rune, now()])? == 1)
    }
    pub fn update_etching(&self, mint: &str, status: &str, commit: Option<&str>, reveal: Option<&str>, sig: Option<&str>, error: Option<&str>) -> Result<()> {
        let c = self.0.lock().unwrap();
        c.execute(
            "UPDATE etchings SET status=?2, commit_txid=COALESCE(?3,commit_txid), reveal_txid=COALESCE(?4,reveal_txid), record_sig=COALESCE(?5,record_sig), error=?6, updated=?7 WHERE mint=?1",
            params![mint, status, commit, reveal, sig, error, now()],
        )?;
        Ok(())
    }

    // ---- payouts ----
    pub fn payout(&self, order: &str) -> Result<Option<Payout>> {
        let c = self.0.lock().unwrap();
        Ok(c.query_row("SELECT order_key,mint,user,amount,btc_addr,status,txid,settle_sig,error FROM payouts WHERE order_key=?1", [order], map_payout).optional()?)
    }
    pub fn payouts_for(&self, user: &str) -> Result<Vec<Payout>> {
        let c = self.0.lock().unwrap();
        let mut st = c.prepare("SELECT order_key,mint,user,amount,btc_addr,status,txid,settle_sig,error FROM payouts WHERE user=?1 ORDER BY updated DESC")?;
        let rows = st.query_map([user], map_payout)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    /// Claim an order for payment. Returns false if it was already claimed.
    pub fn claim_payout(&self, order: &str, mint: &str, user: &str, amount: u64, addr: &str, status: &str) -> Result<bool> {
        let c = self.0.lock().unwrap();
        Ok(c.execute(
            "INSERT OR IGNORE INTO payouts(order_key,mint,user,amount,btc_addr,status,updated) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![order, mint, user, amount as i64, addr, status, now()],
        )? == 1)
    }
    pub fn update_payout(&self, order: &str, status: &str, txid: Option<&str>, sig: Option<&str>, error: Option<&str>) -> Result<()> {
        let c = self.0.lock().unwrap();
        c.execute(
            "UPDATE payouts SET status=?2, txid=COALESCE(?3,txid), settle_sig=COALESCE(?4,settle_sig), error=?5, updated=?6 WHERE order_key=?1",
            params![order, status, txid, sig, error, now()],
        )?;
        Ok(())
    }

    // ---- deposits ----
    pub fn deposit_address(&self, wallet: &str) -> Result<Option<String>> {
        let c = self.0.lock().unwrap();
        Ok(c.query_row("SELECT address FROM deposit_addrs WHERE wallet=?1", [wallet], |r| r.get(0)).optional()?)
    }
    pub fn add_deposit_address(&self, address: &str, wallet: &str) -> Result<()> {
        self.0.lock().unwrap().execute("INSERT OR IGNORE INTO deposit_addrs(address,wallet,created) VALUES(?1,?2,?3)", params![address, wallet, now()])?;
        Ok(())
    }
    pub fn deposit_addresses(&self) -> Result<Vec<(String, String)>> {
        let c = self.0.lock().unwrap();
        let mut st = c.prepare("SELECT address,wallet FROM deposit_addrs")?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    pub fn credit(&self, txid: &str, mint: &str) -> Result<Option<Credit>> {
        let c = self.0.lock().unwrap();
        Ok(c.query_row(
            "SELECT txid,mint,rune,amount,recipient,confirmations,status,sig,error FROM credits WHERE txid=?1 AND mint=?2",
            params![txid, mint],
            map_credit,
        )
        .optional()?)
    }
    pub fn credits_for(&self, recipient: &str) -> Result<Vec<Credit>> {
        let c = self.0.lock().unwrap();
        let mut st = c.prepare("SELECT txid,mint,rune,amount,recipient,confirmations,status,sig,error FROM credits WHERE recipient=?1 ORDER BY updated DESC")?;
        let rows = st.query_map([recipient], map_credit)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn upsert_pending_credit(&self, txid: &str, mint: &str, rune: &str, amount: u64, recipient: &str, confs: u32) -> Result<()> {
        let c = self.0.lock().unwrap();
        c.execute(
            "INSERT INTO credits(txid,mint,rune,amount,recipient,confirmations,status,updated) VALUES(?1,?2,?3,?4,?5,?6,'pending',?7)
             ON CONFLICT(txid,mint) DO UPDATE SET confirmations=excluded.confirmations, updated=excluded.updated WHERE credits.status='pending'",
            params![txid, mint, rune, amount as i64, recipient, confs, now()],
        )?;
        Ok(())
    }
    /// Move a pending credit to `minting`. Returns false if another pass already did.
    pub fn claim_credit(&self, txid: &str, mint: &str) -> Result<bool> {
        let c = self.0.lock().unwrap();
        Ok(c.execute("UPDATE credits SET status='minting', updated=?3 WHERE txid=?1 AND mint=?2 AND status='pending'", params![txid, mint, now()])? == 1)
    }
    pub fn update_credit(&self, txid: &str, mint: &str, status: &str, sig: Option<&str>, error: Option<&str>) -> Result<()> {
        let c = self.0.lock().unwrap();
        c.execute(
            "UPDATE credits SET status=?3, sig=COALESCE(?4,sig), error=?5, updated=?6 WHERE txid=?1 AND mint=?2",
            params![txid, mint, status, sig, error, now()],
        )?;
        Ok(())
    }
}

fn map_payout(r: &rusqlite::Row) -> rusqlite::Result<Payout> {
    Ok(Payout {
        order_key: r.get(0)?,
        mint: r.get(1)?,
        user: r.get(2)?,
        amount: r.get::<_, i64>(3)? as u64,
        btc_addr: r.get(4)?,
        status: r.get(5)?,
        txid: r.get(6)?,
        settle_sig: r.get(7)?,
        error: r.get(8)?,
    })
}
fn map_credit(r: &rusqlite::Row) -> rusqlite::Result<Credit> {
    Ok(Credit {
        txid: r.get(0)?,
        mint: r.get(1)?,
        rune: r.get(2)?,
        amount: r.get::<_, i64>(3)? as u64,
        recipient: r.get(4)?,
        confirmations: r.get(5)?,
        status: r.get(6)?,
        sig: r.get(7)?,
        error: r.get(8)?,
    })
}
