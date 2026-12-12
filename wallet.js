// Non-custodial wallet connection (Phantom, Solflare), balances, holdings and on-chain history.
// Keys never touch this app: transactions are built by Jupiter and signed inside the wallet.
(() => {
"use strict";
const D = window.DEX, { $, esc, short } = D;
const W = D.wallet = { provider: null, pub: null, name: null, sol: null };
const PROGS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const WALLETS = () => [
  { name: "Phantom", p: window.phantom?.solana?.isPhantom ? window.phantom.solana : null, url: "https://phantom.app/download" },
  { name: "Solflare", p: window.solflare?.isSolflare ? window.solflare : null, url: "https://solflare.com/download" }];
const bound = new WeakSet();
const rejected = e => e?.code === 4001 || /reject|denied|declin|cancel/i.test(String(e?.message || e));
W.rejected = rejected;

function bind(p) {
  if (bound.has(p)) return; bound.add(p);
  p.on?.("accountChanged", pk => { if (pk) { W.pub = pk.toString(); W.sol = null; W.refresh(); } else drop(); });
  p.on?.("disconnect", drop);
}
function drop() { W.provider = W.pub = W.name = W.sol = null; D.emit("wallet"); }
W.refresh = async () => { if (!W.pub) return; try { W.sol = (await D.rpc("getBalance", [W.pub])).value / 1e9; } catch { W.sol = null; } D.emit("wallet"); };
W.connect = async w => {
  try {
    const r = await w.p.connect(); bind(w.p);
    W.provider = w.p; W.name = w.name; W.pub = String(r?.publicKey || w.p.publicKey);
    try { localStorage.setItem("dex.wallet", w.name); } catch {}
    D.emit("wallet"); W.refresh(); D.toast(`${w.name} connected`, { type: "success", ttl: 2200 }); return true;
  } catch (e) { D.toast(rejected(e) ? "Connection cancelled." : "Couldn't connect: " + (e?.message || e), { type: rejected(e) ? "info" : "error" }); return false; }
};
W.disconnect = async () => { try { await W.provider?.disconnect(); } catch {} try { localStorage.removeItem("dex.wallet"); } catch {} drop(); };
W.list = WALLETS;
W.onlyIfTrusted = async () => { // reconnect silently if the user approved this site before
  let saved = null; try { saved = localStorage.getItem("dex.wallet"); } catch {}
  const w = WALLETS().find(x => x.name === saved && x.p); if (!w) return;
  try { const r = await w.p.connect({ onlyIfTrusted: true }); bind(w.p); W.provider = w.p; W.name = w.name; W.pub = r.publicKey.toString(); D.emit("wallet"); W.refresh(); } catch {}
};

// ---- balances ----
W.tokenAccounts = async () => {
  const rs = await Promise.all(PROGS.map((p, i) => D.rpc("getTokenAccountsByOwner", [W.pub, { programId: p }, { encoding: "jsonParsed" }]).catch(e => { if (i === 0) throw e; return { value: [] }; })));
  const by = new Map();
  rs.flatMap(r => r.value).forEach(a => { const i = a.account.data.parsed.info, ta = i.tokenAmount, ui = Number(ta.uiAmountString ?? ta.uiAmount);
    if (!(ui > 0)) return; const h = by.get(i.mint) || { mint: i.mint, ui: 0, decimals: ta.decimals }; h.ui += ui; by.set(i.mint, h); });
  return [...by.values()];
};
// Raw balance of one mint (BigInt) plus how many token accounts the wallet has for it.
W.tokenBalance = async mint => {
  const r = await D.rpc("getTokenAccountsByOwner", [W.pub, { mint }, { encoding: "jsonParsed" }]);
  return { raw: r.value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n), accounts: r.value.length };
};

// ---- portfolio: real balances priced by Jupiter, falling back to DexScreener. No cost-basis or PnL is invented. ----
W.portfolio = async () => {
  const [solBal, holds, solUsd] = await Promise.all([D.rpc("getBalance", [W.pub]), W.tokenAccounts(), D.solUsd()]);
  const sol = solBal.value / 1e9, all = holds.slice(0, 200);
  const jp = await D.jupPrices(all.map(h => h.mint));
  const missing = all.filter(h => !jp.has(h.mint)).map(h => h.mint);
  const dp = missing.length ? await D.pools(missing.slice(0, 90)) : new Map();
  const rows = all.map(h => {
    const c = D.coin(h.mint), j = jp.get(h.mint), d = dp.get(h.mint);
    const priceUsd = j?.usd ?? d?.priceUsd ?? null, chg = j?.chg ?? d?.chg24 ?? null;
    return { mint: h.mint, amount: h.ui, decimals: h.decimals, sap: c, name: c?.name || d?.name || short(h.mint), symbol: c?.symbol || d?.symbol || "", imageUrl: c?.imageUrl || d?.info?.imageUrl || "", priceUsd, chg, value: priceUsd != null ? priceUsd * h.ui : null };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const solRow = { mint: D.SOL, amount: sol, name: "Solana", symbol: "SOL", priceUsd: solUsd, value: solUsd != null ? sol * solUsd : null, chg: null, native: true };
  const priced = rows.filter(r => r.value != null), total = priced.reduce((s, r) => s + r.value, 0) + (solRow.value || 0);
  return { sol, solUsd, solRow, rows, total, unpriced: rows.length - priced.length, truncated: holds.length > 200 };
};

// ---- on-chain history ----
W.signatures = before => D.rpc("getSignaturesForAddress", [W.pub, before ? { limit: 20, before } : { limit: 20 }]);
W.txDetail = async sig => {
  const t = await D.rpc("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
  if (!t) throw new Error("Transaction not found on this RPC");
  const keys = t.transaction.message.accountKeys.map(k => k.pubkey || k), i = keys.indexOf(W.pub), m = t.meta || {};
  const by = new Map(), add = (list, sgn) => (list || []).filter(b => b.owner === W.pub).forEach(b => by.set(b.mint, (by.get(b.mint) || 0) + sgn * Number(b.uiTokenAmount.uiAmountString ?? b.uiTokenAmount.uiAmount ?? 0)));
  add(m.postTokenBalances, 1); add(m.preTokenBalances, -1);
  return { fee: (m.fee || 0) / 1e9, err: m.err, sol: i >= 0 ? (m.postBalances[i] - m.preBalances[i]) / 1e9 : null, tokens: [...by.entries()].filter(([, v]) => Math.abs(v) > 0).map(([mint, d]) => ({ mint, d })) };
};

// ---- header button + connect menu ----
const menu = () => $("#wmenu");
function draw() {
  const b = $("#wallet"); if (!b) return;
  b.textContent = W.pub ? short(W.pub) + (W.sol != null ? " · " + W.sol.toFixed(3) + " SOL" : "") : "Connect wallet";
  b.classList.toggle("on", !!W.pub);
}
function closeMenu() { const m = menu(); if (m) m.hidden = true; $("#wallet")?.setAttribute("aria-expanded", "false"); }
W.openMenu = () => {
  const m = menu(); if (!m) return;
  if (!m.hidden) return closeMenu();
  m.hidden = false; $("#wallet")?.setAttribute("aria-expanded", "true");
  if (W.pub) { m.innerHTML = `<div class="wm-id"><span>${esc(W.name)}</span><code>${esc(short(W.pub, 6, 6))}</code></div><button data-wa="copy">Copy address</button><a href="#/portfolio" data-wa="go">Portfolio</a><a href="${esc(D.ex.acct(W.pub))}" target="_blank" rel="noopener noreferrer">View on explorer</a><button data-wa="out">Disconnect</button>`; return; }
  m.innerHTML = WALLETS().map((w, i) => w.p ? `<button data-w="${i}">Connect ${esc(w.name)}</button>` : `<a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Get ${esc(w.name)}</a>`).join("");
};
document.addEventListener("click", e => {
  if (e.target.closest("#wallet")) return W.openMenu();
  const b = e.target.closest("#wmenu [data-w],#wmenu [data-wa]");
  if (b?.dataset.w) { W.connect(WALLETS()[b.dataset.w]).then(closeMenu); }
  else if (b?.dataset.wa === "out") { W.disconnect(); closeMenu(); }
  else if (b?.dataset.wa === "copy") { D.copy(W.pub, "Address copied"); closeMenu(); }
  else if (b) closeMenu();
  else if (!e.target.closest("#wmenu")) closeMenu();
});
D.on("wallet", draw);
window.addEventListener("load", () => { draw(); W.onlyIfTrusted(); });
})();
