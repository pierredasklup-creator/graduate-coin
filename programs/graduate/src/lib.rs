//! Graduate: bonding-curve launchpad whose coins graduate to Bitcoin Runes.
//!
//! Native Solana program (no framework). Instructions:
//! - `Launch`      create the SPL mint, mint the full supply into the curve vault
//! - `Buy`/`Sell`  trade against a constant-product curve with virtual reserves
//! - graduation    the buy that brings real SOL to 80 is clipped and freezes the curve
//! - `RecordEtch`  the worker records the Bitcoin reveal txid that etched the Rune
//! - `OpenRedeem`  burn SPL and open an order to receive the Rune at a Taproot address
//! - `Settle`      the worker records the Bitcoin txid that paid the order
//! - `Refund`      anyone can re-mint an unsettled order after its deadline
//! - `MintLocked`  the worker mints SPL for a Rune deposit; one mint per Bitcoin txid

use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    msg,
    native_token::LAMPORTS_PER_SOL,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    program_pack::Pack,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process_instruction);

/// Virtual SOL reserve at launch for the default 80 SOL curve (virtual = 0.35 x threshold).
pub const VIRTUAL_SOL: u64 = 28 * LAMPORTS_PER_SOL;
/// Default real SOL that fills the curve.
pub const GRAD_SOL: u64 = 80 * LAMPORTS_PER_SOL;
/// Allowed graduation thresholds (test networks use small ones).
pub const MIN_GRAD_SOL: u64 = LAMPORTS_PER_SOL / 10;
pub const MAX_GRAD_SOL: u64 = 1_000 * LAMPORTS_PER_SOL;
/// Trade fee, basis points.
pub const FEE_BPS: u64 = 100;
/// Seconds before an unsettled redeem order can be refunded.
pub const REDEEM_WINDOW: i64 = 72 * 3600;

pub const CURVE_SIZE: usize = 512;
pub const ORDER_SIZE: usize = 256;
pub const RECEIPT_SIZE: usize = 128;

#[derive(BorshSerialize, BorshDeserialize, Debug, Clone, PartialEq)]
pub enum GraduateInstruction {
    /// 0 creator (s,w) 1 mint (s,w) 2 curve (w) 3 vault (w) 4 mint_auth 5 token program 6 system program
    Launch { supply_whole: u64, decimals: u8, rune: String, worker: Pubkey, grad_sol: u64, name: String, ticker: String },
    /// 0 buyer (s,w) 1 curve (w) 2 vault (w) 3 buyer token (w) 4 token program 5 system program
    Buy { lamports_in: u64, min_tokens_out: u64 },
    /// 0 seller (s,w) 1 curve (w) 2 vault (w) 3 seller token (w) 4 token program
    Sell { tokens_in: u64, min_lamports_out: u64 },
    /// 0 worker (s) 1 curve (w)
    RecordEtch { btc_txid: [u8; 32] },
    /// 0 user (s,w) 1 curve 2 mint (w) 3 user token (w) 4 order (w) 5 token program 6 system program
    OpenRedeem { amount: u64, btc_addr: String, nonce: u64 },
    /// 0 worker (s) 1 curve 2 order (w)
    Settle { btc_txid: [u8; 32] },
    /// 0 caller (s) 1 curve 2 mint (w) 3 mint_auth 4 order (w) 5 user token (w) 6 token program
    Refund,
    /// 0 worker (s,w) 1 curve 2 mint (w) 3 mint_auth 4 recipient token (w) 5 receipt (w) 6 token program 7 system program
    MintLocked { amount: u64, btc_txid: [u8; 32] },
}

#[derive(BorshSerialize, BorshDeserialize, Debug, Clone, PartialEq)]
pub struct Curve {
    pub mint: Pubkey,
    pub creator: Pubkey,
    pub worker: Pubkey,
    pub supply: u64,
    pub decimals: u8,
    pub real_sol: u64,
    pub tokens_sold: u64,
    pub fees: u64,
    pub grad_sol: u64,
    pub virtual_sol: u64,
    pub graduated: bool,
    pub etched: bool,
    pub etch_txid: [u8; 32],
    pub rune: String,
    pub name: String,
    pub ticker: String,
    pub created_at: i64,
}

pub const ORDER_OPEN: u8 = 0;
pub const ORDER_SETTLED: u8 = 1;
pub const ORDER_REFUNDED: u8 = 2;

#[derive(BorshSerialize, BorshDeserialize, Debug, Clone, PartialEq)]
pub struct RedeemOrder {
    pub curve: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub btc_addr: String,
    pub deadline: i64,
    pub status: u8,
    pub btc_txid: [u8; 32],
}

#[derive(BorshSerialize, BorshDeserialize, Debug, Clone, PartialEq)]
pub struct LockReceipt {
    pub curve: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub btc_txid: [u8; 32],
}

#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum GraduateError {
    InvalidRuneName = 1,
    BadAccount,
    AlreadyGraduated,
    NotGraduated,
    NotEtched,
    AlreadyEtched,
    Slippage,
    Unauthorized,
    AmountOutOfRange,
    BadAddress,
    OrderNotOpen,
    DeadlineNotReached,
    AlreadyProcessed,
    MathOverflow,
    CurveEmpty,
    BadName,
}

impl From<GraduateError> for ProgramError {
    fn from(e: GraduateError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

// ---------- PDAs ----------
pub fn curve_pda(mint: &Pubkey, program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"curve", mint.as_ref()], program_id)
}
pub fn vault_pda(mint: &Pubkey, program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault", mint.as_ref()], program_id)
}
pub fn mint_auth_pda(mint: &Pubkey, program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"mint_auth", mint.as_ref()], program_id)
}
pub fn order_pda(mint: &Pubkey, user: &Pubkey, nonce: u64, program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"order", mint.as_ref(), user.as_ref(), &nonce.to_le_bytes()], program_id)
}
pub fn receipt_pda(mint: &Pubkey, btc_txid: &[u8; 32], program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"lock", mint.as_ref(), btc_txid], program_id)
}

// ---------- curve math ----------
/// Base units of 10^decimals.
pub fn unit(decimals: u8) -> u64 {
    10u64.pow(decimals as u32)
}
/// Virtual token reserve at launch: 1.08 x supply.
pub fn virtual_tokens(supply: u64) -> u128 {
    supply as u128 * 108 / 100
}
/// Tokens sellable on the curve: 80% of supply.
pub fn sellable(supply: u64) -> u64 {
    (supply as u128 * 80 / 100) as u64
}
fn ceil_div(a: u128, b: u128) -> u128 {
    (a + b - 1) / b
}
/// Tokens out for `net` lamports given the current state (before fees).
pub fn quote_buy(c: &Curve, net: u64) -> u64 {
    let v0 = virtual_tokens(c.supply);
    let k = c.virtual_sol as u128 * v0;
    let vsol = (c.virtual_sol + c.real_sol) as u128;
    let vtok = v0 - c.tokens_sold as u128;
    let new_vtok = ceil_div(k, vsol + net as u128);
    (vtok.saturating_sub(new_vtok)) as u64
}
/// Gross lamports out for selling `tokens` (before fees).
pub fn quote_sell(c: &Curve, tokens: u64) -> u64 {
    let v0 = virtual_tokens(c.supply);
    let k = c.virtual_sol as u128 * v0;
    let vsol = (c.virtual_sol + c.real_sol) as u128;
    let vtok = v0 - c.tokens_sold as u128;
    let new_vsol = ceil_div(k, vtok + tokens as u128);
    (vsol.saturating_sub(new_vsol)) as u64
}

/// Letters A-Z with single • spacers between letters; 13 to 28 letters (Graduate policy).
/// Display name: 1-32 bytes of printable text.
pub fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 32 && !name.chars().any(|c| c.is_control())
}

/// Ticker: 2-10 characters A-Z / 0-9.
pub fn valid_ticker(t: &str) -> bool {
    (2..=10).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub fn valid_rune(rune: &str) -> bool {
    let mut letters = 0usize;
    let mut prev_spacer = true;
    for ch in rune.chars() {
        if ch == '•' {
            if prev_spacer {
                return false;
            }
            prev_spacer = true;
        } else if ch.is_ascii_uppercase() {
            letters += 1;
            prev_spacer = false;
        } else {
            return false;
        }
    }
    !prev_spacer && (13..=28).contains(&letters)
}

fn valid_taproot(addr: &str) -> bool {
    let ok_prefix = addr.starts_with("bc1p") || addr.starts_with("tb1p") || addr.starts_with("bcrt1p");
    ok_prefix && addr.len() <= 90 && addr.chars().all(|c| c.is_ascii_alphanumeric())
}

// ---------- helpers ----------
fn load<T: BorshDeserialize>(acc: &AccountInfo, program_id: &Pubkey) -> Result<T, ProgramError> {
    if acc.owner != program_id {
        return Err(GraduateError::BadAccount.into());
    }
    let data = acc.try_borrow_data()?;
    T::deserialize(&mut &data[..]).map_err(|_| ProgramError::InvalidAccountData)
}
fn store<T: BorshSerialize>(acc: &AccountInfo, v: &T) -> ProgramResult {
    let mut data = acc.try_borrow_mut_data()?;
    let bytes = borsh::to_vec(v).map_err(|_| ProgramError::InvalidAccountData)?;
    if bytes.len() > data.len() {
        return Err(ProgramError::AccountDataTooSmall);
    }
    data[..bytes.len()].copy_from_slice(&bytes);
    Ok(())
}
fn expect_key(acc: &AccountInfo, key: &Pubkey) -> ProgramResult {
    if acc.key != key {
        return Err(GraduateError::BadAccount.into());
    }
    Ok(())
}
#[allow(clippy::too_many_arguments)]
fn create_pda<'a>(
    payer: &AccountInfo<'a>,
    target: &AccountInfo<'a>,
    system: &AccountInfo<'a>,
    space: usize,
    owner: &Pubkey,
    seeds: &[&[u8]],
) -> ProgramResult {
    let rent = Rent::get()?;
    invoke_signed(
        &system_instruction::create_account(payer.key, target.key, rent.minimum_balance(space), space as u64, owner),
        &[payer.clone(), target.clone(), system.clone()],
        &[seeds],
    )
}

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let ix = GraduateInstruction::try_from_slice(data).map_err(|_| ProgramError::InvalidInstructionData)?;
    let it = &mut accounts.iter();
    match ix {
        GraduateInstruction::Launch { supply_whole, decimals, rune, worker, grad_sol, name, ticker } => {
            let creator = next_account_info(it)?;
            let mint = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let vault = next_account_info(it)?;
            let mint_auth = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            let system = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            expect_key(system, &system_program::id())?;
            if !valid_rune(&rune) {
                return Err(GraduateError::InvalidRuneName.into());
            }
            if !valid_name(&name) || !valid_ticker(&ticker) {
                return Err(GraduateError::BadName.into());
            }
            if !(MIN_GRAD_SOL..=MAX_GRAD_SOL).contains(&grad_sol) || decimals > 9 {
                return Err(GraduateError::AmountOutOfRange.into());
            }
            let supply = supply_whole.checked_mul(unit(decimals)).ok_or(GraduateError::MathOverflow)?;
            let (curve_key, curve_bump) = curve_pda(mint.key, program_id);
            let (vault_key, vault_bump) = vault_pda(mint.key, program_id);
            let (auth_key, _) = mint_auth_pda(mint.key, program_id);
            expect_key(curve, &curve_key)?;
            expect_key(vault, &vault_key)?;
            expect_key(mint_auth, &auth_key)?;
            let rent = Rent::get()?;
            invoke(
                &system_instruction::create_account(
                    creator.key,
                    mint.key,
                    rent.minimum_balance(spl_token::state::Mint::LEN),
                    spl_token::state::Mint::LEN as u64,
                    &spl_token::id(),
                ),
                &[creator.clone(), mint.clone(), system.clone()],
            )?;
            invoke(
                &spl_token::instruction::initialize_mint2(&spl_token::id(), mint.key, &auth_key, None, decimals)?,
                &[mint.clone()],
            )?;
            create_pda(creator, curve, system, CURVE_SIZE, program_id, &[b"curve", mint.key.as_ref(), &[curve_bump]])?;
            create_pda(
                creator,
                vault,
                system,
                spl_token::state::Account::LEN,
                &spl_token::id(),
                &[b"vault", mint.key.as_ref(), &[vault_bump]],
            )?;
            invoke(
                &spl_token::instruction::initialize_account3(&spl_token::id(), vault.key, mint.key, &curve_key)?,
                &[vault.clone(), mint.clone()],
            )?;
            let (_, auth_bump) = mint_auth_pda(mint.key, program_id);
            invoke_signed(
                &spl_token::instruction::mint_to(&spl_token::id(), mint.key, vault.key, &auth_key, &[], supply)?,
                &[mint.clone(), vault.clone(), mint_auth.clone()],
                &[&[b"mint_auth", mint.key.as_ref(), &[auth_bump]]],
            )?;
            let state = Curve {
                mint: *mint.key,
                creator: *creator.key,
                worker,
                supply,
                decimals,
                real_sol: 0,
                tokens_sold: 0,
                fees: 0,
                grad_sol,
                virtual_sol: grad_sol / 80 * 28,
                graduated: false,
                etched: false,
                etch_txid: [0; 32],
                rune: rune.clone(),
                name,
                ticker: ticker.clone(),
                created_at: Clock::get()?.unix_timestamp,
            };
            store(curve, &state)?;
            msg!("LAUNCH mint={} rune={} ticker={} supply={}", mint.key, rune, ticker, supply);
            Ok(())
        }

        GraduateInstruction::Buy { lamports_in, min_tokens_out } => {
            let buyer = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let vault = next_account_info(it)?;
            let buyer_token = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            let system = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            let mut c: Curve = load(curve, program_id)?;
            expect_key(curve, &curve_pda(&c.mint, program_id).0)?;
            let (vault_key, _) = vault_pda(&c.mint, program_id);
            expect_key(vault, &vault_key)?;
            if c.graduated {
                return Err(GraduateError::AlreadyGraduated.into());
            }
            let mut fee = lamports_in * FEE_BPS / 10_000;
            let mut net = lamports_in - fee;
            let room = c.grad_sol - c.real_sol;
            if net >= room {
                net = room;
                fee = net * FEE_BPS / (10_000 - FEE_BPS);
            }
            if net == 0 {
                return Err(GraduateError::AmountOutOfRange.into());
            }
            let remaining = sellable(c.supply) - c.tokens_sold;
            let out = if c.real_sol + net == c.grad_sol { remaining } else { quote_buy(&c, net).min(remaining) };
            if out == 0 {
                return Err(GraduateError::CurveEmpty.into());
            }
            if out < min_tokens_out {
                return Err(GraduateError::Slippage.into());
            }
            invoke(
                &system_instruction::transfer(buyer.key, curve.key, net + fee),
                &[buyer.clone(), curve.clone(), system.clone()],
            )?;
            let (_, curve_bump) = curve_pda(&c.mint, program_id);
            invoke_signed(
                &spl_token::instruction::transfer(&spl_token::id(), vault.key, buyer_token.key, curve.key, &[], out)?,
                &[vault.clone(), buyer_token.clone(), curve.clone()],
                &[&[b"curve", c.mint.as_ref(), &[curve_bump]]],
            )?;
            c.real_sol += net;
            c.fees += fee;
            c.tokens_sold += out;
            msg!("BUY buyer={} lamports={} tokens={} real_sol={}", buyer.key, net + fee, out, c.real_sol);
            if c.real_sol == c.grad_sol {
                c.graduated = true;
                msg!("GRADUATED mint={} rune={} tokens_sold={}", c.mint, c.rune, c.tokens_sold);
            }
            store(curve, &c)
        }

        GraduateInstruction::Sell { tokens_in, min_lamports_out } => {
            let seller = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let vault = next_account_info(it)?;
            let seller_token = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            let mut c: Curve = load(curve, program_id)?;
            expect_key(curve, &curve_pda(&c.mint, program_id).0)?;
            expect_key(vault, &vault_pda(&c.mint, program_id).0)?;
            if c.graduated {
                return Err(GraduateError::AlreadyGraduated.into());
            }
            if tokens_in == 0 || tokens_in > c.tokens_sold {
                return Err(GraduateError::AmountOutOfRange.into());
            }
            let gross = quote_sell(&c, tokens_in).min(c.real_sol);
            let fee = gross * FEE_BPS / 10_000;
            let out = gross - fee;
            if out < min_lamports_out {
                return Err(GraduateError::Slippage.into());
            }
            invoke(
                &spl_token::instruction::transfer(&spl_token::id(), seller_token.key, vault.key, seller.key, &[], tokens_in)?,
                &[seller_token.clone(), vault.clone(), seller.clone()],
            )?;
            **curve.try_borrow_mut_lamports()? -= out;
            **seller.try_borrow_mut_lamports()? += out;
            c.real_sol -= gross;
            c.fees += fee;
            c.tokens_sold -= tokens_in;
            msg!("SELL seller={} tokens={} lamports={} real_sol={}", seller.key, tokens_in, out, c.real_sol);
            store(curve, &c)
        }

        GraduateInstruction::RecordEtch { btc_txid } => {
            let worker = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let mut c: Curve = load(curve, program_id)?;
            if !worker.is_signer || *worker.key != c.worker {
                return Err(GraduateError::Unauthorized.into());
            }
            if !c.graduated {
                return Err(GraduateError::NotGraduated.into());
            }
            if c.etched {
                return Err(GraduateError::AlreadyEtched.into());
            }
            c.etched = true;
            c.etch_txid = btc_txid;
            msg!("ETCHED mint={} rune={}", c.mint, c.rune);
            store(curve, &c)
        }

        GraduateInstruction::OpenRedeem { amount, btc_addr, nonce } => {
            let user = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let mint = next_account_info(it)?;
            let user_token = next_account_info(it)?;
            let order = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            let system = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            let c: Curve = load(curve, program_id)?;
            expect_key(mint, &c.mint)?;
            if !c.etched {
                return Err(GraduateError::NotEtched.into());
            }
            let min = 10_000 * unit(c.decimals);
            let max = c.supply / 50;
            if amount < min || amount > max {
                return Err(GraduateError::AmountOutOfRange.into());
            }
            if !valid_taproot(&btc_addr) {
                return Err(GraduateError::BadAddress.into());
            }
            let (order_key, bump) = order_pda(mint.key, user.key, nonce, program_id);
            expect_key(order, &order_key)?;
            invoke(
                &spl_token::instruction::burn(&spl_token::id(), user_token.key, mint.key, user.key, &[], amount)?,
                &[user_token.clone(), mint.clone(), user.clone()],
            )?;
            create_pda(
                user,
                order,
                system,
                ORDER_SIZE,
                program_id,
                &[b"order", mint.key.as_ref(), user.key.as_ref(), &nonce.to_le_bytes(), &[bump]],
            )?;
            let now = Clock::get()?.unix_timestamp;
            let o = RedeemOrder {
                curve: *curve.key,
                user: *user.key,
                amount,
                btc_addr: btc_addr.clone(),
                deadline: now + REDEEM_WINDOW,
                status: ORDER_OPEN,
                btc_txid: [0; 32],
            };
            store(order, &o)?;
            msg!("REDEEM_OPEN order={} amount={} to={}", order.key, amount, btc_addr);
            Ok(())
        }

        GraduateInstruction::Settle { btc_txid } => {
            let worker = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let order = next_account_info(it)?;
            let c: Curve = load(curve, program_id)?;
            if !worker.is_signer || *worker.key != c.worker {
                return Err(GraduateError::Unauthorized.into());
            }
            let mut o: RedeemOrder = load(order, program_id)?;
            if o.curve != *curve.key {
                return Err(GraduateError::BadAccount.into());
            }
            if o.status != ORDER_OPEN {
                return Err(GraduateError::OrderNotOpen.into());
            }
            o.status = ORDER_SETTLED;
            o.btc_txid = btc_txid;
            msg!("REDEEM_SETTLED order={}", order.key);
            store(order, &o)
        }

        GraduateInstruction::Refund => {
            let _caller = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let mint = next_account_info(it)?;
            let mint_auth = next_account_info(it)?;
            let order = next_account_info(it)?;
            let user_token = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            let c: Curve = load(curve, program_id)?;
            expect_key(mint, &c.mint)?;
            let (auth_key, auth_bump) = mint_auth_pda(mint.key, program_id);
            expect_key(mint_auth, &auth_key)?;
            let mut o: RedeemOrder = load(order, program_id)?;
            if o.curve != *curve.key {
                return Err(GraduateError::BadAccount.into());
            }
            if o.status != ORDER_OPEN {
                return Err(GraduateError::OrderNotOpen.into());
            }
            if Clock::get()?.unix_timestamp <= o.deadline {
                return Err(GraduateError::DeadlineNotReached.into());
            }
            let ta = spl_token::state::Account::unpack(&user_token.try_borrow_data()?)?;
            if ta.owner != o.user || ta.mint != c.mint {
                return Err(GraduateError::BadAccount.into());
            }
            invoke_signed(
                &spl_token::instruction::mint_to(&spl_token::id(), mint.key, user_token.key, &auth_key, &[], o.amount)?,
                &[mint.clone(), user_token.clone(), mint_auth.clone()],
                &[&[b"mint_auth", mint.key.as_ref(), &[auth_bump]]],
            )?;
            o.status = ORDER_REFUNDED;
            msg!("REDEEM_REFUNDED order={} amount={}", order.key, o.amount);
            store(order, &o)
        }

        GraduateInstruction::MintLocked { amount, btc_txid } => {
            let worker = next_account_info(it)?;
            let curve = next_account_info(it)?;
            let mint = next_account_info(it)?;
            let mint_auth = next_account_info(it)?;
            let recipient_token = next_account_info(it)?;
            let receipt = next_account_info(it)?;
            let token_program = next_account_info(it)?;
            let system = next_account_info(it)?;
            expect_key(token_program, &spl_token::id())?;
            let c: Curve = load(curve, program_id)?;
            if !worker.is_signer || *worker.key != c.worker {
                return Err(GraduateError::Unauthorized.into());
            }
            if !c.etched {
                return Err(GraduateError::NotEtched.into());
            }
            expect_key(mint, &c.mint)?;
            let (auth_key, auth_bump) = mint_auth_pda(mint.key, program_id);
            expect_key(mint_auth, &auth_key)?;
            let (receipt_key, rbump) = receipt_pda(mint.key, &btc_txid, program_id);
            expect_key(receipt, &receipt_key)?;
            if receipt.data_len() > 0 || receipt.lamports() > 0 {
                return Err(GraduateError::AlreadyProcessed.into());
            }
            if amount == 0 {
                return Err(GraduateError::AmountOutOfRange.into());
            }
            create_pda(worker, receipt, system, RECEIPT_SIZE, program_id, &[b"lock", mint.key.as_ref(), &btc_txid, &[rbump]])?;
            let ta = spl_token::state::Account::unpack(&recipient_token.try_borrow_data()?)?;
            if ta.mint != c.mint {
                return Err(GraduateError::BadAccount.into());
            }
            invoke_signed(
                &spl_token::instruction::mint_to(&spl_token::id(), mint.key, recipient_token.key, &auth_key, &[], amount)?,
                &[mint.clone(), recipient_token.clone(), mint_auth.clone()],
                &[&[b"mint_auth", mint.key.as_ref(), &[auth_bump]]],
            )?;
            store(receipt, &LockReceipt { curve: *curve.key, recipient: ta.owner, amount, btc_txid })?;
            msg!("LOCK_MINTED amount={} recipient={}", amount, ta.owner);
            Ok(())
        }
    }
}

/// Instruction builders shared by the tests, the worker and clients.
pub mod ix {
    use super::*;
    use solana_program::instruction::{AccountMeta, Instruction};

    fn build(program_id: &Pubkey, data: GraduateInstruction, accounts: Vec<AccountMeta>) -> Instruction {
        Instruction { program_id: *program_id, accounts, data: borsh::to_vec(&data).expect("serialize") }
    }
    pub fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(
            &[owner.as_ref(), spl_token::id().as_ref(), mint.as_ref()],
            &ASSOCIATED_TOKEN_PROGRAM_ID,
        )
        .0
    }
    /// Associated Token Account program id.
    pub const ASSOCIATED_TOKEN_PROGRAM_ID: Pubkey = solana_program::pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

    /// Create the owner's associated token account if missing (idempotent).
    pub fn create_ata_idempotent(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
        Instruction {
            program_id: ASSOCIATED_TOKEN_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new(*payer, true),
                AccountMeta::new(ata(owner, mint), false),
                AccountMeta::new_readonly(*owner, false),
                AccountMeta::new_readonly(*mint, false),
                AccountMeta::new_readonly(system_program::id(), false),
                AccountMeta::new_readonly(spl_token::id(), false),
            ],
            data: vec![1],
        }
    }
    #[allow(clippy::too_many_arguments)]
    pub fn launch(program_id: &Pubkey, creator: &Pubkey, mint: &Pubkey, supply_whole: u64, decimals: u8, rune: &str, worker: &Pubkey, grad_sol: u64) -> Instruction {
        launch_named(program_id, creator, mint, supply_whole, decimals, rune, worker, grad_sol, "Graduate Test Coin", "GTEST")
    }
    #[allow(clippy::too_many_arguments)]
    pub fn launch_named(
        program_id: &Pubkey,
        creator: &Pubkey,
        mint: &Pubkey,
        supply_whole: u64,
        decimals: u8,
        rune: &str,
        worker: &Pubkey,
        grad_sol: u64,
        name: &str,
        ticker: &str,
    ) -> Instruction {
        build(
            program_id,
            GraduateInstruction::Launch {
                supply_whole,
                decimals,
                rune: rune.to_string(),
                worker: *worker,
                grad_sol,
                name: name.to_string(),
                ticker: ticker.to_string(),
            },
            vec![
                AccountMeta::new(*creator, true),
                AccountMeta::new(*mint, true),
                AccountMeta::new(curve_pda(mint, program_id).0, false),
                AccountMeta::new(vault_pda(mint, program_id).0, false),
                AccountMeta::new_readonly(mint_auth_pda(mint, program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        )
    }
    pub fn buy(program_id: &Pubkey, buyer: &Pubkey, mint: &Pubkey, lamports_in: u64, min_tokens_out: u64) -> Instruction {
        build(
            program_id,
            GraduateInstruction::Buy { lamports_in, min_tokens_out },
            vec![
                AccountMeta::new(*buyer, true),
                AccountMeta::new(curve_pda(mint, program_id).0, false),
                AccountMeta::new(vault_pda(mint, program_id).0, false),
                AccountMeta::new(ata(buyer, mint), false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        )
    }
    pub fn sell(program_id: &Pubkey, seller: &Pubkey, mint: &Pubkey, tokens_in: u64, min_lamports_out: u64) -> Instruction {
        build(
            program_id,
            GraduateInstruction::Sell { tokens_in, min_lamports_out },
            vec![
                AccountMeta::new(*seller, true),
                AccountMeta::new(curve_pda(mint, program_id).0, false),
                AccountMeta::new(vault_pda(mint, program_id).0, false),
                AccountMeta::new(ata(seller, mint), false),
                AccountMeta::new_readonly(spl_token::id(), false),
            ],
        )
    }
    pub fn record_etch(program_id: &Pubkey, worker: &Pubkey, mint: &Pubkey, btc_txid: [u8; 32]) -> Instruction {
        build(
            program_id,
            GraduateInstruction::RecordEtch { btc_txid },
            vec![AccountMeta::new_readonly(*worker, true), AccountMeta::new(curve_pda(mint, program_id).0, false)],
        )
    }
    pub fn open_redeem(program_id: &Pubkey, user: &Pubkey, mint: &Pubkey, amount: u64, btc_addr: &str, nonce: u64) -> Instruction {
        build(
            program_id,
            GraduateInstruction::OpenRedeem { amount, btc_addr: btc_addr.to_string(), nonce },
            vec![
                AccountMeta::new(*user, true),
                AccountMeta::new_readonly(curve_pda(mint, program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new(ata(user, mint), false),
                AccountMeta::new(order_pda(mint, user, nonce, program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        )
    }
    pub fn settle(program_id: &Pubkey, worker: &Pubkey, mint: &Pubkey, order: &Pubkey, btc_txid: [u8; 32]) -> Instruction {
        build(
            program_id,
            GraduateInstruction::Settle { btc_txid },
            vec![
                AccountMeta::new_readonly(*worker, true),
                AccountMeta::new_readonly(curve_pda(mint, program_id).0, false),
                AccountMeta::new(*order, false),
            ],
        )
    }
    pub fn refund(program_id: &Pubkey, caller: &Pubkey, mint: &Pubkey, order: &Pubkey, user: &Pubkey) -> Instruction {
        build(
            program_id,
            GraduateInstruction::Refund,
            vec![
                AccountMeta::new_readonly(*caller, true),
                AccountMeta::new_readonly(curve_pda(mint, program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new_readonly(mint_auth_pda(mint, program_id).0, false),
                AccountMeta::new(*order, false),
                AccountMeta::new(ata(user, mint), false),
                AccountMeta::new_readonly(spl_token::id(), false),
            ],
        )
    }
    pub fn mint_locked(program_id: &Pubkey, worker: &Pubkey, mint: &Pubkey, recipient: &Pubkey, amount: u64, btc_txid: [u8; 32]) -> Instruction {
        build(
            program_id,
            GraduateInstruction::MintLocked { amount, btc_txid },
            vec![
                AccountMeta::new(*worker, true),
                AccountMeta::new_readonly(curve_pda(mint, program_id).0, false),
                AccountMeta::new(*mint, false),
                AccountMeta::new_readonly(mint_auth_pda(mint, program_id).0, false),
                AccountMeta::new(ata(recipient, mint), false),
                AccountMeta::new(receipt_pda(mint, &btc_txid, program_id).0, false),
                AccountMeta::new_readonly(spl_token::id(), false),
                AccountMeta::new_readonly(system_program::id(), false),
            ],
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rune_names() {
        assert!(valid_rune("GRADUATE•TEST•COIN"));
        assert!(valid_rune("MEMPOOLMOTHCOIN"));
        assert!(!valid_rune("SHORT•NAME"));
        assert!(!valid_rune("•GRADUATETESTCOIN"));
        assert!(!valid_rune("GRADUATE••TESTCOIN"));
        assert!(!valid_rune("GRADUATE•TEST•COIN•"));
        assert!(!valid_rune("graduatetestcoin"));
        assert!(valid_ticker("MOTH") && valid_ticker("GR8") && !valid_ticker("m") && !valid_ticker("TOOLONGTICKER") && !valid_ticker("AB-C"));
        assert!(valid_name("Mempool Moth") && !valid_name("  ") && !valid_name(&"x".repeat(33)));
    }

    #[test]
    fn curve_sells_exactly_eighty_percent() {
        for grad in [GRAD_SOL, 2 * solana_program::native_token::LAMPORTS_PER_SOL] {
        let supply = 1_000_000_000 * unit(6);
        let c = Curve {
            mint: Pubkey::default(),
            creator: Pubkey::default(),
            worker: Pubkey::default(),
            supply,
            decimals: 6,
            real_sol: 0,
            tokens_sold: 0,
            fees: 0,
            grad_sol: grad,
            virtual_sol: grad / 80 * 28,
            graduated: false,
            etched: false,
            etch_txid: [0; 32],
            rune: String::new(),
            name: String::new(),
            ticker: String::new(),
            created_at: 0,
        };
        let out = quote_buy(&c, grad);
        let diff = (out as i128 - sellable(supply) as i128).abs();
        assert!(diff <= 2, "grad={grad} out={out} sellable={}", sellable(supply));
        }
    }
}
