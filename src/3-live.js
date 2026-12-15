<script>
/* Live mode: real curves on Solana, the visitor's own wallet, and the worker API.
   Active only when config.js sets programId; otherwise the demo simulation runs. */
{
const G=window.GRAD, A=G.app;
if(A.LIVE){
const {$,$$,esc}=G, {fmt,big,short,toast,W}=A, CFG=A.CFG;
const API=(CFG.api||'').replace(/\/+$/,''), CLUSTER=CFG.network||'devnet', GRAD_SOL=+CFG.gradSol||2;
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', ATA='ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', SYS='11111111111111111111111111111111';
const ERRORS={1:'The rune name is not valid',2:'An account did not match',3:'This curve has already graduated',4:'This coin has not graduated yet',5:'The Rune is not etched yet',
  7:'The price moved more than 2% before your transaction landed. Try again.',8:'Not authorised',9:'Amount is out of range',10:'Not a valid Taproot address for this network',
  11:'Order is not open',12:'The refund window has not passed',13:'Already processed',14:'Amount too large',15:'Nothing left on the curve',16:'Name or ticker is not valid'};
let w3=null, conn=null, PID=null, provider=null, status=null, btcNet='signet', hrp='tb1p';
const live=G.live={loaded:false,btcNet,taproot:{re:/^tb1p[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/,hrp}};

/* helpers */
const enc=s=>new TextEncoder().encode(s);
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const loadW3=()=>window.solanaWeb3?Promise.resolve(window.solanaWeb3):new Promise((res,rej)=>{const s=document.createElement('script');s.src='vendor/solana-web3.min.js';s.onload=()=>res(window.solanaWeb3);s.onerror=()=>rej(new Error('Could not load the Solana library'));document.head.append(s);});
const api=async(path,body)=>{if(!API)throw new Error('No worker API is configured');const r=await fetch(API+path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('Worker API error '+r.status));return j;};
live.solTx=sig=>`https://explorer.solana.com/tx/${sig}?cluster=${encodeURIComponent(CLUSTER)}`;
live.solAddr=a=>`https://explorer.solana.com/address/${a}?cluster=${encodeURIComponent(CLUSTER)}`;
live.btcTx=t=>CFG.btcExplorer?CFG.btcExplorer.replace('{txid}',t):btcNet==='signet'?`https://mempool.space/signet/tx/${t}`:btcNet==='testnet'?`https://mempool.space/testnet/tx/${t}`:btcNet==='bitcoin'||btcNet==='mainnet'?`https://mempool.space/tx/${t}`:'#';
const link=(href,txt)=>href&&href!=='#'?`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(txt)}</a>`:esc(txt);
const errMsg=e=>{const s=String(e&&e.message||e);const m=s.match(/custom program error: 0x([0-9a-f]+)/i);if(m){const c=parseInt(m[1],16);return ERRORS[c]||('Program error '+c);}
  if(/User rejected|rejected the request|declined/i.test(s))return 'You declined the request in your wallet';
  if(/insufficient (funds|lamports)|Attempt to debit an account but found no record/i.test(s))return 'Not enough devnet SOL for this transaction and its fees';
  if(/blockhash not found|block height exceeded/i.test(s))return 'The transaction expired before it landed. Try again.';
  return s.length>180?s.slice(0,180)+'…':s;};

/* borsh */
const Wr=()=>{const b=[];const o={u8:v=>(b.push(v&255),o),u32:v=>{for(let i=0;i<4;i++)b.push((v>>>(8*i))&255);return o;},
  u64:v=>{let x=BigInt(v);for(let i=0;i<8;i++){b.push(Number(x&255n));x>>=8n;}return o;},str:s=>{const e=enc(s);o.u32(e.length);b.push(...e);return o;},key:k=>(b.push(...k.toBytes()),o),done:()=>Uint8Array.from(b)};return o;};
const Rd=d=>{let o=0;const dv=new DataView(d.buffer,d.byteOffset,d.byteLength);return {u8:()=>d[o++],bool:()=>d[o++]!==0,
  u64:()=>{const v=dv.getBigUint64(o,true);o+=8;return v;},i64:()=>{const v=dv.getBigInt64(o,true);o+=8;return v;},
  key:()=>{const k=new w3.PublicKey(d.slice(o,o+32));o+=32;return k;},bytes:n=>{const v=d.slice(o,o+n);o+=n;return v;},
  str:()=>{const n=dv.getUint32(o,true);o+=4;const v=new TextDecoder().decode(d.slice(o,o+n));o+=n;return v;}};};
const decodeCurve=d=>{const r=Rd(d);return {mint:r.key(),creator:r.key(),worker:r.key(),supply:r.u64(),decimals:r.u8(),real_sol:r.u64(),tokens_sold:r.u64(),fees:r.u64(),
  grad_sol:r.u64(),virtual_sol:r.u64(),graduated:r.bool(),etched:r.bool(),etch_txid:r.bytes(32),rune:r.str(),name:r.str(),ticker:r.str(),created_at:r.i64()};};

/* curve math, identical to the program (integer lamports and base units) */
const ceil=(a,b)=>(a+b-1n)/b;
const quoteBuy=(cv,lamportsIn)=>{let net=lamportsIn-lamportsIn*100n/10000n;const room=cv.grad_sol-cv.real_sol;if(net>=room)net=room;if(net<=0n)return 0n;
  const remaining=cv.supply*80n/100n-cv.tokens_sold;if(cv.real_sol+net===cv.grad_sol)return remaining;
  const v0=cv.supply*108n/100n,k=cv.virtual_sol*v0,vsol=cv.virtual_sol+cv.real_sol,vtok=v0-cv.tokens_sold,nv=ceil(k,vsol+net);const out=vtok>nv?vtok-nv:0n;return out<remaining?out:remaining;};
const quoteSell=(cv,tokens)=>{const v0=cv.supply*108n/100n,k=cv.virtual_sol*v0,vsol=cv.virtual_sol+cv.real_sol,vtok=v0-cv.tokens_sold,nv=ceil(k,vtok+tokens);
  let g=vsol>nv?vsol-nv:0n;if(g>cv.real_sol)g=cv.real_sol;return g-g*100n/10000n;};
live.params=(supplyWhole,grad=GRAD_SOL)=>{const vSol0=grad/80*28,vTok0=supplyWhole*1.08;return {vSol0,vTok0,supply:supplyWhole,grad,K:vSol0*vTok0};};

/* accounts and instructions */
const pk=s=>new w3.PublicKey(s);
const pda=seeds=>w3.PublicKey.findProgramAddressSync(seeds,PID)[0];
const curvePda=m=>pda([enc('curve'),m.toBytes()]), vaultPda=m=>pda([enc('vault'),m.toBytes()]), authPda=m=>pda([enc('mint_auth'),m.toBytes()]);
const ataOf=(owner,mint)=>w3.PublicKey.findProgramAddressSync([owner.toBytes(),pk(TOKEN).toBytes(),mint.toBytes()],pk(ATA))[0];
const ix=(keys,data,pid=PID)=>new w3.TransactionInstruction({programId:pid,keys:keys.map(([k,s,w])=>({pubkey:k,isSigner:!!s,isWritable:!!w})),data});
const createAta=(payer,owner,mint)=>ix([[payer,1,1],[ataOf(owner,mint),0,1],[owner],[mint],[pk(SYS)],[pk(TOKEN)]],Uint8Array.of(1),pk(ATA));
const ixLaunch=(creator,mint,a,worker)=>ix([[creator,1,1],[mint,1,1],[curvePda(mint),0,1],[vaultPda(mint),0,1],[authPda(mint)],[pk(TOKEN)],[pk(SYS)]],
  Wr().u8(0).u64(a.supply).u8(a.decimals).str(a.rune).key(worker).u64(BigInt(Math.round(GRAD_SOL*1e9))).str(a.name).str(a.ticker).done());
const ixBuy=(buyer,mint,lam,min)=>ix([[buyer,1,1],[curvePda(mint),0,1],[vaultPda(mint),0,1],[ataOf(buyer,mint),0,1],[pk(TOKEN)],[pk(SYS)]],Wr().u8(1).u64(lam).u64(min).done());
const ixSell=(seller,mint,tok,min)=>ix([[seller,1,1],[curvePda(mint),0,1],[vaultPda(mint),0,1],[ataOf(seller,mint),0,1],[pk(TOKEN)]],Wr().u8(2).u64(tok).u64(min).done());
const nonceLe=n=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,n,true);return b;};
const orderPda=(mint,user,nonce)=>pda([enc('order'),mint.toBytes(),user.toBytes(),nonceLe(nonce)]);
const ixRedeem=(user,mint,amount,addr,nonce)=>ix([[user,1,1],[curvePda(mint)],[mint,0,1],[ataOf(user,mint),0,1],[orderPda(mint,user,nonce),0,1],[pk(TOKEN)],[pk(SYS)]],
  Wr().u8(4).u64(amount).str(addr).u64(nonce).done());

/* transactions: the wallet signs, we send through our own RPC connection so the cluster is always the configured one */
const send=async(ixs,extra=[],onStage)=>{if(!provider||!W.addr)throw new Error('Connect a wallet first');
  const payer=pk(W.addr);const {blockhash,lastValidBlockHeight}=await conn.getLatestBlockhash('confirmed');
  const tx=new w3.Transaction({feePayer:payer,blockhash,lastValidBlockHeight}).add(...ixs);
  onStage&&onStage('Approve in your wallet…');
  const signed=await provider.signTransaction(tx);if(extra.length)signed.partialSign(...extra);
  onStage&&onStage('Confirming on Solana…');
  const sig=await conn.sendRawTransaction(signed.serialize(),{preflightCommitment:'confirmed'});
  const r=await conn.confirmTransaction({signature:sig,blockhash,lastValidBlockHeight},'confirmed');
  if(r.value.err)throw new Error('Transaction failed: '+JSON.stringify(r.value.err));return sig;};

/* coins */
const toCoin=(curve,cv,old)=>{if(old&&((old.graduated&&!cv.graduated)||(old.etched&&!cv.etched)))return old;/* stale read: graduation and etching only move forward */
  const id=cv.mint.toBase58(),u=10**cv.decimals,sup=Number(cv.supply)/u;
  const p={vSol0:Number(cv.virtual_sol)/1e9,vTok0:sup*1.08,supply:sup,grad:Number(cv.grad_sol)/1e9};p.K=p.vSol0*p.vTok0;
  const c=old||{trades:[],hist:[],vols:[],vol:0,redeemed:0,holders:null,sym:'¤',vel:0};
  Object.assign(c,{id,p,curve,mintPk:cv.mint,mint:id,creator:cv.creator.toBase58(),name:cv.name,ticker:cv.ticker,rune:c.etchedRune||cv.rune,
    graduated:cv.graduated,etched:cv.etched,real:Number(cv.real_sol)/1e9,cv,u,div:cv.decimals,
    age:Math.max(0,Math.floor((Date.now()/1000-Number(cv.created_at))/60)),hue:A.HUES[A.strSeed(id)%A.HUES.length],glyph:A.strSeed(id+cv.ticker),
    desc:`Launched on Solana ${CLUSTER}. ${cv.graduated?'Graduated':'At '+fmt(Number(cv.grad_sol)/1e9,Number(cv.grad_sol)%1e9?1:0)+' SOL raised it graduates'} and etches as ${cv.rune} on Bitcoin ${btcNet}.`,
    etchTx:cv.etched?hex(cv.etch_txid):null});
  if(!c.hist.length||!c.tradesLoaded){c.hist=[A.st(0,p).price,A.st(c.real,p).price];c.vols=[0,0];}
  if(c.graduated&&!c.tradesLoaded)c.gradIdx=1;
  if(!c.graduated)c.wasOpen=true;
  return c;};
/* celebrate once, when a coin this page saw on the curve is now graduated */
const maybeCelebrate=c=>{if(!c.graduated||!c.wasOpen||c.celebrated)return false;if(A.view!=='coin'||A.cur!==c)return false;A.renderCoin(c.id);c.celebrated=true;A.celebrate(c);return true;};
const rerender=()=>{const v=A.view;if(v==='board')A.renderBoard();else if(v==='home')A.renderHome();else if(v==='coin'&&!A.cur)A.renderRoute(true);};
const loadCurves=async()=>{const accs=await conn.getProgramAccounts(PID,{commitment:'confirmed',filters:[{dataSize:512}]});
  for(const {pubkey,account} of accs){let cv;try{cv=decodeCurve(account.data);}catch(_){continue;}
    const old=A.byId(cv.mint.toBase58()),wasGrad=old&&old.graduated,wasReal=old&&old.real,wasEtched=old&&old.etched;
    const c=toCoin(pubkey,cv,old);if(!old){A.coins.push(c);continue;}
    if(c.real!==wasReal||c.etched!==wasEtched||c.graduated!==wasGrad)onChanged(c);}
  A.coins.sort((a,b)=>a.age-b.age);live.loaded=true;};
const onChanged=async c=>{if(A.view==='coin'&&A.cur===c){await loadTrades(c).catch(()=>{});
    if(!maybeCelebrate(c)){A.refresh(c);A.renderCurvePanel();if(c.graduated)A.renderAct();}}
  else A.refresh(c);};
const loadTrades=async c=>{const sigs=(await conn.getSignaturesForAddress(c.curve,{limit:25},'confirmed')).filter(s=>!s.err);
  if(sigs.length&&c.lastSig===sigs[0].signature)return;
  const txs=sigs.length?await conn.getTransactions(sigs.map(s=>s.signature),{maxSupportedTransactionVersion:0,commitment:'confirmed'}):[];
  const trades=[];txs.forEach((tx,i)=>{if(!tx||!tx.meta)return;const ts=tx.blockTime||sigs[i].blockTime;
    for(const l of tx.meta.logMessages||[]){let m=l.match(/BUY buyer=(\w+) lamports=(\d+) tokens=(\d+) real_sol=(\d+)/);
      if(m)trades.push({buy:true,acct:m[1],sol:+m[2]/1e9,tok:+m[3]/c.u,real:+m[4]/1e9,sig:sigs[i].signature,ts});
      m=l.match(/SELL seller=(\w+) tokens=(\d+) lamports=(\d+) real_sol=(\d+)/);
      if(m)trades.push({buy:false,acct:m[1],tok:+m[2]/c.u,sol:+m[3]/1e9,real:+m[4]/1e9,sig:sigs[i].signature,ts});}});
  c.trades=trades;c.lastSig=sigs[0]&&sigs[0].signature;c.tradesLoaded=true;
  const chron=[...trades].reverse(),mx=Math.max(1e-9,...chron.map(t=>t.sol));
  c.hist=[A.st(0,c.p).price,...chron.map(t=>A.st(t.real,c.p).price)];c.vols=[0,...chron.map(t=>t.sol/mx)];
  if(c.hist.length<2){c.hist.push(A.st(c.real,c.p).price);c.vols.push(0);}
  c.gradIdx=c.graduated?c.hist.length-1:null;
  const day=Date.now()/1000-86400;c.vol=trades.filter(t=>t.ts>day).reduce((a,t)=>a+t.sol,0);
  const hr=Date.now()/1000-3600,net=trades.filter(t=>t.ts>hr).reduce((a,t)=>a+(t.buy?t.sol*.99:-t.sol),0);c.vel=net>0?net/60:0;};
const pollCoin=async()=>{const c=A.cur;if(A.view!=='coin'||!c||!c.curve)return;
  const ai=await conn.getAccountInfo(c.curve,'confirmed');if(!ai)return;const cv=decodeCurve(ai.data);
  const wasGrad=c.graduated,wasReal=c.real,wasEtched=c.etched,first=!c.tradesLoaded;toCoin(c.curve,cv,c);
  if(first||c.real!==wasReal||c.etched!==wasEtched||c.graduated!==wasGrad){await loadTrades(c);if(maybeCelebrate(c)){}
    else if(first){A.renderQuick();A.renderTrades();A.renderCurvePanel();const ch=A.chart;if(ch)ch.draw();}else{A.refresh(c);if(c.etched!==wasEtched||c.graduated!==wasGrad)A.renderAct();}}};

/* worker status and proof of reserve */
const loadStatus=async()=>{status=await api('/api/status');const n=(status.network&&status.network.bitcoin)||'signet';btcNet=live.btcNet=n;
  hrp=n==='bitcoin'||n==='mainnet'?'bc1p':n==='regtest'?'bcrt1p':'tb1p';live.taproot={re:new RegExp('^'+hrp+'[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$'),hrp};
  if(status.bitcoin_height)A.setHeight(status.bitcoin_height);
  if(status.reserve_funding_address)A.setReserve(status.reserve_funding_address);
  if(status.reserve_cardinal_sats!=null)G.float=fmt(status.reserve_cardinal_sats/1e8,4)+' BTC';
  const hp=$('.height');if(hp)hp.title=`Bitcoin ${n} block height${status.synced?'':' (indexer catching up)'}`;
  netPill();liveText();};
const loadReserve=async()=>{const r=await api('/api/reserve');for(const row of r.coins||[]){const c=A.byId(row.mint);if(!c)continue;const u=10**(row.decimals||c.div);
  c.reserveHeld=Number(BigInt(row.reserve_base_units||'0'))/u;if(row.spl_supply_base_units!=null){c.splSupply=Number(BigInt(row.spl_supply_base_units))/u;c.redeemed=Math.max(0,c.p.supply-c.splSupply);}
  c.matches=!!row.matches;c.reserveStatus=row.status;if(row.rune&&row.rune!==c.rune){c.etchedRune=row.rune;c.rune=row.rune;}
  if(row.reveal_txid&&!c.etchTx)c.etchTx=row.reveal_txid;}
  if(A.view==='home'){A.renderDial();A.fillDial();}};

/* wallet */
const PROVIDERS=[['Phantom','linear-gradient(135deg,#ab9ff2,#6c5ce7)',()=>(window.phantom&&window.phantom.solana)||(window.solana&&window.solana.isPhantom&&window.solana),'https://phantom.com/download'],
  ['Solflare','linear-gradient(135deg,#ffd36b,#fc7227)',()=>window.solflare&&window.solflare.isSolflare&&window.solflare,'https://solflare.com/download'],
  ['Backpack','linear-gradient(135deg,#ff8a7a,#e33e3f)',()=>window.backpack,'https://backpack.app/download']];
const renderWallets=()=>{$('#wlist').innerHTML=PROVIDERS.map(([n,c,get])=>`<button data-w="${esc(n)}"><span class="wi" style="background:${c}" aria-hidden="true"></span><span>${esc(n)}<small>${get()?'Detected':'Not installed'}</small></span></button>`).join('');};
live.connect=async name=>{const P=PROVIDERS.find(x=>x[0]===name);const pr=P&&P[2]();const st=$('#wStatus');
  if(!pr){st.innerHTML=`${esc(name)} is not installed in this browser. ${link(P[3],'Get '+name)}, then reload this page.`;return;}
  st.textContent='Connecting to '+name+'…';$$('#wlist button').forEach(x=>x.disabled=true);
  try{const r=await pr.connect();const key=(r&&r.publicKey)||pr.publicKey;if(!key)throw new Error('The wallet did not share an address');
    provider=pr;W.addr=key.toString();$('#walletDlg').close();st.textContent='';
    if(pr.on)pr.on('accountChanged',k=>{if(k){W.addr=k.toString();refreshWallet().then(()=>A.renderRoute(true));}else{live.disconnect();W.addr=null;A.updWallet();A.renderRoute(true);}});
    await refreshWallet();toast('Connected '+short(W.addr,4,4)+' on Solana '+CLUSTER);A.renderRoute(true);}
  catch(e){st.textContent=errMsg(e);}finally{$$('#wlist button').forEach(x=>x.disabled=false);}};
live.disconnect=()=>{try{provider&&provider.disconnect&&provider.disconnect();}catch(_){}provider=null;W.bal={};W.raw={};};
const refreshWallet=async()=>{if(!W.addr)return;const owner=pk(W.addr);
  const [lam,toks]=await Promise.all([conn.getBalance(owner,'confirmed'),conn.getParsedTokenAccountsByOwner(owner,{programId:pk(TOKEN)},'confirmed')]);
  W.sol=lam/1e9;W.bal={};W.raw={};for(const t of toks.value){const i=t.account.data.parsed.info;const amt=BigInt(i.tokenAmount.amount);
    W.raw[i.mint]=(W.raw[i.mint]||0n)+amt;W.bal[i.mint]=(W.bal[i.mint]||0)+Number(i.tokenAmount.uiAmount||0);}
  A.updWallet();$('#acctBal').textContent=fmt(W.sol,3)+' SOL';};
live.refreshWallet=refreshWallet;
const airdropBtn=()=>{if(CLUSTER==='mainnet-beta'||$('#airdrop'))return;const b=document.createElement('button');b.className='btn sm';b.id='airdrop';b.type='button';b.textContent='Get 1 test SOL';
  $('#disconnect').before(b);b.onclick=async()=>{b.disabled=true;b.textContent='Requesting…';
    try{const sig=await conn.requestAirdrop(pk(W.addr),1e9);await conn.confirmTransaction(sig,'confirmed');await refreshWallet();toast('Received 1 test SOL');}
    catch(e){toast('The public faucet refused (it is rate limited). Use faucet.solana.com instead.');}finally{b.disabled=false;b.textContent='Get 1 test SOL';}};};

/* actions */
const busy=(btn,txt)=>{if(!btn)return;if(!btn.dataset.label)btn.dataset.label=btn.textContent;btn.disabled=!!txt;btn.textContent=txt||btn.dataset.label;};
live.trade=async(c,buy,v,tp)=>{const btn=$('button[type=submit]',tp),er=$('#terr',tp);er.textContent='';
  let expect;
  try{const ai=await conn.getAccountInfo(c.curve,'confirmed');const cv=decodeCurve(ai.data);if(cv.graduated)throw new Error('This curve has already graduated');
    const owner=pk(W.addr);let ixs;
    if(buy){const lam=BigInt(Math.round(v*1e9));expect=quoteBuy(cv,lam);if(expect<=0n)throw new Error('Amount too small');
      ixs=[createAta(owner,owner,cv.mint),ixBuy(owner,cv.mint,lam,expect*98n/100n)];}
    else{const have=(W.raw&&W.raw[c.id])||0n;let tok=BigInt(Math.round(v*c.u));if(tok>have||Math.abs(v-(W.bal[c.id]||0))<1/c.u)tok=have;if(tok<=0n)throw new Error('Nothing to sell');
      expect=quoteSell(cv,tok);ixs=[ixSell(owner,cv.mint,tok,expect*98n/100n)];}
    var sig=await send(ixs,[],s=>busy(btn,s));}
  catch(e){er.textContent=errMsg(e);busy(btn,null);return;}
  /* the trade landed; page refresh problems are reported as page errors, never as a failed trade */
  toast(buy?`Bought ${big(Number(expect)/c.u)} ${c.ticker}`:`Sold for ${fmt(Number(expect)/1e9,4)} SOL`);
  await refreshWallet().catch(e=>console.error(e));
  try{await pollCoin();}catch(e){setTimeout(()=>{throw e;});}
  if(A.cur===c&&!c.graduated)A.renderAct();
  const n=$('#tp .note');if(n)n.insertAdjacentHTML('beforeend',` · last tx ${link(live.solTx(sig),short(sig,6,6))}`);};

const trackHTML=steps=>steps.map(([a,b])=>`<li><span>${esc(a)}<span class="tx">${b||''}</span></span></li>`).join('');
const setTrack=(ol,i,notes)=>{$$('li',ol).forEach((l,j)=>{l.className=j<i?'done':j===i?'act':'';if(notes&&notes[j]!=null)$('.tx',l).innerHTML=notes[j];});};
live.redeem=async(c,v,addr,tp)=>{const btn=$('button[type=submit]',tp),e1=$('#rerr1',tp);
  const owner=pk(W.addr),amount=BigInt(Math.round(v*c.u)),nonce=BigInt(Date.now()),order=orderPda(c.mintPk,owner,nonce).toBase58();
  try{const sig=await send([ixRedeem(owner,c.mintPk,amount,addr,nonce)],[],s=>busy(btn,s));busy(btn,'Order open');
    const ol=$('#rtrack',tp);ol.hidden=false;ol.setAttribute('aria-live','polite');
    ol.innerHTML=trackHTML([['Burned on Solana · open_redeem',link(live.solTx(sig),'sig '+short(sig,8,8))],['Worker picks up the order','order '+short(order,4,4)],['Reserve sends the Rune on Bitcoin',''],['Settled on Solana','']]);
    setTrack(ol,1);toast(`Burned ${big(v)} ${c.ticker}. The worker now pays ${addr.slice(0,10)}…`);refreshWallet();
    const poll=async()=>{if(!ol.isConnected)return;try{const a=await api('/api/activity?wallet='+encodeURIComponent(W.addr));const p=(a.redeems||[]).find(x=>x.order_key===order);
      if(p){const btc=p.txid?link(live.btcTx(p.txid),'txid '+short(p.txid,10,8)):'';
        if(p.status==='settled'){setTrack(ol,4,[null,'claimed',btc,p.settle_sig?link(live.solTx(p.settle_sig),'sig '+short(p.settle_sig,8,8)):'']);toast('Redeem settled');loadReserve().catch(()=>{});return;}
        if(p.status==='needs_review'||p.status==='invalid_address'){setTrack(ol,1,[null,esc('Stopped: '+(p.error||p.status)+'. You can refund after 72 h.')]);return;}
        setTrack(ol,p.txid?3:2,[null,'claimed · '+esc(p.status),btc]);}}catch(_){}
      setTimeout(poll,5000);};setTimeout(poll,3000);}
  catch(e){e1.textContent=errMsg(e);busy(btn,null);}};

live.lockUI=async(tp,c)=>{if(!W.addr){tp.innerHTML=`<p style="color:var(--mute);font-size:15px;margin-bottom:14px">Send <span class="rune">${A.runeHTML(c.rune)}</span> on Bitcoin ${esc(btcNet)} and receive the same amount of SPL on Solana.</p>${A.needWallet()}`;return;}
  if(!c.etched){tp.innerHTML=`<p style="color:var(--mute);font-size:15px">Lock opens once the Rune is etched and recorded on Solana.</p>`;return;}
  tp.innerHTML=`<p style="color:var(--mute);font-size:15px;margin-bottom:14px">Send <span class="rune">${A.runeHTML(c.rune)}</span> to your deposit address from a Runes wallet on Bitcoin ${esc(btcNet)}. After ${status?status.deposit_confirmations:3} confirmations the worker mints the same amount of SPL to <span class="tx">${short(W.addr,4,4)}</span>.</p>
   <span class="lab">Your deposit address</span><div class="addr" style="margin:6px 0 14px" id="depBox"><code>Requesting from the worker…</code></div>
   <p class="note">Only send ${esc(c.rune)}. Other assets sent here are not credited. The address is yours: reuse it for later locks.</p>
   <h3 style="font-size:15px;margin:18px 0 8px">Your deposits</h3><div class="scroll"><table class="trades"><thead><tr><th scope="col">Bitcoin tx</th><th scope="col">${esc(c.ticker)}</th><th scope="col">Confs</th><th scope="col">Status</th></tr></thead><tbody id="depRows"><tr><td colspan="4" style="color:var(--mute)">None yet</td></tr></tbody></table></div>`;
  try{const r=await api('/api/deposit-address',{wallet:W.addr});const box=$('#depBox',tp);if(box)box.innerHTML=`<code>${esc(r.address)}</code><button type="button" class="btn sm" data-copy="${esc(r.address)}">Copy</button>`;}
  catch(e){const box=$('#depBox',tp);if(box)box.innerHTML=`<code class="err">${esc(errMsg(e))}</code>`;return;}
  const rows=$('#depRows',tp);let seen=null;/* deposit txid -> status at the previous poll; the first poll is the baseline */
  const poll=async()=>{if(!rows.isConnected)return;try{const a=await api('/api/activity?wallet='+encodeURIComponent(W.addr));const ds=(a.deposits||[]).filter(d=>d.mint===c.id);
    if(ds.length)rows.innerHTML=ds.map(d=>`<tr><td>${link(live.btcTx(d.txid),short(d.txid,6,6))}</td><td>${big(d.amount/c.u)}</td><td>${d.confirmations}</td><td>${d.sig?link(live.solTx(d.sig),d.status):esc(d.status)}</td></tr>`).join('');
    const first=!seen;seen=seen||{};
    for(const d of ds){if(!first&&d.status==='minted'&&seen[d.txid]!=='minted'){toast(`Minted ${big(d.amount/c.u)} ${c.ticker} SPL`);refreshWallet().catch(()=>{});loadReserve().catch(()=>{});}seen[d.txid]=d.status;}}catch(_){}
    setTimeout(poll,8000);};poll();};

live.launchPanel=(out,dl,a)=>{const h=$('h2',out);if(h)h.textContent='Ready to launch on Solana '+CLUSTER;
  const ol=$('.tracker',out);if(ol)ol.innerHTML=`<li class="done"><span>Create the SPL mint · ${a.decimals} decimals<span class="tx">new keypair, made in this browser</span></span></li><li class="done"><span>Initialise the curve · ${fmt(a.supply*.8,0)} sellable<span class="tx">program ${short(PID.toBase58(),6,6)}</span></span></li><li class="done"><span>Record ${esc(a.rune)} and ${esc(a.ticker)} on-chain<span class="tx">the worker etches it on Bitcoin ${esc(btcNet)} at graduation</span></span></li>`;
  const q=$('.quote',out);if(q)q.innerHTML=`<div class="kv"><span>Graduates at</span><b>${fmt(GRAD_SOL,GRAD_SOL%1?1:0)} SOL raised</b></div><div class="kv"><span>Rent and fees</span><b>about 0.01 SOL</b></div><div class="kv"><span>Fallback if the name is taken first</span><b class="rune" style="font-size:13px">${A.runeHTML(a.rune+'•G')}</b></div>`;
  dl.onclick=async()=>{let note=$('#launchErr',out);if(!note){note=document.createElement('p');note.id='launchErr';note.className='err';note.setAttribute('aria-live','polite');dl.after(note);}note.textContent='';
    try{if(!status)await loadStatus();if(!status||!status.worker)throw new Error('The worker API is not reachable, so the launch cannot name its worker');
      const mint=w3.Keypair.generate();
      const sig=await send([ixLaunch(pk(W.addr),mint.publicKey,a,pk(status.worker))],[mint],s=>busy(dl,s));
      busy(dl,'Launched');toast(a.name+' is live on the curve');await loadCurves();await refreshWallet();location.hash='#coin-'+mint.publicKey.toBase58();
      void sig;}
    catch(e){note.textContent=errMsg(e);busy(dl,null);}};};

/* chrome */
const liveText=()=>{$$('[data-live]').forEach(el=>{el.innerHTML=el.dataset.live.replace(/\{sol\}/g,esc(CLUSTER)).replace(/\{btc\}/g,esc(btcNet));});
  const bl=$('#blocks');if(bl)bl.setAttribute('aria-label','Recent Bitcoin '+btcNet+' block heights');};
const netPill=()=>{let p=$('#netPill');if(!p){p=document.createElement('span');p.id='netPill';p.className='height';p.style.gap='6px';const h=$('.height');if(h)h.before(p);}
  p.textContent=`Solana ${CLUSTER} · Bitcoin ${btcNet}`;};

live.start=async()=>{renderWallets();$('#wIntro').textContent=`Connects to your browser wallet on Solana ${CLUSTER}. Switch the wallet to ${CLUSTER} first (in Phantom: Settings, Developer settings, Testnet mode).`;
  $('#acctNet').textContent='Solana '+CLUSTER;$$('.hgt').forEach(x=>x.textContent='…');netPill();liveText();
  $('#walletBtn').addEventListener('click',()=>{if(W.addr){airdropBtn();refreshWallet().catch(()=>{});}});
  try{w3=await loadW3();conn=new w3.Connection(CFG.rpc||w3.clusterApiUrl(CLUSTER),'confirmed');PID=pk(CFG.programId);}
  catch(e){toast(errMsg(e));return;}
  const safe=(f,msg)=>()=>f().catch(e=>{if(msg)toast(msg+': '+errMsg(e));});
  await Promise.all([safe(loadCurves,'Could not read launches from Solana')(),API?safe(loadStatus,'Worker API unreachable')():Promise.resolve()]);
  if(API)await safe(loadReserve)();
  rerender();if(A.view==='coin')safe(pollCoin)();
  setInterval(safe(pollCoin),5000);
  setInterval(()=>{if(document.hidden)return;safe(async()=>{await loadCurves();rerender();})();},20000);
  if(API){setInterval(()=>{if(!document.hidden)safe(loadStatus)();},30000);setInterval(()=>{if(!document.hidden)safe(loadReserve)();},45000);}
  setInterval(()=>{if(A.view==='home'&&!document.hidden)conn.getSlot().then(A.setSlot).catch(()=>{});},2000);
  addEventListener('hashchange',()=>{if(location.hash.startsWith('#coin-'))setTimeout(safe(pollCoin),50);});};
}
}
</script>
