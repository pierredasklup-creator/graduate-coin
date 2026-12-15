//! Solana side of the harness: runs the Graduate program inside Solana's real runtime
//! (solana-program-test) with the SPL Token and Associated Token Account programs loaded.

use anyhow::{anyhow, Result};
use borsh::BorshDeserialize;
use graduate::{
    curve_pda, mint_auth_pda, order_pda, receipt_pda, vault_pda, Curve, GraduateInstruction as GI, LockReceipt,
    RedeemOrder,
};
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestContext};
use solana_sdk::{
    account::Account,
    clock::Clock,
    instruction::{AccountMeta, Instruction, InstructionError},
    native_token::LAMPORTS_PER_SOL,
    program_pack::Pack,
    pubkey::Pubkey,
    signature::{Keypair, Signer},
    system_program,
    transaction::{Transaction, TransactionError},
};
use spl_associated_token_account::{get_associated_token_address, instruction::create_associated_token_account};

pub struct Sol {
    pub ctx: ProgramTestContext,
    pub program_id: Pubkey,
}

/// Outcome of a transaction: the signature, or the program's custom error code.
pub type TxResult = std::result::Result<String, TxFail>;

#[derive(Debug)]
pub enum TxFail {
    Custom(u32),
    Other(String),
}

impl std::fmt::Display for TxFail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TxFail::Custom(c) => write!(f, "program error {c}"),
            TxFail::Other(s) => write!(f, "{s}"),
        }
    }
}

fn classify(e: BanksClientError) -> TxFail {
    let te = match &e {
        BanksClientError::TransactionError(te) => Some(te.clone()),
        BanksClientError::SimulationError { err, .. } => Some(err.clone()),
        _ => None,
    };
    match te {
        Some(TransactionError::InstructionError(_, InstructionError::Custom(c))) => TxFail::Custom(c),
        Some(other) => TxFail::Other(format!("{other:?}")),
        None => TxFail::Other(format!("{e:?}")),
    }
}

impl Sol {
    /// Start a fresh runtime with the given wallets funded with `sol_each` SOL.
    pub async fn start(wallets: &[&Keypair], sol_each: u64) -> Result<Sol> {
        let program_id = Pubkey::new_unique();
        let mut pt = ProgramTest::new("graduate", program_id, processor!(graduate::process_instruction));
        for w in wallets {
            pt.add_account(
                w.pubkey(),
                Account { lamports: sol_each * LAMPORTS_PER_SOL, data: vec![], owner: system_program::id(), executable: false, rent_epoch: 0 },
            );
        }
        let ctx = pt.start_with_context().await;
        Ok(Sol { ctx, program_id })
    }

    async fn send(&mut self, ixs: &[Instruction], payer: &Keypair, extra: &[&Keypair]) -> TxResult {
        let bh = self.ctx.get_new_latest_blockhash().await.map_err(|e| TxFail::Other(e.to_string()))?;
        let mut signers: Vec<&Keypair> = vec![payer];
        signers.extend_from_slice(extra);
        let tx = Transaction::new_signed_with_payer(ixs, Some(&payer.pubkey()), &signers, bh);
        let sig = tx.signatures[0].to_string();
        self.ctx.banks_client.process_transaction(tx).await.map_err(classify)?;
        Ok(sig)
    }

    fn ix(&self, data: GI, metas: Vec<AccountMeta>) -> Instruction {
        Instruction { program_id: self.program_id, accounts: metas, data: borsh::to_vec(&data).unwrap() }
    }

    pub async fn launch(&mut self, creator: &Keypair, mint: &Keypair, supply_whole: u64, decimals: u8, rune: &str, worker: &Pubkey) -> TxResult {
        self.launch_with(creator, mint, supply_whole, decimals, rune, worker, graduate::GRAD_SOL).await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn launch_with(&mut self, creator: &Keypair, mint: &Keypair, supply_whole: u64, decimals: u8, rune: &str, worker: &Pubkey, grad_sol: u64) -> TxResult {
        self.launch_named(creator, mint, supply_whole, decimals, rune, worker, grad_sol, "Graduate Test Coin", "GTEST").await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn launch_named(
        &mut self,
        creator: &Keypair,
        mint: &Keypair,
        supply_whole: u64,
        decimals: u8,
        rune: &str,
        worker: &Pubkey,
        grad_sol: u64,
        name: &str,
        ticker: &str,
    ) -> TxResult {
        let m = mint.pubkey();
        let ix = self.ix(
            GI::Launch { supply_whole, decimals, rune: rune.to_string(), worker: *worker, grad_sol, name: name.to_string(), ticker: ticker.to_string() },
            vec![
                AccountMeta::new(creator.pubkey(), true),
                AccountMeta::new(m, true),
                AccountMeta::new(curve_pda(&m, &self.program_id).0, false),
                AccountMeta::new(vault_pda(&m, &self.program_id).0, false),
                AccountMeta::new_readonly(mint_auth_pda(&m, &self.program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        );
        self.send(&[ix], creator, &[mint]).await
    }

    /// Create the wallet's associated token account if it does not exist yet.
    pub async fn ensure_ata(&mut self, owner: &Keypair, mint: &Pubkey) -> Result<Pubkey> {
        let ata = get_associated_token_address(&owner.pubkey(), mint);
        if self.ctx.banks_client.get_account(ata).await?.is_none() {
            let ix = create_associated_token_account(&owner.pubkey(), &owner.pubkey(), mint, &spl_token::id());
            self.send(&[ix], owner, &[]).await.map_err(|e| anyhow!("create ATA: {e}"))?;
        }
        Ok(ata)
    }

    pub async fn buy(&mut self, buyer: &Keypair, mint: &Pubkey, lamports: u64) -> TxResult {
        let ata = self.ensure_ata(buyer, mint).await.map_err(|e| TxFail::Other(e.to_string()))?;
        let ix = self.ix(
            GI::Buy { lamports_in: lamports, min_tokens_out: 0 },
            vec![
                AccountMeta::new(buyer.pubkey(), true),
                AccountMeta::new(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(vault_pda(mint, &self.program_id).0, false),
                AccountMeta::new(ata, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        );
        self.send(&[ix], buyer, &[]).await
    }

    pub async fn sell(&mut self, seller: &Keypair, mint: &Pubkey, tokens: u64) -> TxResult {
        let ata = get_associated_token_address(&seller.pubkey(), mint);
        let ix = self.ix(
            GI::Sell { tokens_in: tokens, min_lamports_out: 0 },
            vec![
                AccountMeta::new(seller.pubkey(), true),
                AccountMeta::new(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(vault_pda(mint, &self.program_id).0, false),
                AccountMeta::new(ata, false),
                AccountMeta::new_readonly(spl_token::id(), false),
            ],
        );
        self.send(&[ix], seller, &[]).await
    }

    pub async fn record_etch(&mut self, worker: &Keypair, mint: &Pubkey, txid: [u8; 32]) -> TxResult {
        let ix = self.ix(
            GI::RecordEtch { btc_txid: txid },
            vec![AccountMeta::new_readonly(worker.pubkey(), true), AccountMeta::new(curve_pda(mint, &self.program_id).0, false)],
        );
        self.send(&[ix], worker, &[]).await
    }

    pub async fn open_redeem(&mut self, user: &Keypair, mint: &Pubkey, amount: u64, btc_addr: &str, nonce: u64) -> TxResult {
        let ata = get_associated_token_address(&user.pubkey(), mint);
        let ix = self.ix(
            GI::OpenRedeem { amount, btc_addr: btc_addr.to_string(), nonce },
            vec![
                AccountMeta::new(user.pubkey(), true),
                AccountMeta::new_readonly(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new(ata, false),
                AccountMeta::new(order_pda(mint, &user.pubkey(), nonce, &self.program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        );
        self.send(&[ix], user, &[]).await
    }

    pub async fn settle(&mut self, signer: &Keypair, mint: &Pubkey, order: &Pubkey, txid: [u8; 32]) -> TxResult {
        let ix = self.ix(
            GI::Settle { btc_txid: txid },
            vec![
                AccountMeta::new_readonly(signer.pubkey(), true),
                AccountMeta::new_readonly(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(*order, false),
            ],
        );
        self.send(&[ix], signer, &[]).await
    }

    pub async fn refund(&mut self, caller: &Keypair, mint: &Pubkey, order: &Pubkey, user: &Pubkey) -> TxResult {
        let ata = get_associated_token_address(user, mint);
        let ix = self.ix(
            GI::Refund,
            vec![
                AccountMeta::new_readonly(caller.pubkey(), true),
                AccountMeta::new_readonly(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new_readonly(mint_auth_pda(mint, &self.program_id).0, false),
                AccountMeta::new(*order, false),
                AccountMeta::new(ata, false),
                AccountMeta::new_readonly(spl_token::id(), false),
            ],
        );
        self.send(&[ix], caller, &[]).await
    }

    pub async fn mint_locked(&mut self, worker: &Keypair, mint: &Pubkey, recipient: &Pubkey, amount: u64, txid: [u8; 32]) -> TxResult {
        let ata = get_associated_token_address(recipient, mint);
        let ix = self.ix(
            GI::MintLocked { amount, btc_txid: txid },
            vec![
                AccountMeta::new(worker.pubkey(), true),
                AccountMeta::new_readonly(curve_pda(mint, &self.program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new_readonly(mint_auth_pda(mint, &self.program_id).0, false),
                AccountMeta::new(ata, false),
                AccountMeta::new(receipt_pda(mint, &txid, &self.program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        );
        self.send(&[ix], worker, &[]).await
    }

    // ---------- reads ----------
    async fn data(&mut self, key: &Pubkey) -> Result<Vec<u8>> {
        Ok(self.ctx.banks_client.get_account(*key).await?.ok_or_else(|| anyhow!("account {key} not found"))?.data)
    }
    pub async fn curve(&mut self, mint: &Pubkey) -> Result<Curve> {
        let d = self.data(&curve_pda(mint, &self.program_id).0).await?;
        Ok(Curve::deserialize(&mut &d[..])?)
    }
    pub async fn order(&mut self, key: &Pubkey) -> Result<RedeemOrder> {
        let d = self.data(key).await?;
        Ok(RedeemOrder::deserialize(&mut &d[..])?)
    }
    pub async fn receipt(&mut self, mint: &Pubkey, txid: &[u8; 32]) -> Result<LockReceipt> {
        let d = self.data(&receipt_pda(mint, txid, &self.program_id).0).await?;
        Ok(LockReceipt::deserialize(&mut &d[..])?)
    }
    pub async fn token_balance(&mut self, owner: &Pubkey, mint: &Pubkey) -> Result<u64> {
        let ata = get_associated_token_address(owner, mint);
        match self.ctx.banks_client.get_account(ata).await? {
            Some(a) => Ok(spl_token::state::Account::unpack(&a.data)?.amount),
            None => Ok(0),
        }
    }
    pub async fn mint_supply(&mut self, mint: &Pubkey) -> Result<u64> {
        let d = self.data(mint).await?;
        Ok(spl_token::state::Mint::unpack(&d)?.supply)
    }
    pub fn order_key(&self, mint: &Pubkey, user: &Pubkey, nonce: u64) -> Pubkey {
        order_pda(mint, user, nonce, &self.program_id).0
    }
    /// Move the runtime clock forward.
    pub async fn warp_seconds(&mut self, secs: i64) -> Result<()> {
        let mut clock: Clock = self.ctx.banks_client.get_sysvar().await?;
        clock.unix_timestamp += secs;
        self.ctx.set_sysvar(&clock);
        Ok(())
    }
}

/// Bitcoin txids are shown big-endian; store them in that byte order.
pub fn txid_bytes(hex_txid: &str) -> Result<[u8; 32]> {
    let v = hex::decode(hex_txid)?;
    v.try_into().map_err(|_| anyhow!("txid must be 32 bytes"))
}
