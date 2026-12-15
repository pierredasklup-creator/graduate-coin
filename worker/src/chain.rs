//! Solana side: reads Graduate program accounts and sends worker transactions over RPC.

use anyhow::{anyhow, Result};
use borsh::BorshDeserialize;
use graduate::{curve_pda, Curve, RedeemOrder, CURVE_SIZE, ORDER_SIZE};
use solana_account_decoder::UiAccountEncoding;
use solana_client::{
    nonblocking::rpc_client::RpcClient,
    rpc_config::{RpcAccountInfoConfig, RpcProgramAccountsConfig},
    rpc_filter::RpcFilterType,
};
use solana_sdk::{
    commitment_config::CommitmentConfig,
    instruction::Instruction,
    program_pack::Pack,
    pubkey::Pubkey,
    signature::{Keypair, Signature, Signer},
    transaction::Transaction,
};
use std::sync::Arc;

#[derive(Clone)]
pub struct Chain {
    pub rpc: Arc<RpcClient>,
    pub program_id: Pubkey,
    pub worker: Arc<Keypair>,
}

impl Chain {
    pub fn new(url: &str, program_id: Pubkey, worker: Keypair) -> Chain {
        Chain {
            rpc: Arc::new(RpcClient::new_with_commitment(url.to_string(), CommitmentConfig::confirmed())),
            program_id,
            worker: Arc::new(worker),
        }
    }

    async fn accounts_of_size(&self, size: usize) -> Result<Vec<(Pubkey, Vec<u8>)>> {
        let cfg = RpcProgramAccountsConfig {
            filters: Some(vec![RpcFilterType::DataSize(size as u64)]),
            account_config: RpcAccountInfoConfig { encoding: Some(UiAccountEncoding::Base64), ..Default::default() },
            ..Default::default()
        };
        let accs = self.rpc.get_program_accounts_with_config(&self.program_id, cfg).await?;
        Ok(accs.into_iter().map(|(k, a)| (k, a.data)).collect())
    }

    /// All curves: (mint, curve).
    pub async fn curves(&self) -> Result<Vec<(Pubkey, Curve)>> {
        let mut out = vec![];
        for (_, d) in self.accounts_of_size(CURVE_SIZE).await? {
            if let Ok(c) = Curve::deserialize(&mut &d[..]) {
                out.push((c.mint, c));
            }
        }
        Ok(out)
    }

    /// All redeem orders: (order account, order).
    pub async fn orders(&self) -> Result<Vec<(Pubkey, RedeemOrder)>> {
        let mut out = vec![];
        for (k, d) in self.accounts_of_size(ORDER_SIZE).await? {
            if let Ok(o) = RedeemOrder::deserialize(&mut &d[..]) {
                out.push((k, o));
            }
        }
        Ok(out)
    }

    pub fn mint_for_curve<'a>(&self, curves: &'a [(Pubkey, Curve)], curve_key: &Pubkey) -> Option<&'a (Pubkey, Curve)> {
        curves.iter().find(|(m, _)| curve_pda(m, &self.program_id).0 == *curve_key)
    }

    pub async fn mint_supply(&self, mint: &Pubkey) -> Result<u64> {
        let a = self.rpc.get_account(mint).await?;
        Ok(spl_token::state::Mint::unpack(&a.data)?.supply)
    }

    /// Sign with the worker (plus extra signers) and send.
    pub async fn send(&self, ixs: &[Instruction], extra: &[&Keypair]) -> Result<Signature> {
        let bh = self.rpc.get_latest_blockhash().await?;
        let mut signers: Vec<&Keypair> = vec![self.worker.as_ref()];
        signers.extend_from_slice(extra);
        let tx = Transaction::new_signed_with_payer(ixs, Some(&self.worker.pubkey()), &signers, bh);
        self.rpc.send_and_confirm_transaction(&tx).await.map_err(|e| anyhow!("{e}"))
    }

    pub async fn worker_balance(&self) -> Result<u64> {
        Ok(self.rpc.get_balance(&self.worker.pubkey()).await?)
    }
}

/// Bitcoin txid (hex, as displayed) to the 32 bytes the program stores.
pub fn txid_bytes(hex_txid: &str) -> Result<[u8; 32]> {
    hex::decode(hex_txid)?.try_into().map_err(|_| anyhow!("txid must be 32 bytes"))
}
