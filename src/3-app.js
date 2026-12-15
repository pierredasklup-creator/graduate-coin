<script>
{
document.documentElement.classList.add('js');
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const HOVER = matchMedia('(hover: hover) and (pointer: fine)');
const $ = (s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let seed = 20240420;
const rnd = () => (seed = seed*16807 % 2147483647) / 2147483647;
const B32='qpzry9x8gf2tvdw0s3jn54khce6mua7l', B58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', HEX='0123456789abcdef';
const rstr=(set,n)=>Array.from({length:n},()=>set[Math.floor(rnd()*set.length)]).join('');
const hex=n=>rstr(HEX,n), short=(s,a=6,b=6)=>s?s.slice(0,a)+'…'+s.slice(-b):'–';
const fmt=(n,d=2)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const big=n=>n==null?'–':n>=1e9?fmt(n/1e9,2)+'B':n>=1e6?fmt(n/1e6,1)+'M':n>=1e3?fmt(n/1e3,1)+'K':fmt(n,0);
const HEIGHT0=979412;
let height=HEIGHT0;
const CFG=window.GRADUATE_CONFIG||{}, LIVE=!!CFG.programId;
let RESERVE=LIVE?'':'bc1p'+rstr(B32,58);
const PROGRAM=LIVE?CFG.programId:rstr(B58,44);
const minRuneLen = h => Math.max(1, Math.min(13, 13 - Math.floor((h-840000)/17500)));
window.GRAD={RM,$,$$,clamp,fmt,esc};

/* curve */
const C={vSol0:28,vTok0:1.08e9,supply:1e9,grad:80,fee:.01};C.K=C.vSol0*C.vTok0;
/* p = per-coin curve parameters {vSol0,vTok0,supply,grad,K}; demo coins use C */
const st = (real,p=C) => {const vSol=p.vSol0+real, vTok=p.K/vSol, price=vSol/vTok; return {vSol,vTok,price,mcap:price*p.supply,sold:p.vTok0-vTok};};
GRAD.st=st;
const buyQuote=(real,sol,p=C)=>{let net=sol*(1-C.fee); const room=p.grad-real; let clipped=false; if(net>room){net=room;clipped=true;} const s=st(real,p); const out=s.vTok-p.K/(s.vSol+net); return {out,net,clipped,refund:clipped?sol*(1-C.fee)-room:0,after:st(real+net,p)};};
const sellQuote=(real,tok,p=C)=>{const s=st(real,p); const gross=s.vSol-p.K/(s.vTok+tok); const g=Math.min(gross,real); return {out:g*(1-C.fee),gross:g,after:st(real-g,p)};};
const gradTxt=c=>fmt(c.p.grad,c.p.grad%1?1:0)+' SOL';
const blkTxt=c=>c.etchBlock?'blk '+fmt(c.etchBlock,0):c.etchTx?'on Bitcoin':'etching…';
const pfmt=p=>(p*1e9).toFixed(2)+' nSOL';

/* data */
const NAMES=[['Mempool Moth','MOTH','MEMPOOL•MOTH•COIN'],['Sat Snail','SNAIL','SAT•SNAIL•RUNES'],['Halving Hound','HOUND','HALVING•HOUND'],['Taproot Toad','TOAD','TAPROOT•TOAD•COIN'],['Witness Wren','WREN','WITNESS•WREN•COIN'],['Nonce Newt','NEWT','NONCE•NEWT•RUNES'],['Hashrate Heron','HERON','HASHRATE•HERON'],['Coinbase Crab','CRAB','COINBASE•CRAB•COIN'],['UTXO Urchin','URCH','UTXO•URCHIN•COIN'],['Genesis Gecko','GECKO','GENESIS•GECKO•COIN'],['Block Badger','BADGR','BLOCK•BADGER•COIN'],['Fee Market Fox','FOX','FEE•MARKET•FOX•COIN'],['Sigop Seal','SEAL','SIGOP•SEAL•RUNES'],['Script Squid','SQUID','SCRIPT•SQUID•COIN'],['Difficulty Dingo','DINGO','DIFFICULTY•DINGO'],['Lantern Loon','LOON','LANTERN•LOON•COIN'],['Pizza Day Pug','PUG','PIZZA•DAY•PUG•COIN'],['Orphan Otter','OTTER','ORPHAN•OTTER•COIN']];
const GRADUATED=new Set(['MOTH','SNAIL','HOUND','CRAB','GECKO']);
const HUES=[18,32,46,350,275,205,165,95,325,8];
const DESCS=['It flies toward the lowest fee.','Slow and steady, one sat at a time.','Barks every 210,000 blocks.','Key path spend only.','Saw everything, signed nothing.','Rolls until it wins.'];
const coins=LIVE?[]:NAMES.map(([name,tk,rune],i)=>{
  const g=GRADUATED.has(tk);
  const real=g?80:Math.min(78.5,Math.pow(rnd(),.8)*79);
  const c={id:tk.toLowerCase(),p:C,name,ticker:tk,rune,graduated:g,real,age:Math.floor(4+rnd()*(g?4000:900)),holders:Math.floor(80+rnd()*(g?3200:900)+real*12),
    mint:rstr(B58,44),creator:rstr(B58,44),hue:HUES[i%HUES.length],glyph:Math.floor(rnd()*2e9)+1,vel:.6+rnd()*2.4,desc:DESCS[i%DESCS.length],trades:[],hist:[],vol:0,div:6,sym:'¤',
    redeemed:g?Math.floor(rnd()*9e7):0};
  if(g){c.etchTx=hex(64);c.commitTx=hex(64);c.etchBlock=HEIGHT0-Math.floor(20+rnd()*3000);c.gradPrice=st(80).price;}
  const N=120; let r=0; const gi=g?78:N;
  for(let j=0;j<N;j++){
    if(j<gi){const target=(g?80:real)*Math.pow((j+1)/gi,1.35); r=Math.max(0,Math.min(g?80:79.5,target+(rnd()-.5)*Math.min(6,target*.25))); if(j===gi-1)r=g?80:real; c.hist.push(st(r).price);}
    else {const last=c.hist[c.hist.length-1]; c.hist.push(Math.max(c.gradPrice*.4,last*(1+(rnd()-.47)*.06)));}
  }
  c.vols=c.hist.map(()=>rnd());
  c.vol=40+rnd()*400;
  for(let k=0;k<12;k++){const buy=rnd()>.35; c.trades.push({buy,sol:+(rnd()*3+.05).toFixed(3),acct:rstr(B58,44),ago:k*37+Math.floor(rnd()*30)});}
  return c;
});
const byId=id=>coins.find(c=>c.id===id);
const curPrice=c=>c.hist[c.hist.length-1];

/* art: generative rune sigils */
let sigN=0;
const sigil=(sv,hue,o={})=>{let s=(sv%2147483646)+1;const r=()=>(s=s*16807%2147483647)/2147483647;
  const id='sg'+(sigN++), n=3+Math.floor(r()*5), rot=r()*Math.PI, ink=o.grad?'#ffd28a':'#efe3cc', c1=`hsl(${hue} 85% 62%)`;
  const P=(rad,i,N)=>{const a=rot-Math.PI/2+i*2*Math.PI/N;return [50+rad*Math.cos(a),50+rad*Math.sin(a)];};
  const poly=Array.from({length:n},(_,i)=>P(30,i,n)), inner=Array.from({length:n},(_,i)=>P(15,i+.5,n));
  const k=2+Math.floor(r()*3);let strokes='';
  for(let j=0;j<k;j++){const a=poly[Math.floor(r()*n)],b=r()<.5?inner[Math.floor(r()*n)]:poly[Math.floor(r()*n)];strokes+=`M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;}
  const tn=[36,48,60,72][Math.floor(r()*4)];let ticks='';
  for(let j=0;j<tn;j++){const a=j/tn*Math.PI*2,l=j%6===0?5:2.2;ticks+=`M${(50+44*Math.cos(a)).toFixed(1)} ${(50+44*Math.sin(a)).toFixed(1)}L${(50+(44+l)*Math.cos(a)).toFixed(1)} ${(50+(44+l)*Math.sin(a)).toFixed(1)}`;}
  const pts=a=>a.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ');
  return `<svg class="sig" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs><radialGradient id="${id}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="hsl(${hue} 70% 40%)" stop-opacity=".9"/><stop offset=".7" stop-color="hsl(${hue} 60% 16%)" stop-opacity=".5"/><stop offset="1" stop-color="hsl(${hue} 60% 10%)" stop-opacity="0"/></radialGradient></defs>
  <circle cx="50" cy="50" r="50" fill="url(#${id})"/><circle cx="50" cy="50" r="40" fill="none" stroke="${c1}" stroke-opacity=".45" stroke-width=".6"/><circle cx="50" cy="50" r="36" fill="none" stroke="${ink}" stroke-opacity=".18" stroke-width=".4" stroke-dasharray="1 2"/>
  <path d="${ticks}" stroke="${ink}" stroke-opacity=".55" stroke-width=".5"/>
  <polygon points="${pts(poly)}" fill="hsl(${hue} 80% 55% / .14)" stroke="${c1}" stroke-width="1.1"/><polygon points="${pts(inner)}" fill="none" stroke="${ink}" stroke-opacity=".35" stroke-width=".6"/>
  <path d="${strokes}" stroke="${ink}" stroke-width="2.6" stroke-linecap="round" fill="none"/>
  ${poly.map(p=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="1.6" fill="${ink}"/>`).join('')}<rect x="47" y="47" width="6" height="6" rx="1" fill="#f7931a" transform="rotate(45 50 50)"/></svg>`;};
GRAD.sigil=sigil;
const MARKP=(fill,fill2)=>`<path d="M17 4 L32 11.5 L17 19 L2 11.5 Z" fill="${fill}"/><path d="M8 15.6 V22 C8 26 26 26 26 22 V15.6 L17 20.2 Z" fill="${fill2}"/><path d="M17 11.5 L29 13.6 V22" stroke="${fill2}" stroke-width="1.6" fill="none" stroke-linecap="round"/><rect x="27" y="22" width="4.2" height="4.2" rx=".8" fill="${fill2}"/>`;
const coinFace=(inner,label)=>{const id='cf'+(sigN++);let t='';for(let j=0;j<72;j++){const a=j/72*Math.PI*2;t+=`M${(50+45*Math.cos(a)).toFixed(1)} ${(50+45*Math.sin(a)).toFixed(1)}L${(50+48*Math.cos(a)).toFixed(1)} ${(50+48*Math.sin(a)).toFixed(1)}`;}
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="${id}" cx=".32" cy=".28" r=".9"><stop offset="0" stop-color="#ffe7b5"/><stop offset=".42" stop-color="#f7931a"/><stop offset="1" stop-color="#8a3f04"/></radialGradient><path id="${id}p" d="M50 50 m-35 0 a35 35 0 1 1 70 0 a35 35 0 1 1 -70 0"/></defs><circle cx="50" cy="50" r="50" fill="url(#${id})"/><path d="${t}" stroke="#6a2e00" stroke-opacity=".55" stroke-width=".8"/><circle cx="50" cy="50" r="43" fill="none" stroke="#6a2e00" stroke-opacity=".5" stroke-width="1.2"/><circle cx="50" cy="50" r="41.5" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".5"/>${inner}${label?`<text font-family="JetBrains Mono, monospace" font-size="6.2" font-weight="700" fill="#5a2600" fill-opacity=".75" letter-spacing="1.2"><textPath href="#${id}p" startOffset="50%" text-anchor="middle">${esc(label)}</textPath></text>`:''}<ellipse cx="36" cy="28" rx="22" ry="10" fill="#fff" opacity=".18" transform="rotate(-30 36 28)"/></svg>`;};
const coin3d=(front,back)=>{let e='';for(let z=-5;z<=5;z++)e+=`<div class="e" style="transform:translateZ(${z}px)"></div>`;return `<div class="coin3d" aria-hidden="true">${e}<div class="c" style="transform:translateZ(6px)">${front}</div><div class="c back" style="transform:rotateY(180deg) translateZ(6px)">${back}</div></div>`;};
const markFace=()=>coinFace(`<g transform="translate(22 20) scale(1.65)">${MARKP('#6a2e00','#5a2600')}</g>`,'GRAD • UATE • FROM CURVE TO CHAIN •');

/* toast */
const toast=msg=>{const t=document.createElement('div');t.className='toast';t.textContent=msg;$('#toasts').append(t);setTimeout(()=>t.remove(),4600);};

/* wallet */
const W={addr:null,sol:0,bal:{}};
const WALLETS=[['Phantom','linear-gradient(135deg,#ab9ff2,#6c5ce7)'],['Solflare','linear-gradient(135deg,#ffd36b,#fc7227)'],['Backpack','linear-gradient(135deg,#ff8a7a,#e33e3f)'],['Other wallet (Wallet Standard)','linear-gradient(135deg,#555,#222)']];
$('#wlist').innerHTML=WALLETS.map(([n,c])=>`<button data-w="${esc(n)}"><span class="wi" style="background:${c}" aria-hidden="true"></span><span>${esc(n)}<small>${LIVE?'':'Simulated'}</small></span></button>`).join('');
const wd=$('#walletDlg'), ad=$('#acctDlg');
const openWallet=()=>{$('#wStatus').textContent='';wd.showModal();};
$('#walletBtn').onclick=()=>{if(W.addr){$('#acctAddr').textContent=W.addr;$('#acctBal').textContent=fmt(W.sol,3)+' SOL';ad.showModal();}else openWallet();};
$('#wClose').onclick=()=>wd.close();
$('#acctClose').onclick=()=>ad.close();
$('#disconnect').onclick=()=>{if(LIVE&&GRAD.live)GRAD.live.disconnect();W.addr=null;ad.close();updWallet();toast('Wallet disconnected');renderRoute(true);};
$('#wlist').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(LIVE){GRAD.live.connect(b.dataset.w);return;}$('#wStatus').textContent='Connecting to '+b.dataset.w+'…';$$('#wlist button').forEach(x=>x.disabled=true);
  setTimeout(()=>{W.addr=rstr(B58,44);W.sol=42.318;W.bal={moth:12500000,snail:3400000,hound:880000,newt:2100000};$$('#wlist button').forEach(x=>x.disabled=false);wd.close();updWallet();toast('Connected '+short(W.addr,4,4)+' (simulated)');renderRoute(true);},700);};
const updWallet=()=>{const b=$('#walletBtn'); if(W.addr){b.textContent=short(W.addr,4,4)+' · '+fmt(W.sol,2)+' SOL';b.classList.remove('pri');b.setAttribute('aria-label','Wallet '+short(W.addr,4,4)+', '+fmt(W.sol,2)+' SOL. Open wallet menu');}else{b.textContent='Connect wallet';b.classList.add('pri');b.removeAttribute('aria-label');}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-copy]'); if(!b)return; const v=b.dataset.copy==='reserve'?RESERVE:b.dataset.copy;if(!v)return; try{navigator.clipboard.writeText(v).then(()=>toast('Copied'),()=>toast('Copy is blocked here; select the text instead'));}catch(_){toast('Copy is blocked here; select the text instead');}});
document.addEventListener('click',e=>{if(e.target.closest('[data-connect]'))openWallet();});
$('#menuBtn').onclick=()=>{const n=$('#nav');const o=n.classList.toggle('open');$('#menuBtn').setAttribute('aria-expanded',o);};
$$('.resAddr').forEach(x=>x.textContent=RESERVE);

/* cards */
const ageStr=m=>m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':Math.floor(m/1440)+'d ago';
const runeHTML=r=>esc(r).replace(/•/g,'<span class="sp">•</span>');
const pct=c=>Math.min(100,c.real/c.p.grad*100);
const card=(c,tag='a')=>{const p=pct(c), s=st(c.real,c.p);
  return `<${tag} class="card${c.graduated?' grad':''}" ${tag==='a'?`href="#coin-${esc(c.id)}"`:''} data-id="${esc(c.id)}">
  <div class="art"><div class="tint" style="background:linear-gradient(135deg,hsl(${c.hue} 55% 20%),#0d0b10 75%)"></div><div class="sats"></div>${sigil(c.glyph,c.hue,{grad:c.graduated})}
   ${c.graduated?'<span class="badge">Graduated</span>':'<span class="badge live">On curve</span>'}<span class="tk">$${esc(c.ticker)}</span><span class="age">${ageStr(c.age)}</span></div>
  <div class="body"><div class="nm">${esc(c.name)}</div>
   ${c.graduated?`<div class="rune">${runeHTML(c.rune)}</div>`:''}
   <div class="meter${c.graduated?' done':''}" role="progressbar" aria-label="Curve progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.toFixed(0)}"><i style="width:${p}%;--bw:${(100/Math.max(p,1)*100).toFixed(0)}%"></i></div>
   <div class="kv"><span>Mcap <b>${fmt(c.graduated?curPrice(c)*c.p.supply:s.mcap,1)} SOL</b></span>${c.graduated&&c.holders!=null?`<span><b>${big(c.holders)}</b> holders</span>`:c.graduated?`<span><b>${fmt(c.real,1)}</b> SOL raised</span>`:`<span><b>${p.toFixed(1)}%</b> of curve</span>`}</div>
   ${c.graduated?`<div class="tx">etch ${c.etchTx?short(c.etchTx,8,6):'pending'} · ${blkTxt(c)}</div>`:`<div class="tx">${fmt(c.real,2)} / ${gradTxt(c)}${c.holders!=null?` · ${big(c.holders)} holders`:''}</div>`}
  </div></${tag}>`;};
/* tilt */
document.addEventListener('pointermove',e=>{if(RM.matches||!HOVER.matches)return;const c=e.target.closest&&e.target.closest('.card');if(!c)return;const r=c.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;c.style.setProperty('--ry',((x-.5)*10).toFixed(2)+'deg');c.style.setProperty('--rx',((.5-y)*8).toFixed(2)+'deg');c.style.setProperty('--mx',(x*100).toFixed(1)+'%');c.style.setProperty('--my',(y*100).toFixed(1)+'%');});
document.addEventListener('pointerout',e=>{const c=e.target.closest&&e.target.closest('.card');if(c&&!c.contains(e.relatedTarget)){c.style.setProperty('--rx','0deg');c.style.setProperty('--ry','0deg');}});

let filter='all';
const renderBoard=()=>{const q=$('#q').value.trim().toLowerCase(), so=$('#sort').value;
  let list=coins.filter(c=>filter==='all'||(filter==='grad'&&c.graduated)||(filter==='curve'&&!c.graduated)||(filter==='near'&&!c.graduated&&c.real>=56));
  if(q)list=list.filter(c=>(c.name+' '+c.ticker+' '+c.rune.replace(/•/g,'')+' '+c.rune).toLowerCase().includes(q));
  list.sort(so==='new'?(a,b)=>a.age-b.age:so==='mcap'?(a,b)=>curPrice(b)-curPrice(a):(a,b)=>(a.graduated-b.graduated)||(b.real-a.real));
  $('#boardGrid').innerHTML=list.length?list.map(c=>card(c)).join(''):(LIVE&&!coins.length?`<div class="empty" style="grid-column:1/-1">${GRAD.live&&GRAD.live.loaded?'No coins launched on this network yet. <a href="#launch">Launch the first one</a>':'Loading launches from Solana…'}</div>`:`<div class="empty" style="grid-column:1/-1">No launches match. <button class="btn sm" id="clearQ">Clear filters</button></div>`);
  $('#boardCount').textContent=list.length+' launches shown';
  const cq=$('#clearQ'); if(cq)cq.onclick=()=>{$('#q').value='';filter='all';$$('#filters button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.f==='all'));renderBoard();};};
$('#filters').onclick=e=>{const b=e.target.closest('button');if(!b)return;filter=b.dataset.f;$$('#filters button').forEach(x=>x.setAttribute('aria-pressed',x===b));renderBoard();};
$('#q').oninput=renderBoard; $('#sort').onchange=renderBoard;

/* home */
const ring=(p,size=132)=>{const r=56,cc=2*Math.PI*r;return `<svg class="ring" viewBox="0 0 132 132" aria-hidden="true"><circle cx="66" cy="66" r="${r}" fill="none" stroke="#ffffff12" stroke-width="10"/><circle cx="66" cy="66" r="${r}" fill="none" stroke="url(#lgf)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${cc*p/100} ${cc}" transform="rotate(-90 66 66)"/><text x="66" y="64" text-anchor="middle" font-family="JetBrains Mono" font-weight="700" font-size="24" fill="#f6f1ea">${p.toFixed(1)}%</text><text x="66" y="84" text-anchor="middle" font-family="Inter" font-size="12" fill="#b6ab9d">of curve</text></svg>`;};
const renderSpot=()=>{const c=coins.filter(x=>!x.graduated).sort((a,b)=>b.real-a.real)[0];if(!c){$('#spot').innerHTML='';return;}const p=pct(c),eta=c.vel?(c.p.grad-c.real)/c.vel*60:null;
  $('#spot').innerHTML=`<a class="spot" href="#coin-${esc(c.id)}"><div class="sart" style="background:radial-gradient(circle at 50% 50%,hsl(${c.hue} 60% 22%),#0d0b10 70%)">${sigil(c.glyph,c.hue)}</div>
   <div class="sbody"><span class="badge live" style="align-self:flex-start">Closest to graduation</span><h3>${esc(c.name)} <span class="tx" style="font-size:16px">$${esc(c.ticker)}</span></h3><div class="rune" style="font-size:18px">${runeHTML(c.rune)}</div>
   <div class="row">${ring(p)}<div style="display:grid;gap:8px"><div class="kv" style="gap:18px"><span>Raised</span><b class="mono">${fmt(c.real,2)} / ${gradTxt(c)}</b></div><div class="kv" style="gap:18px"><span>Market cap</span><b class="mono">${fmt(st(c.real,c.p).mcap,1)} SOL</b></div>${eta!=null?`<div class="kv" style="gap:18px"><span>Graduates in about</span><b class="mono">${Math.max(1,Math.round(eta/60))} min</b></div>`:`<div class="kv" style="gap:18px"><span>Left to raise</span><b class="mono">${fmt(c.p.grad-c.real,2)} SOL</b></div>`}</div></div>
   <span class="btn pri" style="align-self:flex-start">Trade before it graduates <span class="arr" aria-hidden="true">→</span></span></div></a>`;};
const renderTicker=()=>{const items=coins.map(c=>c.graduated?`<span class="it"><span class="badge">Graduated</span><b>$${esc(c.ticker)}</b> → <span class="rune">${runeHTML(c.rune)}</span><span class="tx">${blkTxt(c)}</span></span>`:`<span class="it"><b>$${esc(c.ticker)}</b><span class="${c.trades[0]&&c.trades[0].buy?'up':'dn'}">${c.trades[0]&&c.trades[0].buy?'▲':'▼'} ${fmt(st(c.real,c.p).mcap,1)} SOL</span><span class="tx">${pct(c).toFixed(0)}% of curve</span></span>`).join('');
  $('#tickTrack').innerHTML=items+items.replace(/<span class="it">/g,'<span class="it" aria-hidden="true">');};
const renderWall=()=>{const names=coins.map(c=>`<span class="${c.graduated?'g':''}">${esc(c.rune).replace(/•/g,'<em>•</em>')}</span>`);
  $$('.wall .row').forEach((row,i)=>{const sh=names.slice(i*5).concat(names.slice(0,i*5));row.innerHTML=sh.concat(sh).join('');});};
let blocksData=[];
const initBlocks=()=>{const grads=coins.filter(c=>c.graduated);blocksData=Array.from({length:8},(_,i)=>({h:height-i,fee:Math.floor(8+rnd()*30),tx:Math.floor(2400+rnd()*2600),fill:.55+rnd()*.45,etch:LIVE?null:i===2?grads[0]:i===5?grads[1]:null}));};
const blockHTML=(b,enter)=>`<div class="blk${b.etch?' etch':''}${enter?' enter':''}">${b.etch?`<div class="flag">◆ ${esc(b.etch.ticker)} etched</div>`:''}<div class="top"></div><div class="side"></div><div class="f"><div class="fill" style="height:${(b.fill*100).toFixed(0)}%"></div><div class="h">${fmt(b.h,0)}</div>${LIVE?'':`<div class="m">${b.fee} sat/vB<br>${fmt(b.tx,0)} txs</div>`}</div></div>`;
const renderBlocks=(enter)=>{const el=$('#blocks');el.innerHTML=blocksData.map((b,i)=>blockHTML(b,enter&&i===0)).join('');if(enter){requestAnimationFrame(()=>requestAnimationFrame(()=>{const f=el.querySelector('.enter');if(f)f.classList.remove('enter');}));}};
const renderDial=()=>{const g=coins.filter(c=>c.graduated);const cols=['#ffd28a','#f7931a','#ff7a2a','#ff5a1f','#efe3cc','#ffb45c'];
  let ticks='';for(let j=0;j<120;j++){const a=j/120*Math.PI*2,r1=238,r2=j%10===0?226:232;ticks+=`M${(250+r1*Math.cos(a)).toFixed(1)} ${(250+r1*Math.sin(a)).toFixed(1)}L${(250+r2*Math.cos(a)).toFixed(1)} ${(250+r2*Math.sin(a)).toFixed(1)}`;}
  const held=c=>c.reserveHeld!=null?c.reserveHeld:c.p.supply-c.redeemed, spl=c=>c.splSupply!=null?c.splSupply:c.p.supply-c.redeemed;
  const rings=g.map((c,i)=>{const r=214-i*19,f=held(c)/c.p.supply;return `<circle cx="250" cy="250" r="${r}" fill="none" stroke="#ffffff0d" stroke-width="12"/><circle class="arc" data-f="${(f*100).toFixed(2)}" cx="250" cy="250" r="${r}" fill="none" stroke="${cols[i%cols.length]}" stroke-width="12" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 250 250)" style="transition:stroke-dasharray 2s cubic-bezier(.2,.8,.2,1) ${i*.15}s"/><text x="262" y="${250-r+4}" font-family="JetBrains Mono" font-size="11" font-weight="700" fill="#07060a">${esc(c.ticker)}</text>`;}).join('');
  $('#dial').innerHTML=`<svg viewBox="0 0 500 500" role="img" aria-label="Reserve dial: ${g.length} graduated runes, each ring shows the share of supply held in reserve"><circle cx="250" cy="250" r="246" fill="#0d0b10" stroke="#26212b"/><g class="spin"><path d="${ticks}" stroke="#f7931a" stroke-opacity=".5" stroke-width="1.2"/></g><g class="spin2"><circle cx="250" cy="250" r="${214-g.length*19}" fill="none" stroke="#8fd0ff" stroke-opacity=".35" stroke-dasharray="2 6"/></g>${rings}</svg>
   <div class="center"><b>${esc(GRAD.float||'21.48 BTC')}</b><span>postage float</span><span class="${g.every(c=>c.matches!==false)?'ok':''}">${g.length} rune${g.length===1?'':'s'} · ${g.every(c=>c.matches!==false)?'100% backed ✓':'checking reserve…'}</span></div>`;
  $('#proofRows').innerHTML=g.length?g.map(c=>{const ok=c.matches!==false&&held(c)===spl(c); return `<tr><td><span class="rune" style="font-size:13px">${runeHTML(c.rune)}</span></td><td>${big(held(c))}</td><td>${big(spl(c))}</td><td style="color:${ok?'var(--buy)':'var(--or2)'}">${ok?'✓ equal':c.matches===false?'pending':'✗ differs'}</td></tr>`;}).join(''):`<tr><td colspan="4" style="color:var(--mute)">No coin has graduated yet.</td></tr>`;};
const fillDial=()=>$$('#dial .arc').forEach(a=>a.setAttribute('stroke-dasharray',a.dataset.f+' 100'));
const renderHome=()=>{renderSpot();const live=coins.filter(c=>!c.graduated).sort((a,b)=>b.real-a.real).slice(1,5), gr=coins.filter(c=>c.graduated).slice(0,4);
  $('#homeGrid').innerHTML=[...live,...gr].map(c=>card(c)).join('');renderTicker();renderWall();renderBlocks();renderDial();if(RM.matches)fillDial();
  if(!$('#ctaCoin').innerHTML)$('#ctaCoin').innerHTML=coin3d(markFace(),coinFace(sigil(7,32).replace('class="sig"','x="18" y="18" width="64" height="64"'),'ONE • RUNE • ONE • TOKEN •'));};

/* coin page */
let cur=null, chart=null;
const renderCoin=id=>{const c=byId(id); const root=$('#coinRoot');
  if(!c){root.innerHTML=`<div class="empty" style="margin:48px 0">No coin with that address. <a href="#board">Back to the board</a></div>`;cur=null;return;}
  cur=c;
  root.innerHTML=`<nav class="crumb" aria-label="Breadcrumb"><a href="#board">Board</a> / ${esc(c.name)}</nav>
  <div class="cbanner"><div class="bg" style="background:radial-gradient(70% 120% at 85% 50%,hsl(${c.hue} 65% 24%),transparent 70%),linear-gradient(120deg,#0d0b10,hsl(${c.hue} 40% 10%))"></div>${sigil(c.glyph,c.hue,{grad:c.graduated})}
   <div class="inner"><div><h1>${esc(c.name)} <span class="tx" style="font-size:.36em">$${esc(c.ticker)}</span></h1>
   <div class="meta">${c.graduated?`<span class="badge">Graduated</span>`:`<span class="badge live">On curve</span>`}<span class="rune" style="font-size:16px">${runeHTML(c.rune)}</span><span class="tx">mint ${short(c.mint,5,5)}</span><span>by <span class="tx">${short(c.creator,4,4)}</span></span></div></div>
   ${c.graduated?`<div class="acts"><button class="btn" id="replay">Replay graduation</button></div>`:''}</div></div>
  <div class="quick" id="quick"></div>
  <div class="cgrid">
   <div>
    <section class="panel" aria-labelledby="chH"><div class="chart-h"><div><h2 id="chH" class="vh">Price chart</h2><span class="px" id="px"></span> <span class="chg" id="chg"></span></div><span class="tx">SOL per token · ${c.graduated?'curve, then SPL pool':'bonding curve'}</span></div>
     <div class="chartbox"><canvas id="chart" role="img" aria-label="Price history of ${esc(c.name)}"></canvas></div></section>
    <section class="panel" aria-labelledby="trH"><h2 id="trH">Recent trades</h2><div class="scroll"><table class="trades"><thead><tr><th scope="col">Side</th><th scope="col">SOL</th><th scope="col">${esc(c.ticker)}</th><th scope="col">Account</th><th scope="col">Age</th></tr></thead><tbody id="trBody"></tbody></table></div></section>
    <section class="panel" aria-labelledby="abH"><h2 id="abH">About</h2><p style="color:var(--mute)">${esc(c.desc)}</p>
     <div class="quote" style="margin:0"><div class="kv"><span>Rune</span><b class="rune" style="font-size:14px">${runeHTML(c.rune)}</b></div><div class="kv"><span>Divisibility · symbol</span><b>${c.div} · ${esc(c.sym)}</b></div><div class="kv"><span>Curve program</span><b class="tx">${short(PROGRAM,6,6)}</b></div>${c.graduated&&c.commitTx?`<div class="kv"><span>Commit tx</span><b class="tx">${short(c.commitTx,8,8)}</b></div>`:''}</div></section>
   </div>
   <div><section class="panel" aria-labelledby="cvH" id="curvePanel"></section><section class="panel" id="actPanel"></section></div>
  </div>`;
  renderQuick(); renderTrades(); renderCurvePanel(); renderAct();
  chart=makeChart($('#chart'),c);
  const rp=$('#replay');if(rp)rp.onclick=()=>celebrate(c);
};
const renderQuick=()=>{const c=cur, p=curPrice(c), first=c.hist[c.hist.length-49]||c.hist[0], ch=(p/first-1)*100;
  $('#quick').innerHTML=`<div><span>Price</span><b>${pfmt(p)}</b></div><div><span>Market cap</span><b>${fmt(p*c.p.supply,1)} SOL</b></div><div><span>${c.holders!=null?'Holders':'Raised'}</span><b>${c.holders!=null?fmt(c.holders,0):fmt(c.real,2)+' SOL'}</b></div><div><span>Volume 24h</span><b>${fmt(c.vol,1)} SOL</b></div>`;
  $('#px').textContent=pfmt(p); const g=$('#chg'); g.textContent=(ch>=0?'+':'')+ch.toFixed(2)+'%'; g.className='chg '+(ch>=0?'up':'dn');};
const agoTxt=t=>{const a=t.ts?Math.max(0,Math.floor(Date.now()/1000-t.ts)):t.ago;return a<60?a+'s':a<3600?Math.floor(a/60)+'m':a<86400?Math.floor(a/3600)+'h':Math.floor(a/86400)+'d';};
const renderTrades=(fresh)=>{const tb=$('#trBody');if(!tb)return;tb.innerHTML=cur.trades.length?cur.trades.slice(0,10).map((t,i)=>{const tok=t.tok!=null?t.tok:t.sol/curPrice(cur);return `<tr class="${fresh&&i===0?'new':''}"><td class="${t.buy?'up':'dn'}">${t.buy?'Buy':'Sell'}</td><td>${fmt(t.sol,3)}</td><td>${big(tok)}</td><td>${short(t.acct,4,4)}</td><td>${t.sig&&GRAD.live?`<a href="${GRAD.live.solTx(t.sig)}" target="_blank" rel="noopener">${agoTxt(t)}<span class="vh"> ago, view transaction</span></a>`:agoTxt(t)}</td></tr>`;}).join(''):`<tr><td colspan="5" style="color:var(--mute)">No trades yet. Be the first.</td></tr>`;};
const etaStr=sec=>{sec=Math.max(0,Math.round(sec));const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':');};
const renderCurvePanel=()=>{const c=cur, p=pct(c), s=st(c.real,c.p), el=$('#curvePanel');if(!el)return;
  if(c.graduated){const r=c.reserveHeld!=null?c.reserveHeld:c.p.supply-c.redeemed;
    el.innerHTML=`<h2 id="cvH">Graduated to Bitcoin</h2><div class="curvebar done"><i style="width:100%"></i><span>${gradTxt(c).replace(' SOL','')} / ${gradTxt(c)} · frozen</span></div>
    <div class="gradbox"><div class="lab" style="position:relative">Etched as</div><div class="rune" style="font-size:22px;margin:4px 0 12px;position:relative">${runeHTML(c.rune)}</div>
    <div class="kv" style="position:relative"><span>Reveal tx</span><b class="tx">${c.etchTx?(GRAD.live?`<a href="${GRAD.live.btcTx(c.etchTx)}" target="_blank" rel="noopener">${short(c.etchTx,10,8)}</a>`:short(c.etchTx,10,8)):'waiting for the worker'}</b></div>${c.etchBlock?`<div class="kv" style="position:relative"><span>Block</span><b class="tx">${fmt(c.etchBlock,0)} · ${fmt(height-c.etchBlock+1,0)} conf</b></div>`:''}</div>
    <div class="reserve-ok"><span aria-hidden="true">✓</span><span>${c.etchTx||!LIVE?`Reserve holds <b>${fmt(r,0)}</b> ${esc(c.ticker)} runes, equal to SPL supply. ${big(c.redeemed)} redeemed to Bitcoin so far.`:'The worker etches the Rune and records the reveal txid on Solana. Redeem opens once that is recorded.'}</span></div>`;return;}
  const eta=c.vel?(c.p.grad-c.real)/c.vel*60:null;
  el.innerHTML=`<h2 id="cvH">Bonding curve</h2>
   <div class="curvebar" role="progressbar" aria-label="Curve progress" aria-valuemin="0" aria-valuemax="${c.p.grad}" aria-valuenow="${c.real.toFixed(2)}" aria-valuetext="${c.real.toFixed(2)} of ${gradTxt(c)}"><i style="width:${p}%"></i><span>${fmt(c.real,2)} / ${gradTxt(c)} · ${p.toFixed(1)}%</span></div>
   <div class="quote" style="margin:14px 0 0"><div class="kv"><span>Left on curve</span><b>${big(Math.max(0,c.p.supply*.8-s.sold))} ${esc(c.ticker)}</b></div><div class="kv"><span>Graduation market cap</span><b>${fmt(st(c.p.grad,c.p).mcap,1)} SOL</b></div><div class="kv"><span>Etches as</span><b class="rune" style="font-size:13px">${runeHTML(c.rune)}</b></div></div>
   ${eta!=null?`<div style="margin-top:16px"><div class="lab">Graduation in, at current pace</div><div class="eta hot" id="eta" data-eta="${eta}">${etaStr(eta)}</div><div class="note" style="margin-top:2px">Estimate from the last hour's net inflow of ${fmt(c.vel,2)} SOL/min.</div></div>`:`<div style="margin-top:16px"><div class="lab">Left to raise</div><div class="eta hot">${fmt(c.p.grad-c.real,3)} SOL</div><div class="note" style="margin-top:2px">The buy that fills the curve graduates it; any excess SOL stays in your wallet.</div></div>`}`;};

/* action panels */
let actTab='buy';
const renderAct=()=>{const c=cur, el=$('#actPanel');
  const names=c.graduated?[['redeem','Redeem'],['lock','Lock'],['sell','Sell']]:[['buy','Buy'],['sell','Sell']];
  if(!names.some(n=>n[0]===actTab))actTab=names[0][0];
  el.innerHTML=`<div class="tabs" role="tablist" aria-label="Actions">${names.map(([k,l])=>`<button role="tab" id="tab-${k}" aria-controls="tp" aria-selected="${actTab===k}" tabindex="${actTab===k?0:-1}" data-t="${k}">${l}</button>`).join('')}</div><div role="tabpanel" id="tp" aria-labelledby="tab-${actTab}" tabindex="0"></div>`;
  const tl=$('.tabs',el);
  tl.onclick=e=>{const b=e.target.closest('[role=tab]');if(!b)return;actTab=b.dataset.t;renderAct();$('#tab-'+actTab).focus();};
  tl.onkeydown=e=>{const i=names.findIndex(n=>n[0]===actTab);let j=null;if(e.key==='ArrowRight')j=(i+1)%names.length;if(e.key==='ArrowLeft')j=(i-1+names.length)%names.length;if(e.key==='Home')j=0;if(e.key==='End')j=names.length-1;if(j!==null){e.preventDefault();actTab=names[j][0];renderAct();$('#tab-'+actTab).focus();}};
  const tp=$('#tp',el);
  if(actTab==='buy'||actTab==='sell')tradeUI(tp,c);
  if(actTab==='redeem')redeemUI(tp,c);
  if(actTab==='lock')lockUI(tp,c);};
const needWallet=()=>`<button class="btn pri full" type="button" data-connect>Connect wallet</button>`;
const tradeUI=(tp,c)=>{const buy=actTab==='buy', unit=buy?'SOL':c.ticker;
  if(!buy&&c.graduated){tp.innerHTML=`${LIVE?`<p style="color:var(--mute);font-size:15px">The curve is closed. This test deployment has no post-graduation pool yet: redeem to Bitcoin, or lock Runes back into SPL.</p>`:`<p style="color:var(--mute);font-size:15px">After graduation SPL trades in the ${esc(c.ticker)}/SOL pool seeded with 12 SOL and the 200M unsold tokens. The curve is closed.</p><a class="btn full" href="#docs-route">How the pool is seeded</a>`}`;return;}
  const bal=buy?W.sol:(W.bal[c.id]||0);
  tp.innerHTML=`<form id="tf" novalidate><div class="field"><label for="amt">${buy?'You pay':'You sell'}</label><div class="amt"><input id="amt" inputmode="decimal" autocomplete="off" value="${buy?'1':''}" aria-describedby="tq terr"><span class="unit">${esc(unit)}</span></div></div>
   <div class="chips">${(buy?['0.5','1','5','10']:['25%','50%','100%']).map(v=>`<button type="button" data-v="${v}">${buy?v+' SOL':v}</button>`).join('')}</div>
   <div class="quote" id="tq" aria-live="polite"></div><div class="err" id="terr"></div>
   ${W.addr?`<button class="btn ${buy?'buy':'sell'} full" type="submit">${buy?'Buy':'Sell'} ${esc(c.ticker)}</button><p class="note">Balance ${buy?fmt(bal,3)+' SOL':big(bal)+' '+esc(c.ticker)} · slippage limit 2%</p>`:needWallet()}</form>`;
  const inp=$('#amt',tp);
  const q=()=>{const v=parseFloat(inp.value.replace(/,/g,''))||0, box=$('#tq',tp), er=$('#terr',tp); er.textContent='';inp.removeAttribute('aria-invalid');
    if(buy){const r=buyQuote(c.real,v,c.p); box.innerHTML=`<div class="kv"><span>You receive</span><b>${big(r.out)} ${esc(c.ticker)}</b></div><div class="kv"><span>Avg price</span><b>${v?pfmt(v*(1-C.fee)/Math.max(r.out,1)):'–'}</b></div><div class="kv"><span>Price impact</span><b>${v?((r.after.price/st(c.real,c.p).price-1)*100).toFixed(2)+'%':'–'}</b></div><div class="kv"><span>Fee (1%)</span><b>${fmt(v*C.fee,4)} SOL</b></div>${r.clipped?`<div class="kv" style="color:var(--or2)"><span>This buy fills the curve</span><b>refund ${fmt(r.refund,3)} SOL</b></div>`:''}`;
      if(W.addr&&v>W.sol){er.textContent='Not enough SOL';inp.setAttribute('aria-invalid','true');}}
    else{const r=sellQuote(c.real,v,c.p); box.innerHTML=`<div class="kv"><span>You receive</span><b>${fmt(r.out,4)} SOL</b></div><div class="kv"><span>Price impact</span><b>${v?((r.after.price/st(c.real,c.p).price-1)*100).toFixed(2)+'%':'–'}</b></div><div class="kv"><span>Fee (1%)</span><b>${fmt(r.gross*C.fee,4)} SOL</b></div>`;
      if(W.addr&&v>bal){er.textContent='Not enough '+c.ticker;inp.setAttribute('aria-invalid','true');}}
    return v;};
  inp.oninput=q; q();
  $('.chips',tp).onclick=e=>{const b=e.target.closest('button');if(!b)return;const v=b.dataset.v;inp.value=v==='100%'?bal:v.endsWith('%')?Math.floor(bal*parseFloat(v)/100):v;q();};
  $('#tf',tp).onsubmit=e=>{e.preventDefault(); if(!W.addr)return; const v=q(); if(!v||$('#terr',tp).textContent){if(!v){$('#terr',tp).textContent='Enter an amount';}inp.focus();return;}
    if(LIVE){GRAD.live.trade(c,buy,v,tp);return;}
    if(buy){const r=buyQuote(c.real,v);W.sol-=v-r.refund;W.bal[c.id]=(W.bal[c.id]||0)+r.out;toast(`Bought ${big(r.out)} ${c.ticker} for ${fmt(v-r.refund,3)} SOL (simulated)`);updWallet();applyTrade(c,true,r.net,W.addr);}
    else{const r=sellQuote(c.real,v);W.sol+=r.out;W.bal[c.id]-=v;toast(`Sold ${big(v)} ${c.ticker} for ${fmt(r.out,4)} SOL (simulated)`);updWallet();applyTrade(c,false,r.gross,W.addr);}
    if(view==='coin'&&cur===c&&!c.graduated)renderAct();};};
const TAPROOT=/^bc1p[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/;
const taproot=()=>LIVE&&GRAD.live?GRAD.live.taproot:{re:TAPROOT,hrp:'bc1p'};
const redeemUI=(tp,c)=>{const bal=W.bal[c.id]||0, maxR=c.p.supply*.02, tr=taproot();
  if(LIVE&&!c.etched){tp.innerHTML=`<p style="color:var(--mute);font-size:15px">Redeem opens once the worker has etched <span class="rune">${runeHTML(c.rune)}</span> on Bitcoin and recorded the reveal transaction on Solana. This usually takes a few blocks after graduation.</p>`;return;}
  tp.innerHTML=`<form id="rf" novalidate><p style="color:var(--mute);font-size:15px;margin-bottom:14px">Burn SPL on Solana and receive the same amount of <span class="rune">${runeHTML(c.rune)}</span> at your Taproot address.</p>
   <div class="field"><label for="ramt">Amount to burn</label><div class="amt"><input id="ramt" inputmode="numeric" autocomplete="off" value="${bal?Math.min(bal,1000000):''}" aria-describedby="rerr1"><span class="unit">${esc(c.ticker)}</span></div><div class="err" id="rerr1"></div></div>
   <div class="field"><label for="raddr">Bitcoin Taproot address</label><input id="raddr" autocomplete="off" spellcheck="false" placeholder="${tr.hrp}…" style="font-family:var(--mono);font-size:14px" aria-describedby="rhint rerr2"><span class="hint" id="rhint">Must start with ${tr.hrp}. Use a wallet that supports Runes${LIVE?' on '+esc(GRAD.live.btcNet):''}.</span>${LIVE?'':`<button type="button" class="btn sm ghost" id="sampleAddr" style="align-self:flex-start;min-height:32px;padding:4px 10px">Use sample address</button>`}<div class="err" id="rerr2"></div></div>
   <div class="quote" id="rq" aria-live="polite"></div>
   ${W.addr?`<button class="btn pri full" type="submit">Burn and redeem</button><p class="note">Balance ${big(bal)} ${esc(c.ticker)} · min 10,000 · max ${big(maxR)} per order</p>`:needWallet()}
   <ol class="tracker" id="rtrack" hidden></ol></form>`;
  const a=$('#ramt',tp), adr=$('#raddr',tp);
  const q=()=>{const v=parseFloat(a.value.replace(/,/g,''))||0, feeSats=Math.round(140*18+546), feeSol=feeSats/1e8*628.4;
    if(LIVE){$('#rq',tp).innerHTML=`<div class="kv"><span>You receive</span><b>${fmt(v,0)} ${esc(c.ticker)} on Bitcoin</b></div><div class="kv"><span>Bitcoin network fee</span><b>paid by the reserve</b></div><div class="kv"><span>If not paid in 72 h</span><b>refund your SPL</b></div>`;return v;}
    $('#rq',tp).innerHTML=`<div class="kv"><span>You receive</span><b>${fmt(v*(1-.003),0)} ${esc(c.ticker)}</b></div><div class="kv"><span>Redeem fee (0.30%)</span><b>${fmt(v*.003,0)}</b></div><div class="kv"><span>Network</span><b>${fmt(feeSats,0)} sats ≈ ${fmt(feeSol,4)} SOL</b></div><div class="kv"><span>Fee rate</span><b>18 sat/vB</b></div><div class="kv"><span>SOL/BTC (Pyth)</span><b>628.4</b></div>`;return v;};
  a.oninput=q;q();
  if($('#sampleAddr',tp))$('#sampleAddr',tp).onclick=()=>{adr.value='bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297';adr.removeAttribute('aria-invalid');$('#rerr2',tp).textContent='';};
  $('#rf',tp).onsubmit=e=>{e.preventDefault();if(!W.addr)return;const v=q();let ok=true;
    const e1=$('#rerr1',tp),e2=$('#rerr2',tp);e1.textContent=e2.textContent='';a.removeAttribute('aria-invalid');adr.removeAttribute('aria-invalid');
    if(v<10000){e1.textContent='Minimum redeem is 10,000';ok=false;}else if(v>bal){e1.textContent='You hold '+big(bal)+' '+c.ticker;ok=false;}else if(v>maxR){e1.textContent='Maximum per order is '+big(maxR)+' (2% of supply)';ok=false;}
    if(!ok)a.setAttribute('aria-invalid','true');
    const addr=adr.value.trim().toLowerCase();if(!tr.re.test(addr)){e2.textContent=/^(bc1q|tb1q|bcrt1q)/.test(addr)?`That is a SegWit v0 address. Runes need a Taproot (${tr.hrp}) address.`:`Enter a ${tr.hrp} Taproot address`;adr.setAttribute('aria-invalid','true');ok=false;}
    if(!ok){(a.getAttribute('aria-invalid')?a:adr).focus();return;}
    if(LIVE){GRAD.live.redeem(c,v,addr,tp);return;}
    W.bal[c.id]-=v;c.redeemed+=v;$('button[type=submit]',tp).disabled=true;
    const order=rstr(B58,44), sig=rstr(B58,88), btx=hex(64);
    runTracker($('#rtrack',tp),[['Burned on Solana · open_redeem','sig '+short(sig,8,8)],['Order PDA claimed by worker','advisory lock on '+short(order,4,4)],['Reserve signed transfer with edict','txid '+short(btx,10,8)],['Broadcast · waiting 1 confirmation','mempool, 18 sat/vB'],['Settled · rune delivered to '+short(addr,8,6),'settle() recorded '+short(btx,6,6)]],()=>{toast('Redeemed '+big(v)+' '+c.ticker+' to Bitcoin (simulated)');renderCurvePanel();});};};
const lockUI=(tp,c)=>{if(LIVE){GRAD.live.lockUI(tp,c);return;}const dep=W.addr?'bc1p'+rstr(B32,58):null;
  tp.innerHTML=`<form id="lf" novalidate><p style="color:var(--mute);font-size:15px;margin-bottom:14px">Send <span class="rune">${runeHTML(c.rune)}</span> to your deposit address. After 3 confirmations SPL is minted to your Solana wallet.</p>
   ${W.addr?`<span class="lab">Your deposit address</span><div class="addr" style="margin:6px 0 14px"><code>${dep}</code><button type="button" class="btn sm" data-copy="${dep}">Copy</button></div>
   <div class="field"><label for="lamt">Amount you will send</label><div class="amt"><input id="lamt" inputmode="numeric" value="500000" autocomplete="off" aria-describedby="lerr"><span class="unit">${esc(c.ticker)}</span></div><div class="err" id="lerr"></div></div>
   <div class="field"><label for="lrec">Mint SPL to</label><input id="lrec" value="${W.addr}" style="font-family:var(--mono);font-size:14px" spellcheck="false"></div>
   <div class="quote"><div class="kv"><span>You receive</span><b id="lrecv"></b></div><div class="kv"><span>Lock fee (0.10%)</span><b id="lfee"></b></div><div class="kv"><span>Confirmations needed</span><b>3</b></div></div>
   <button class="btn pri full" type="submit">Simulate deposit</button><p class="note">Only send ${esc(c.rune)}. Other assets sent here are not credited.</p>`:needWallet()}
   <ol class="tracker" id="ltrack" hidden></ol></form>`;
  if(!W.addr)return; const a=$('#lamt',tp);
  const q=()=>{const v=parseFloat(a.value.replace(/,/g,''))||0;$('#lrecv',tp).textContent=fmt(v*.999,0)+' '+c.ticker+' SPL';$('#lfee',tp).textContent=fmt(v*.001,0)+' '+c.ticker;return v;};a.oninput=q;q();
  $('#lf',tp).onsubmit=e=>{e.preventDefault();const v=q();$('#lerr',tp).textContent='';if(v<1000){$('#lerr',tp).textContent='Minimum lock is 1,000';a.setAttribute('aria-invalid','true');a.focus();return;}
    if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test($('#lrec',tp).value.trim())){$('#lerr',tp).textContent='Recipient is not a valid Solana address';$('#lrec',tp).focus();return;}
    $('button[type=submit]',tp).disabled=true;const tx=hex(64);
    runTracker($('#ltrack',tp),[['Deposit seen in mempool','txid '+short(tx,10,8)],['1 / 3 confirmations','block '+fmt(height+1,0)],['3 / 3 confirmations · swept to reserve','reserve balance updated'],['SPL minted · mint_locked','sig '+short(rstr(B58,88),8,8)]],()=>{W.bal[c.id]=(W.bal[c.id]||0)+v*.999;c.redeemed=Math.max(0,c.redeemed-v);toast('Minted '+big(v*.999)+' '+c.ticker+' SPL (simulated)');renderCurvePanel();});};};
const runTracker=(ol,steps,done)=>{ol.hidden=false;ol.innerHTML=steps.map(([a,b])=>`<li><span>${esc(a)}<span class="tx">${esc(b)}</span></span></li>`).join('');ol.setAttribute('aria-live','polite');
  const li=$$('li',ol);let i=0;const nx=()=>{li.forEach((l,j)=>{l.className=j<i?'done':j===i?'act':'';});if(i>=li.length){done&&done();return;}i++;setTimeout(nx,RM.matches?300:1100);};nx();};

/* chart */
function makeChart(cv,c){const ctx=cv.getContext('2d');let p=RM.matches?1:0;const t0=performance.now();
  const draw=()=>{if(!document.body.contains(cv))return;const dpr=devicePixelRatio||1,W_=cv.clientWidth,H=cv.clientHeight;if(!W_)return;cv.width=W_*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W_,H);
    const d=c.hist,n=d.length,L=8,R=W_<520?70:92,T=14,Bm=26,VH=44,w=W_-L-R,h=H-T-Bm-VH;
    let mn=Math.min(...d),mx=Math.max(...d);const pad=(mx-mn)*.08||mx*.1;mn=Math.max(0,mn-pad);mx+=pad;
    const X=i=>L+i/(n-1)*w,Y=v=>T+h-(v-mn)/(mx-mn)*h;
    ctx.font='13px "JetBrains Mono", monospace';ctx.textBaseline='middle';
    for(let g=0;g<=4;g++){const v=mn+(mx-mn)*g/4,y=Y(v);ctx.strokeStyle='#26212b';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(L+w,y);ctx.stroke();ctx.fillStyle='#b6ab9d';ctx.fillText((v*1e9).toFixed(1)+'n',L+w+8,y);}
    const m=Math.max(2,Math.floor(n*p));
    const bw=w/n*.6;for(let i=0;i<m;i++){const up=i===0||d[i]>=d[i-1];ctx.fillStyle=up?'rgba(90,214,154,.35)':'rgba(255,122,102,.35)';const bh=(c.vols[i]||.5)*(VH-8);ctx.fillRect(X(i)-bw/2,T+h+VH-bh,bw,bh);}
    ctx.fillStyle='#857b6f';ctx.textBaseline='alphabetic';ctx.fillText(LIVE?(n>2?'first trade':'launch'):c.graduated?'curve':'2h ago',L,H-6);ctx.textAlign='right';ctx.fillText('now',L+w,H-6);ctx.textAlign='left';
    if(c.graduated){const gi=c.gradIdx!=null?c.gradIdx:78;if(gi<m&&gi>0){const x=X(gi);ctx.setLineDash([4,5]);ctx.strokeStyle='#ffd28a';ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,T+h+VH);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ffd28a';ctx.textBaseline='top';const lbl=c.etchBlock?(W_<520?'grad · ':'graduated · blk ')+fmt(c.etchBlock,0):'graduated',tw=ctx.measureText(lbl).width;let lx0=x+8;if(lx0+tw>L+w)lx0=Math.max(L,x-8-tw);ctx.fillText(lbl,lx0,T+4);ctx.textBaseline='alphabetic';}}
    const gr=ctx.createLinearGradient(0,T,0,T+h);gr.addColorStop(0,'rgba(247,147,26,.42)');gr.addColorStop(1,'rgba(247,147,26,0)');
    ctx.beginPath();ctx.moveTo(X(0),Y(d[0]));for(let i=1;i<m;i++)ctx.lineTo(X(i),Y(d[i]));ctx.lineTo(X(m-1),T+h);ctx.lineTo(X(0),T+h);ctx.closePath();ctx.fillStyle=gr;ctx.fill();
    const lg=ctx.createLinearGradient(L,0,L+w,0);lg.addColorStop(0,'#8fd0ff');lg.addColorStop(.5,'#f7931a');lg.addColorStop(1,'#ffd28a');
    ctx.beginPath();ctx.moveTo(X(0),Y(d[0]));for(let i=1;i<m;i++)ctx.lineTo(X(i),Y(d[i]));ctx.strokeStyle=lg;ctx.lineWidth=2.4;ctx.lineJoin='round';ctx.shadowColor='rgba(247,147,26,.6)';ctx.shadowBlur=12;ctx.stroke();ctx.shadowBlur=0;
    const lx=X(m-1),ly=Y(d[m-1]);ctx.fillStyle='#ffd28a';ctx.beginPath();ctx.arc(lx,ly,4.5,0,7);ctx.fill();
    if(p>=1&&!RM.matches){const k=(performance.now()%1600)/1600;ctx.strokeStyle=`rgba(255,210,138,${1-k})`;ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(lx,ly,4+k*14,0,7);ctx.stroke();}
    ctx.fillStyle='#f7931a';ctx.beginPath();ctx.roundRect?ctx.roundRect(L+w+2,ly-11,R-4,22,11):ctx.rect(L+w+2,ly-11,R-4,22);ctx.fill();ctx.fillStyle='#160b00';ctx.textBaseline='middle';ctx.font='700 13px "JetBrains Mono", monospace';ctx.fillText((d[m-1]*1e9).toFixed(2)+'n',L+w+9,ly);ctx.textBaseline='alphabetic';};
  const loop=now=>{if(p<1)p=Math.min(1,(now-t0)/1200);draw();if(document.body.contains(cv)&&!RM.matches&&view==='coin')requestAnimationFrame(loop);};
  if(RM.matches)draw();else requestAnimationFrame(loop);
  const ro=new ResizeObserver(draw);ro.observe(cv);
  return {draw};}

/* celebration */
const celebrate=c=>{const prev=document.activeElement;const o=document.createElement('div');o.className='celebrate';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');o.setAttribute('aria-label',c.name+' graduated');
  o.innerHTML=`<canvas aria-hidden="true"></canvas><div class="msg"><div class="k">Graduated${c.etchBlock?' · Bitcoin block '+fmt(c.etchBlock,0):''}</div><div class="r">${runeHTML(c.rune)}</div><p style="color:var(--mute);max-width:30em;margin:0 auto 20px">${esc(c.name)} filled its curve${LIVE?'. The worker now etches it as a Rune and moves the full supply into the public reserve.':' and was etched as a Rune. The full supply now sits in the public reserve.'}</p><button class="btn pri" id="celClose">Continue</button></div>`;
  document.body.append(o);const close=()=>{o.remove();document.removeEventListener('keydown',kd);prev&&prev.focus&&prev.focus();};const kd=e=>{if(e.key==='Escape'||e.key==='Tab'){if(e.key==='Tab'){e.preventDefault();$('#celClose',o).focus();}else close();}};
  document.addEventListener('keydown',kd);$('#celClose',o).onclick=close;$('#celClose',o).focus();
  if(RM.matches)return;const cv=$('canvas',o),ctx=cv.getContext('2d'),dpr=devicePixelRatio||1;const Wd=innerWidth,Hd=innerHeight;cv.width=Wd*dpr;cv.height=Hd*dpr;ctx.scale(dpr,dpr);
  const cols=['#f7931a','#ffd28a','#ff5a1f','#efe3cc','#8fd0ff'];const ps=Array.from({length:220},()=>{const a=Math.random()*Math.PI*2,v=4+Math.random()*12;return {x:Wd/2,y:Hd/2,vx:Math.cos(a)*v,vy:Math.sin(a)*v-4,s:4+Math.random()*8,r:Math.random()*6,vr:(Math.random()-.5)*.3,c:cols[Math.floor(Math.random()*cols.length)]};});
  const t0=performance.now();const fr=now=>{if(!o.isConnected)return;const t=(now-t0)/1000;ctx.clearRect(0,0,Wd,Hd);
    for(let k=0;k<3;k++){const rr=(t*700-k*120);if(rr>0){ctx.strokeStyle=`rgba(247,147,26,${Math.max(0,.6-rr/1400)})`;ctx.lineWidth=3;ctx.strokeRect(Wd/2-rr/2,Hd/2-rr/2,rr,rr);}}
    ps.forEach(p=>{p.vy+=.25;p.vx*=.985;p.x+=p.vx;p.y+=p.vy;p.r+=p.vr;ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);ctx.fillStyle=p.c;ctx.globalAlpha=Math.max(0,1-t/3.5);ctx.fillRect(-p.s/2,-p.s/2,p.s,p.s);ctx.restore();});
    if(t<4)requestAnimationFrame(fr);};requestAnimationFrame(fr);};

/* simulation */
const applyTrade=(c,buy,sol,acct)=>{if(c.graduated)return;
  c.real=Math.max(0,Math.min(c.p.grad,c.real+(buy?sol:-sol)));c.vol+=Math.abs(sol);
  c.trades.unshift({buy,sol:Math.abs(sol)/(buy?1-C.fee:1),acct:acct||rstr(B58,44),ago:0});c.trades.length=Math.min(c.trades.length,30);
  if(buy&&rnd()<.4)c.holders++;
  c.hist.push(st(c.real,c.p).price);c.hist.shift();c.vols.push(rnd());c.vols.shift();
  if(c.real>=c.p.grad-1e-9){c.graduated=true;c.real=c.p.grad;c.etchTx=hex(64);c.commitTx=hex(64);c.etchBlock=height+1;c.gradPrice=st(80).price;toast(`${c.name} filled its curve. Etching ${c.rune} on Bitcoin (simulated).`);if(cur===c&&view==='coin'){renderCoin(c.id);celebrate(c);return;}}
  refresh(c);};
const refresh=c=>{
  $$(`.card[data-id="${c.id}"]`).forEach(el=>{if(el.tagName!=='A')return;const tmp=document.createElement('div');tmp.innerHTML=card(c);const n=tmp.firstElementChild;if(!RM.matches)n.classList.add('flash');el.replaceWith(n);});
  if(view==='coin'&&cur===c){renderQuick();renderTrades(true);renderCurvePanel();if(actTab==='buy'||actTab==='sell'){const i=$('#amt');if(i)i.dispatchEvent(new Event('input'));}if(chart)chart.draw();}};
if(!LIVE)setInterval(()=>{coins.forEach(c=>c.trades.forEach(t=>t.ago+=2));
  const pool=coins.filter(c=>!c.graduated);if(!pool.length)return;
  const c=(view==='coin'&&cur&&!cur.graduated&&rnd()<.6)?cur:pool[Math.floor(rnd()*pool.length)];
  const buy=rnd()<.66;applyTrade(c,buy,+(rnd()*(buy?2.2:1.2)+.05).toFixed(3));},2000);
setInterval(()=>{const e=$('#eta');if(e){const v=Math.max(0,+e.dataset.eta-1);e.dataset.eta=v;e.textContent=etaStr(v);}},1000);
let slot=312448901;if(!LIVE)setInterval(()=>{slot+=1;if(view==='home'){const s=$('#slotN');if(s)s.textContent=fmt(slot,0);}},400);
const newBlock=()=>{height++;const s=fmt(height,0);$$('.hgt').forEach(x=>x.textContent=s);
  blocksData.unshift({h:height,fee:Math.floor(8+rnd()*30),tx:Math.floor(2400+rnd()*2600),fill:.55+rnd()*.45,etch:null});blocksData.length=8;if(view==='home')renderBlocks(!RM.matches);};
if(!LIVE)setInterval(newBlock,15000);

/* launch form */
$('#fDiv').innerHTML=Array.from({length:10},(_,i)=>`<option value="${i}" ${i===6?'selected':''}>${i}</option>`).join('');
const TAKEN=['MEMPOOLMOTHCOIN','SATSNAILRUNES','UNCOMMONGOODS','DOGGOTOTHEMOON','BITCOINRUNES'];
const normRune=v=>v.toUpperCase().replace(/[\s.\-_·•]+/g,'•').replace(/[^A-Z•]/g,'').replace(/^•+/,'');
const runeNum=letters=>{let n=0n;for(let i=0;i<letters.length;i++){if(i>0)n+=1n;n=n*26n+BigInt(letters.charCodeAt(i)-65);}return n;};
const spacerBits=r=>{let bits=0,idx=-1;for(const ch of r){if(ch==='•')bits|=1<<idx;else idx++;}return bits;};
const lf={name:$('#fName'),tk:$('#fTicker'),rune:$('#fRune'),sup:$('#fSupply'),div:$('#fDiv'),sym:$('#fSym'),desc:$('#fDesc')};
let lastRune='',coinT=null;
const strSeed=s=>[...s].reduce((a,ch)=>(a*31+ch.charCodeAt(0))%2147483646,7)+1;
const validate=()=>{const r=lf.rune.value.replace(/•+$/,''), letters=r.replace(/•/g,''), minL=minRuneLen(height);
  const rules=[];const bad=/[^A-Z•]/.test(lf.rune.value);
  rules.push([letters.length>0&&!bad,'Letters A–Z only, spacers between letters']);
  rules.push([letters.length>=minL&&letters.length<=28,`${minL}–28 letters at height ${fmt(height,0)} (${letters.length} now)`]);
  rules.push([letters.length>=13?true:'warn',letters.length>=13?'13+ letters: open to all since block 840,000':'Under 13 letters: allowed now, but contested. Graduate recommends 13+']);
  if(LIVE)rules.push([letters.length>=13,'13+ letters required by this test deployment']);
  const taken=TAKEN.includes(letters);rules.push([!taken,taken?'Already etched on Bitcoin: pick another name':'Not yet etched (sample index)']);
  $('#runeRules').innerHTML=rules.map(([ok,t])=>`<li class="${ok===true?'ok':ok==='warn'?'warn':'bad'}">${esc(t)}</li>`).join('');
  const runeOk=rules.every(x=>x[0]!==false);lf.rune.setAttribute('aria-invalid',!runeOk);
  const errs={};
  if(!lf.name.value.trim())errs.eName='Name is required';else if(new TextEncoder().encode(lf.name.value).length>32)errs.eName='At most 32 bytes';
  if(!/^[A-Z0-9]{2,10}$/.test(lf.tk.value.toUpperCase()))errs.eTicker='2–10 letters or digits';
  const sup=Number(lf.sup.value.replace(/[,_\s]/g,''));const d=+lf.div.value;
  if(!Number.isInteger(sup)||sup<1e6||sup>21e9)errs.eSupply='Whole number from 1,000,000 to 21,000,000,000';
  else if(BigInt(sup)*10n**BigInt(d)>18446744073709551615n)errs.eDiv=`Supply × 10^${d} exceeds the SPL u64 limit; lower divisibility`;
  if([...lf.sym.value].length!==1)errs.eSym='Exactly one character';
  [['eName',lf.name],['eTicker',lf.tk],['eSupply',lf.sup],['eDiv',lf.div],['eSym',lf.sym]].forEach(([k,el])=>{$('#'+k).textContent=errs[k]||'';el.setAttribute('aria-invalid',!!errs[k]);});
  if(r!==lastRune){const old=lastRune;lastRune=r;$('#runePrev').innerHTML=letters?[...r].map((ch,i)=>`<span class="${ch==='•'?'sp':''}" style="${old[i]===ch?'animation:none':''}">${esc(ch)}</span>`).join(''):'<span style="color:var(--dim)">RUNE•NAME</span>';}
  const bits=spacerBits(r);
  $('#stonePrev').innerHTML=`OP_RETURN OP_13 &lt;runestone&gt;
etching {
  rune:         <b>${esc(letters||'–')}</b>
                n = ${letters?runeNum(letters).toString():'–'}
  spacers:      <b>0b${bits.toString(2)}</b> (${bits})
  divisibility: <b>${d}</b>
  symbol:       <b>${esc(lf.sym.value||'–')}</b>
  premine:      <b>${Number.isFinite(sup)?fmt(sup,0):'–'}</b> → reserve
  terms:        none · turbo: false
}`;
  const nm=lf.name.value||'Your coin',tk=(lf.tk.value||'TICK').toUpperCase(),hue=HUES[strSeed(nm)%HUES.length],gl=strSeed(nm+tk);
  const fake={id:'preview',p:LIVE&&GRAD.live?GRAD.live.params(Number(lf.sup.value.replace(/[,_\s]/g,''))||1e9):C,name:nm,ticker:tk,rune:r||'RUNE•NAME',graduated:false,real:0,age:0,holders:LIVE?null:1,hue,glyph:gl,hist:[st(0).price]};
  $('#cardPrev').innerHTML=card(fake,'div');
  clearTimeout(coinT);coinT=setTimeout(()=>{$('#launchCoin').innerHTML=coin3d(coinFace(sigil(gl,hue).replace('class="sig"','x="17" y="17" width="66" height="66"'),(r||'RUNE•NAME').replace(/•/g,' • ')+' •'),markFace());},120);
  return runeOk&&!Object.keys(errs).length;};
lf.rune.addEventListener('input',()=>{const s=lf.rune.selectionStart,before=lf.rune.value.length;lf.rune.value=normRune(lf.rune.value).replace(/•{2,}/g,'•');const diff=lf.rune.value.length-before;try{lf.rune.setSelectionRange(s+diff,s+diff);}catch(_){}validate();});
lf.tk.addEventListener('input',()=>{lf.tk.value=lf.tk.value.toUpperCase().replace(/[^A-Z0-9]/g,'');validate();});
lf.sup.addEventListener('blur',()=>{const n=Number(lf.sup.value.replace(/[,_\s]/g,''));if(Number.isFinite(n)&&n>0)lf.sup.value=n.toLocaleString('en-US');validate();});
[lf.name,lf.sup,lf.div,lf.sym,lf.desc].forEach(el=>el.addEventListener('input',validate));
$('#launchForm').addEventListener('reset',()=>setTimeout(()=>{$('#launchResult').innerHTML='';lastRune='';validate();},0));
$('#launchForm').onsubmit=e=>{e.preventDefault();const ok=validate();const out=$('#launchResult');
  if(!ok){const f=$('#launchForm [aria-invalid=true]');out.innerHTML='<p class="err" style="margin-top:14px">Fix the highlighted fields to continue.</p>';if(f)f.focus();return;}
  const letters=lf.rune.value.replace(/•/g,'');
  out.innerHTML=`<div class="panel" style="margin-top:22px;border-color:#6a4a26"><h2 style="font-size:20px">Ready to launch (simulated)</h2>
   <ol class="tracker" style="margin-top:8px"><li class="done"><span>Create SPL mint · ${esc(lf.div.value)} decimals<span class="tx">${short(rstr(B58,44),6,6)}</span></span></li><li class="done"><span>Initialize curve PDA with 800M sellable<span class="tx">program ${short(PROGRAM,6,6)}</span></span></li><li class="done"><span>Record rune name ${esc(letters)}<span class="tx">commit broadcast at 90% of curve</span></span></li></ol>
   <div class="quote" style="margin-top:12px"><div class="kv"><span>Launch fee</span><b>0.02 SOL</b></div><div class="kv"><span>Fallback if name is taken first</span><b class="rune" style="font-size:13px">${runeHTML(lf.rune.value+'•G')}</b></div></div>
   ${W.addr?`<button class="btn pri" type="button" id="doLaunch">Sign and launch</button>`:needWallet()}</div>`;
  const dl=$('#doLaunch');if(dl&&LIVE){const sup=Number(lf.sup.value.replace(/[,_\s]/g,''));GRAD.live.launchPanel(out,dl,{name:lf.name.value.trim(),ticker:lf.tk.value.toUpperCase(),rune:lf.rune.value.replace(/•+$/,''),supply:sup,decimals:+lf.div.value});}
  else if(dl)dl.onclick=()=>{dl.disabled=true;dl.textContent='Launched (simulated)';W.sol-=.02;updWallet();toast(lf.name.value+' is live on the curve (simulated)');};
  const h=out.querySelector('h2');h.setAttribute('tabindex','-1');h.focus();};

/* docs */
const drawDocCurve=()=>{const s=$('#docCurve'),W_=720,H=230,L=50,R=70,T=16,B=34,w=W_-L-R,h=H-T-B;const X=v=>L+v/80*w,Y=m=>T+h-m/400*h;
  let d='';for(let i=0;i<=80;i++)d+=(i?'L':'M')+X(i).toFixed(1)+' '+Y(st(i).mcap).toFixed(1);
  s.innerHTML=`<g font-family="JetBrains Mono, monospace" font-size="13" fill="#b6ab9d">${[0,100,200,300,400].map(m=>`<line x1="${L}" x2="${L+w}" y1="${Y(m)}" y2="${Y(m)}" stroke="#26212b"/><text x="${L-8}" y="${Y(m)+4}" text-anchor="end">${m}</text>`).join('')}${[0,20,40,60,80].map(v=>`<text x="${X(v)}" y="${H-12}" text-anchor="middle">${v} SOL</text>`).join('')}</g>
  <path d="${d} L${X(80)} ${Y(0)} L${X(0)} ${Y(0)} Z" fill="url(#hatch)"/><path id="dcLine" d="${d}" fill="none" stroke="url(#lgf)" stroke-width="3.5" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${RM.matches?0:1}" style="transition:stroke-dashoffset 2.2s cubic-bezier(.3,.7,.2,1)"/>
  <circle cx="${X(80)}" cy="${Y(st(80).mcap)}" r="6" fill="#ffd28a"/><text x="${X(80)+12}" y="${Y(st(80).mcap)+5}" font-family="JetBrains Mono" font-size="13" fill="#ffd28a">385.7</text><text x="${X(0)+8}" y="${Y(st(0).mcap)-8}" font-family="JetBrains Mono" font-size="13" fill="#b6ab9d">25.9</text>`;};
drawDocCurve();
$('#minLenDoc').textContent=minRuneLen(height);
$('#docSig').innerHTML=sigil(42,32);
let routeRaf=null;const routeAnim=()=>{const p=$('#routePath'),tok=$('#routeTok');if(!p||RM.matches)return;const L=p.getTotalLength();const t0=performance.now();cancelAnimationFrame(routeRaf);
  const fr=now=>{if(view!=='docs')return;const u=((now-t0)/7000)%1,pt=p.getPointAtLength(u*L);tok.setAttribute('cx',pt.x);tok.setAttribute('cy',pt.y);tok.setAttribute('fill',u<.45?'url(#lgf)':'url(#lg)');routeRaf=requestAnimationFrame(fr);};routeRaf=requestAnimationFrame(fr);};
const tocIO=new IntersectionObserver(es=>{es.forEach(e=>{if(e.isIntersecting){$$('#toc a').forEach(a=>a.classList.toggle('act',a.getAttribute('href')==='#'+e.target.id));}});},{rootMargin:'-30% 0px -60% 0px'});
$$('.doc section').forEach(s=>tocIO.observe(s));

/* reveal + scroll fx */
const rvIO=new IntersectionObserver(es=>{es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');if(e.target.id==='dial')setTimeout(fillDial,200);if(e.target.closest&&e.target.closest('.docfig'))0;rvIO.unobserve(e.target);}});},{threshold:.12});
$$('[data-rv]').forEach(el=>rvIO.observe(el));
const dcIO=new IntersectionObserver(es=>{es.forEach(e=>{if(e.isIntersecting){const l=$('#dcLine');if(l)l.setAttribute('stroke-dashoffset','0');}});},{threshold:.3});dcIO.observe($('#docCurve'));
const onScroll=()=>{const max=document.documentElement.scrollHeight-innerHeight;$('#progress').style.transform=`scaleX(${max>0?scrollY/max:0})`;
  if(view==='home'&&!RM.matches){$$('.wall .row').forEach(row=>{const r=row.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return;const sp=+row.dataset.sp;row.style.transform=`translate3d(${(-25+sp*(r.top-innerHeight/2)/innerHeight*12).toFixed(2)}%,0,0)`;});}};
addEventListener('scroll',onScroll,{passive:true});

/* router */
let view='home';
const renderRoute=(soft)=>{const h=(location.hash||'#home').slice(1);let v=h,anchor=null;
  if(h.startsWith('coin-'))v='coin';else if(h.startsWith('docs-')){v='docs';anchor=h;}else if(!['home','board','launch','docs'].includes(h))v='home';
  const changed=v!==view||v==='coin';view=v;
  $$('[data-view]').forEach(el=>el.hidden=el.dataset.view!==v);
  $$('.nav a').forEach(a=>{if(a.getAttribute('href')==='#'+v)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  $('#nav').classList.remove('open');$('#menuBtn').setAttribute('aria-expanded','false');
  if(window.STORY)STORY.active(v==='home');
  if(v==='home')renderHome();if(v==='board')renderBoard();if(v==='coin')renderCoin(h.slice(5));if(v==='launch')validate();if(v==='docs')routeAnim();
  const titles={home:'Graduate launchpad',board:'Board · Graduate',launch:'Launch · Graduate',docs:'Docs · Graduate',coin:(cur?cur.name:'Coin')+' · Graduate'};document.title=titles[v];
  if(soft===true)return;
  if(anchor){const el=document.getElementById(anchor);if(el)requestAnimationFrame(()=>el.scrollIntoView({behavior:RM.matches?'auto':'smooth'}));}
  else if(changed){window.scrollTo(0,0);}
  onScroll();};
GRAD.view=()=>view;
addEventListener('hashchange',()=>{const go=()=>renderRoute();if(document.startViewTransition&&!RM.matches)document.startViewTransition(go);else go();if(!location.hash.startsWith('#docs-')){$('#main').focus({preventScroll:true});}});
/* film section */
{const v=$('#film'),btn=$('#filmBtn'),cap=$('#filmCap'),bar=$('#filmBar');const CHS=[['Intro',0],['Launch',.12],['Curve',.28],['Graduation',.48],['Etching',.64],['Both ways',.80]];let want=!RM.matches,vis=false;
 const sync=()=>{btn.textContent=v.paused?'Play film':'Pause film';btn.setAttribute('aria-pressed',!v.paused);};
 btn.onclick=()=>{if(v.paused){want=true;v.play().catch(()=>{});}else{want=false;v.pause();}};
 v.addEventListener('play',sync);v.addEventListener('pause',sync);
 v.addEventListener('timeupdate',()=>{const p=v.duration?v.currentTime/v.duration:0;bar.style.width=(p*100).toFixed(2)+'%';cap.textContent=CHS.reduce((acc,c)=>p>=c[1]?c[0]:acc,'Intro');});
 new IntersectionObserver(es=>{vis=es[0].isIntersecting;if(vis&&want&&view==='home')v.play().catch(()=>{});else v.pause();},{threshold:.35}).observe(v);
 RM.addEventListener&&RM.addEventListener('change',()=>{if(RM.matches){want=false;v.pause();}});}
initBlocks();updWallet();
GRAD.app={coins,W,C,LIVE,CFG,st,buyQuote,sellQuote,toast,updWallet,renderRoute,refresh,renderCoin,renderCurvePanel,renderAct,renderHome,renderBoard,renderDial,renderTrades,renderQuick,celebrate,fillDial,runTracker,short,big,fmt,pfmt,needWallet,runeHTML,strSeed,HUES,byId,initBlocks,renderBlocks,
  get cur(){return cur},get view(){return view},get height(){return height},get chart(){return chart},
  setReserve:a=>{RESERVE=a;$$('.resAddr').forEach(x=>x.textContent=a);},
  setHeight:h=>{if(!h||h===height)return;const first=height===HEIGHT0;height=h;$$('.hgt').forEach(x=>x.textContent=fmt(h,0));if(first)initBlocks();else{blocksData.unshift({h,fill:.55+rnd()*.45,etch:null});blocksData.length=8;}if(view==='home')renderBlocks(!first&&!RM.matches);$('#minLenDoc').textContent=minRuneLen(h);},
  setSlot:sl=>{slot=sl;const s=$('#slotN');if(s)s.textContent=fmt(sl,0);}};
GRAD.boot=()=>{renderRoute();if(LIVE&&GRAD.live)GRAD.live.start();};
}
</script>
