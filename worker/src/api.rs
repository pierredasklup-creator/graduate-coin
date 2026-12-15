//! Small JSON API for the website.
//!
//! GET  /api/status                 network, program, worker, sync state, reserve funding address
//! GET  /api/reserve                per graduated coin: Rune held by the reserve vs SPL supply
//! POST /api/deposit-address        {"wallet": "<solana pubkey>"} -> {"address": "<taproot>"}
//! GET  /api/activity?wallet=<key>  that wallet's redeem payouts and lock deposits

use crate::tasks::{blk, State};
use axum::{
    extract::{Query, State as AxState},
    http::{HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use solana_sdk::{pubkey::Pubkey, signature::Signer};
use std::str::FromStr;
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};

type S = AxState<Arc<State>>;

fn err(code: StatusCode, msg: impl ToString) -> Response {
    (code, Json(json!({ "error": msg.to_string() }))).into_response()
}

pub fn router(st: Arc<State>) -> Router {
    let cors = if st.cfg.allowed_origin == "*" {
        CorsLayer::new().allow_origin(Any).allow_methods(Any).allow_headers(Any)
    } else {
        let origins: Vec<HeaderValue> = st.cfg.allowed_origin.split(',').filter_map(|o| o.trim().parse().ok()).collect();
        CorsLayer::new().allow_origin(origins).allow_methods(Any).allow_headers(Any)
    };
    Router::new()
        .route("/api/status", get(status))
        .route("/api/reserve", get(reserve))
        .route("/api/deposit-address", post(deposit_address))
        .route("/api/activity", get(activity))
        .layer(cors)
        .with_state(st)
}

async fn status(AxState(st): S) -> Response {
    let b = st.btc.clone();
    let w = st.cfg.reserve_wallet.clone();
    let (height, ord_height, funding, sats) = blk(move || {
        let funding = b.funding_address(&w).ok();
        let sats = b.cardinal_sats(&w).ok();
        (b.height().ok(), b.ord_height(), funding, sats)
    })
    .await;
    let sol = st.chain.worker_balance().await.ok();
    Json(json!({
        "network": { "solana": st.cfg.solana_rpc_url, "bitcoin": st.cfg.network },
        "program_id": st.chain.program_id.to_string(),
        "worker": st.chain.worker.pubkey().to_string(),
        "worker_sol_lamports": sol,
        "bitcoin_height": height,
        "ord_height": ord_height,
        "synced": matches!((height, ord_height), (Some(h), Some(o)) if o >= h),
        "reserve_funding_address": funding,
        "reserve_cardinal_sats": sats,
        "deposit_confirmations": st.cfg.deposit_confs,
    }))
    .into_response()
}

async fn reserve(AxState(st): S) -> Response {
    let etchings = match st.db.etchings() {
        Ok(e) => e,
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e),
    };
    let mut rows: Vec<Value> = vec![];
    for e in etchings {
        let Ok(mint) = Pubkey::from_str(&e.mint) else { continue };
        let supply = st.chain.mint_supply(&mint).await.ok();
        let decimals = st.chain.curves().await.ok().and_then(|cs| cs.into_iter().find(|(m, _)| *m == mint).map(|(_, c)| c.decimals)).unwrap_or(0);
        let (b, cfg, rune) = (st.btc.clone(), st.cfg.clone(), e.rune.clone());
        let held = blk(move || {
            let r = b.rune_balance(&cfg.reserve_wallet, &rune, decimals as u32).unwrap_or(0);
            let i = b.rune_balance(&cfg.intake_wallet, &rune, decimals as u32).unwrap_or(0);
            r + i
        })
        .await;
        rows.push(json!({
            "mint": e.mint,
            "rune": e.rune,
            "status": e.status,
            "reveal_txid": e.reveal_txid,
            "decimals": decimals,
            "reserve_base_units": held.to_string(),
            "spl_supply_base_units": supply.map(|s| s.to_string()),
            "matches": e.status == "recorded" && supply.map(|s| s as u128 == held).unwrap_or(false),
        }));
    }
    Json(json!({ "coins": rows })).into_response()
}

#[derive(Deserialize)]
struct DepositReq {
    wallet: String,
}

async fn deposit_address(AxState(st): S, Json(req): Json<DepositReq>) -> Response {
    if Pubkey::from_str(&req.wallet).is_err() {
        return err(StatusCode::BAD_REQUEST, "wallet must be a Solana public key");
    }
    match st.db.deposit_address(&req.wallet) {
        Ok(Some(a)) => return Json(json!({ "address": a })).into_response(),
        Ok(None) => {}
        Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
    let (b, w) = (st.btc.clone(), st.cfg.intake_wallet.clone());
    match blk(move || b.receive(&w)).await {
        Ok(addr) => {
            if let Err(e) = st.db.add_deposit_address(&addr, &req.wallet) {
                return err(StatusCode::INTERNAL_SERVER_ERROR, e);
            }
            // a concurrent request may have won; return whichever is stored
            let stored = st.db.deposit_address(&req.wallet).ok().flatten().unwrap_or(addr);
            Json(json!({ "address": stored })).into_response()
        }
        Err(e) => err(StatusCode::SERVICE_UNAVAILABLE, format!("bitcoin wallet unavailable: {e:#}")),
    }
}

#[derive(Deserialize)]
struct WalletQ {
    wallet: String,
}

async fn activity(AxState(st): S, Query(q): Query<WalletQ>) -> Response {
    let payouts = st.db.payouts_for(&q.wallet).unwrap_or_default();
    let credits = st.db.credits_for(&q.wallet).unwrap_or_default();
    let address = st.db.deposit_address(&q.wallet).ok().flatten();
    Json(json!({ "deposit_address": address, "redeems": payouts, "deposits": credits })).into_response()
}
