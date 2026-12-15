//! Deploy the program with the upgradeable BPF loader, signed by keys that never leave this machine.

use anyhow::{anyhow, Result};
use solana_client::nonblocking::rpc_client::RpcClient;
use solana_sdk::{
    bpf_loader_upgradeable::{self, UpgradeableLoaderState},
    instruction::Instruction,
    signature::{Keypair, Signer},
    transaction::Transaction,
};

async fn send(rpc: &RpcClient, ixs: &[Instruction], payer: &Keypair, extra: &[&Keypair]) -> Result<()> {
    let bh = rpc.get_latest_blockhash().await?;
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra);
    let tx = Transaction::new_signed_with_payer(ixs, Some(&payer.pubkey()), &signers, bh);
    rpc.send_and_confirm_transaction(&tx).await.map_err(|e| anyhow!("{e}"))?;
    Ok(())
}

pub async fn deploy(rpc: &RpcClient, payer: &Keypair, program: &Keypair, so: &[u8]) -> Result<()> {
    if let Ok(acc) = rpc.get_account(&program.pubkey()).await {
        if acc.executable {
            println!("Program {} is already deployed.", program.pubkey());
            return Ok(());
        }
    }
    let len = so.len();
    let max_len = len + 16 * 1024;
    let buffer = Keypair::new();
    let need = rpc.get_minimum_balance_for_rent_exemption(UpgradeableLoaderState::size_of_buffer(len)).await?
        + rpc.get_minimum_balance_for_rent_exemption(UpgradeableLoaderState::size_of_programdata(max_len)).await?
        + rpc.get_minimum_balance_for_rent_exemption(UpgradeableLoaderState::size_of_program()).await?;
    let have = rpc.get_balance(&payer.pubkey()).await?;
    println!("Deploying {} bytes as {}; needs about {:.3} SOL, wallet has {:.3} SOL", len, program.pubkey(), need as f64 / 1e9, have as f64 / 1e9);
    if have < need + 50_000_000 {
        return Err(anyhow!("fund {} with more devnet SOL and try again", payer.pubkey()));
    }

    let buf_lamports = rpc.get_minimum_balance_for_rent_exemption(UpgradeableLoaderState::size_of_buffer(len)).await?;
    let ixs = bpf_loader_upgradeable::create_buffer(&payer.pubkey(), &buffer.pubkey(), &payer.pubkey(), buf_lamports, len)?;
    send(rpc, &ixs, payer, &[&buffer]).await?;

    const CHUNK: usize = 900;
    let total = len.div_ceil(CHUNK);
    for (i, chunk) in so.chunks(CHUNK).enumerate() {
        let ix = bpf_loader_upgradeable::write(&buffer.pubkey(), &payer.pubkey(), (i * CHUNK) as u32, chunk.to_vec());
        let mut tries = 0;
        loop {
            match send(rpc, &[ix.clone()], payer, &[]).await {
                Ok(()) => break,
                Err(e) if tries < 5 => {
                    tries += 1;
                    eprintln!("chunk {i} retry {tries}: {e}");
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                }
                Err(e) => return Err(e),
            }
        }
        if i % 25 == 0 || i + 1 == total {
            println!("  wrote {}/{} chunks", i + 1, total);
        }
    }

    let program_lamports = rpc.get_minimum_balance_for_rent_exemption(UpgradeableLoaderState::size_of_program()).await?;
    let ixs = bpf_loader_upgradeable::deploy_with_max_program_len(&payer.pubkey(), &program.pubkey(), &buffer.pubkey(), &payer.pubkey(), program_lamports, max_len)?;
    send(rpc, &ixs, payer, &[program]).await?;
    println!("Deployed program {}", program.pubkey());
    Ok(())
}
