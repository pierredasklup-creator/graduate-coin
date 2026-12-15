// Browser end-to-end test of the website in live mode.
//
// Runs in CI after the worker integration test, against the same local chains:
// solana-test-validator (program deployed by the worker), Bitcoin regtest, ord,
// and `graduate-worker run`. A test wallet is injected as `window.phantom.solana`
// and signs with a throwaway keypair; everything else is the real site talking
// to the real RPC and the real worker API.
//
// Flow: board -> connect -> launch -> buy -> sell -> buy to graduation ->
//       worker etches -> redeem to a regtest Taproot address -> lock back -> proof of reserve.
//
// Env: PROGRAM_ID (required), SOLANA_RPC_URL, WORKER_API, ITEST_DATA, ORD_SERVER_URL,
//      BITCOIN_RPC_USER / BITCOIN_RPC_PASSWORD, OUT (report dir).

import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const env = (k, d) => process.env[k] || d;
const RPC = env('SOLANA_RPC_URL', 'http://127.0.0.1:8899');
const API = env('WORKER_API', 'http://127.0.0.1:8787');
const PROGRAM_ID = env('PROGRAM_ID');
const OUT = path.resolve(env('OUT', 'e2e-report/site'));
const RUNE = 'BROWSER•MOTH•LAUNCH•TEST';
const TICKER = 'BMOTH';
fs.mkdirSync(OUT, { recursive: true });
if (!PROGRAM_ID) throw new Error('PROGRAM_ID is required');

// ---- a throwaway ed25519 keypair (Solana format: 32-byte seed + 32-byte public key) ----
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = bytes => { let n = BigInt('0x' + Buffer.from(bytes).toString('hex')), s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const x of bytes) { if (x) break; s = '1' + s; } return s; };
const jwk = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
const seed = Buffer.from(jwk.d, 'base64url'), pub = Buffer.from(jwk.x, 'base64url');
const user = { secretKey: Uint8Array.from([...seed, ...pub]), address: b58(pub) };
const rpc = async (method, params) => {
  const r = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (r.error) throw new Error(method + ': ' + JSON.stringify(r.error));
  return r.result;
};

// ---- bitcoin / ord helpers ----
const cli = (...a) => execFileSync('bitcoin-cli', ['-regtest', `-rpcuser=${env('BITCOIN_RPC_USER', 'graduate')}`, `-rpcpassword=${env('BITCOIN_RPC_PASSWORD', 'graduate')}`, ...a]).toString().trim();
const ordUser = (...a) => {
  for (let i = 0; ; i++) {
    try {
      return JSON.parse(execFileSync('ord', ['--chain=regtest', '--bitcoin-rpc-url=http://127.0.0.1:18443',
        `--bitcoin-rpc-username=${env('BITCOIN_RPC_USER', 'graduate')}`, `--bitcoin-rpc-password=${env('BITCOIN_RPC_PASSWORD', 'graduate')}`,
        `--data-dir=${env('ITEST_DATA', './itest-data')}`, 'wallet', '--server-url', env('ORD_SERVER_URL', 'http://127.0.0.1:8080'), '--name', 'user', ...a],
        { stdio: ['ignore', 'pipe', 'pipe'] }).toString());
    } catch (e) {
      const msg = String(e.stderr || e.message);
      if (i < 20 && /blocks behind|failed to synchronize/.test(msg)) { execFileSync('sleep', ['2']); continue; }
      throw new Error('ord wallet ' + a.join(' ') + ': ' + msg.trim());
    }
  }
};
const runeBalance = () => {
  const runes = ordUser('balance').runes || {};
  const k = Object.keys(runes).find(r => r.replace(/•/g, '') === RUNE.replace(/•/g, ''));
  if (!k) return 0n;
  const v = typeof runes[k] === 'object' && runes[k] !== null ? String(runes[k].amount ?? '0') : String(runes[k]);
  const [w, f = ''] = v.replace(/"/g, '').split('.');
  return BigInt(w || '0') * 1_000_000n + BigInt((f + '000000').slice(0, 6));
};

// ---- static server with a live-mode config ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.json': 'application/json' };
const config = `window.GRADUATE_CONFIG=${JSON.stringify({ network: 'localnet', rpc: RPC, programId: PROGRAM_ID, api: API, gradSol: 2 })};`;
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (u === '/config.js') { r.setHeader('content-type', 'text/javascript'); return r.end(config); }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(r);
});
await new Promise(res => server.listen(8090, '127.0.0.1', res));
const SITE = 'http://127.0.0.1:8090/index.html';

// ---- report ----
const checks = [], notes = [];
const note = s => { console.log(s); notes.push(s); };
const check = (name, ok, detail = '') => { console.log(`[check] ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); checks.push({ name, ok, detail }); };
const writeReport = () => {
  const pass = checks.filter(c => c.ok).length;
  const md = [`# Website live-mode e2e: ${pass}/${checks.length} checks passed`, '',
    'The real site (index.html) in live mode, in headless Chromium, against a local Solana validator, Bitcoin regtest, ord and the worker. A test wallet signs with a throwaway keypair.', '',
    '| | Check | Detail |', '|---|---|---|', ...checks.map(c => `| ${c.ok ? 'PASS' : 'FAIL'} | ${c.name} | ${String(c.detail).replace(/\|/g, '/')} |`), '',
    '## Log', '', '```', ...notes, '```', '', 'Screenshots are in the `site` folder next to this report.'].join('\n');
  fs.writeFileSync(path.join(OUT, '..', 'SITE.md'), md);
};

// ---- keep mining so etchings and deposits confirm ----
let mining = true;
const miner = (() => { try { return cli('-rpcwallet=itest-miner', 'getnewaddress'); } catch { cli('createwallet', 'site-miner'); return cli('-rpcwallet=site-miner', 'getnewaddress'); } })();
// mine a block every 3 s, but only once ord has indexed the current tip: on a slow runner,
// mining faster than ord indexes leaves the worker waiting for sync indefinitely
const ordHeight = async () => { try { return Number(await (await fetch(env('ORD_SERVER_URL', 'http://127.0.0.1:8080') + '/blockheight')).text()); } catch { return -1; } };
const mineLoop = async () => { while (mining) { try { if ((await ordHeight()) >= Number(cli('getblockcount'))) cli('generatetoaddress', '1', miner); } catch {} await new Promise(r => setTimeout(r, 3000)); } };
mineLoop();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let shot = 0;
const snap = async name => { await page.screenshot({ path: path.join(OUT, `${String(++shot).padStart(2, '0')}-${name}.png`) }); };
const toastSeen = async (re, timeout = 90000) => {
  await page.waitForFunction(src => [...document.querySelectorAll('.toast')].some(t => new RegExp(src).test(t.textContent)), re.source, { timeout });
};
const step = async (name, fn) => {
  try { await fn(); } catch (e) { check(name, false, e.message.split('\n')[0]); await snap('fail-' + name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}); throw e; }
};

let failed = false;
try {
  // fund the test wallet
  await rpc('requestAirdrop', [user.address, 20e9]);
  for (let i = 0; i < 60 && (await rpc('getBalance', [user.address, { commitment: 'confirmed' }])).value < 20e9; i++) await new Promise(r => setTimeout(r, 1000));
  note(`Test wallet ${user.address} funded with 20 SOL`);

  await page.addInitScript(sk => {
    const S = Uint8Array.from(sk);
    window.phantom = { solana: {
      isPhantom: true, publicKey: null, _kp: null,
      async connect() { this._kp = window.solanaWeb3.Keypair.fromSecretKey(S); this.publicKey = this._kp.publicKey; return { publicKey: this.publicKey }; },
      async signTransaction(tx) { tx.partialSign(this._kp); return tx; },
      on() {}, async disconnect() {},
    } };
  }, Array.from(user.secretKey));

  await step('Board lists curves read from the validator', async () => {
    await page.goto(SITE + '#board');
    await page.waitForSelector('#boardGrid .card', { timeout: 60000 });
    const n = await page.locator('#boardGrid .card').count();
    const pill = await page.locator('#netPill').textContent();
    await snap('board');
    check('Board lists curves read from the validator', n >= 1, `${n} coin(s) · ${pill}`);
  });

  await step('Wallet connects and shows the on-chain balance', async () => {
    await page.click('#walletBtn');
    await page.click('#wlist button[data-w="Phantom"]');
    await page.waitForFunction(() => /SOL/.test(document.querySelector('#walletBtn').textContent), null, { timeout: 30000 });
    const t = await page.locator('#walletBtn').textContent();
    check('Wallet connects and shows the on-chain balance', /20\.00 SOL/.test(t), t);
  });

  let mint = '';
  await step('Launch from the form creates a curve on-chain', async () => {
    await page.goto(SITE + '#launch');
    await page.fill('#fName', 'Browser Moth');
    await page.fill('#fTicker', TICKER);
    await page.fill('#fRune', RUNE);
    await page.fill('#fSupply', '1000000000');
    await page.locator('#fSupply').blur();
    await page.click('#launchForm button[type=submit]');
    await page.waitForSelector('#doLaunch', { timeout: 10000 });
    await snap('launch-ready');
    await page.click('#doLaunch');
    await page.waitForFunction(() => location.hash.startsWith('#coin-'), null, { timeout: 90000 });
    mint = (await page.evaluate(() => location.hash)).slice(6);
    await page.waitForSelector('#curvePanel h2', { timeout: 30000 });
    const title = await page.locator('#coinRoot h1').textContent();
    check('Launch from the form creates a curve on-chain', /Browser Moth/.test(title), `mint ${mint}`);
    await snap('coin-new');
  });

  await step('Buy 0.5 SOL through the curve', async () => {
    await page.fill('#amt', '0.5');
    await page.click('#tf button[type=submit]');
    await toastSeen(/^Bought /);
    await page.waitForSelector('#trBody td.up', { timeout: 30000 });
    const bal = await page.evaluate(() => GRAD.app.W.bal[location.hash.slice(6)] || 0);
    check('Buy 0.5 SOL through the curve', bal > 0, `${Math.round(bal).toLocaleString()} ${TICKER} in the wallet`);
  });

  await step('Sell half back', async () => {
    await page.click('#tab-sell');
    await page.click('#tp .chips button[data-v="50%"]');
    await page.click('#tf button[type=submit]');
    await toastSeen(/^Sold for /);
    await page.waitForSelector('#trBody td.dn', { timeout: 30000 });
    const rows = await page.locator('#trBody tr').count();
    check('Sell half back', rows >= 2, `${rows} trades in the history (parsed from program logs)`);
    await snap('traded');
  });

  await step('Buy that fills the curve graduates it', async () => {
    await page.click('#tab-buy');
    await page.evaluate(() => { window.__cel = []; const A = GRAD.app, orig = A.celebrate; A.celebrate = c => { window.__cel.push(c.id); try { return orig(c); } catch (e) { window.__cel.push('threw: ' + e.message); throw e; } };
      window.__errs = []; addEventListener('unhandledrejection', e => window.__errs.push(String(e.reason && e.reason.stack || e.reason))); });
    await page.fill('#amt', '3');
    await page.click('#tf button[type=submit]');
    try { await page.waitForSelector('.celebrate', { timeout: 90000 }); }
    catch (e) {
      const d = await page.evaluate(() => { const c = GRAD.app.cur, id = location.hash.slice(6); return { cel: window.__cel, errs: window.__errs, terr: (document.querySelector('#terr') || {}).textContent,
        cur: c && { id: c.id === id, graduated: c.graduated, wasOpen: c.wasOpen, celebrated: c.celebrated, etched: c.etched }, dupes: GRAD.app.coins.filter(x => x.id === id).length, sameObj: GRAD.app.byId(id) === c, view: GRAD.app.view }; });
      note('Diagnostics: ' + JSON.stringify(d));
      throw e;
    }
    await snap('graduated');
    await page.click('#celClose');
    const txt = await page.locator('#curvePanel').innerText();
    check('Buy that fills the curve graduates it', /Graduated to Bitcoin/.test(txt), '2 / 2 SOL, curve frozen');
  });

  await step('Worker etches the Rune; the site shows the reveal tx', async () => {
    await page.waitForFunction(() => { const c = GRAD.app.cur; return c && c.etched; }, null, { timeout: 900000, polling: 3000 });
    const tx = await page.evaluate(() => GRAD.app.cur.etchTx);
    await page.waitForTimeout(1000);
    check('Worker etches the Rune; the site shows the reveal tx', /^[0-9a-f]{64}$/.test(tx), `reveal ${tx}`);
    await snap('etched');
  });

  const redeemAmount = 1_000_000;
  await step('Redeem to a regtest Taproot address settles on both chains', async () => {
    const addr = ordUser('receive').addresses[0];
    note(`Redeem destination (ord wallet "user"): ${addr}`);
    const before = runeBalance();
    await page.click('#tab-redeem');
    await page.fill('#ramt', String(redeemAmount));
    await page.fill('#raddr', addr);
    await page.click('#rf button[type=submit]');
    await page.waitForFunction(() => { const l = [...document.querySelectorAll('#rtrack li')]; return l.length === 4 && l.every(x => x.className === 'done'); }, null, { timeout: 600000, polling: 2000 });
    await snap('redeemed');
    let got = 0n;
    for (let i = 0; i < 40 && got - before < BigInt(redeemAmount) * 1_000_000n; i++) { got = runeBalance(); await new Promise(r => setTimeout(r, 3000)); }
    check('Redeem to a regtest Taproot address settles on both chains', got - before === BigInt(redeemAmount) * 1_000_000n, `ord wallet received ${((got - before) / 1_000_000n).toLocaleString()} ${RUNE}`);
  });

  await step('Lock: deposit address from the worker; SPL minted after confirmations', async () => {
    await page.click('#tab-lock');
    await page.waitForSelector('#depBox button[data-copy]', { timeout: 60000 });
    const dep = await page.locator('#depBox code').textContent();
    const balBefore = await page.evaluate(() => GRAD.app.W.bal[location.hash.slice(6)] || 0);
    const sent = ordUser('send', '--fee-rate', '1', dep, `500000:${RUNE}`);
    note(`Sent 500,000 ${RUNE} to ${dep}: ${sent.txid}`);
    await page.waitForFunction(() => [...document.querySelectorAll('#depRows td')].some(t => t.textContent.trim() === 'minted'), null, { timeout: 600000, polling: 2000 });
    await page.waitForFunction(b => (GRAD.app.W.bal[location.hash.slice(6)] || 0) > b, balBefore, { timeout: 60000 });
    const balAfter = await page.evaluate(() => GRAD.app.W.bal[location.hash.slice(6)] || 0);
    await snap('locked');
    check('Lock: deposit address from the worker; SPL minted after confirmations', Math.round(balAfter - balBefore) === 500000, `+${Math.round(balAfter - balBefore).toLocaleString()} ${TICKER} SPL`);
  });

  await step('Proof of reserve on the home page shows the new Rune as fully backed', async () => {
    await page.goto(SITE + '#home');
    const want = RUNE.replace(/•/g, '');
    await page.waitForFunction(w => [...document.querySelectorAll('#proofRows tr')].some(r => r.textContent.replace(/•/g, '').includes(w) && /equal/.test(r.textContent)), want, { timeout: 120000, polling: 2000 });
    await page.locator('#proofRows').scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await snap('proof');
    const row = (await page.locator('#proofRows tr', { hasText: 'BROWSER' }).innerText()).replace(/\s+/g, ' ');
    check('Proof of reserve on the home page shows the new Rune as fully backed', /equal/.test(row), row);
  });
} catch (e) {
  failed = true;
  note('Stopped: ' + e.message.split('\n')[0]);
} finally {
  mining = false;
  check('No script errors in the page', errors.length === 0, errors.slice(0, 3).join(' / ') || 'none');
  writeReport();
  await browser.close();
  server.close();
}
const ok = !failed && checks.every(c => c.ok);
console.log(ok ? 'SITE E2E PASSED' : 'SITE E2E FAILED');
process.exit(ok ? 0 : 1);
