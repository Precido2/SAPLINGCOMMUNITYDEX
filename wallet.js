// Non-custodial wallet connection (Phantom, Solflare), balances, holdings and on-chain history.
// Keys never touch this app: transactions are built by Jupiter and signed inside the wallet.
(() => {
"use strict";
const D = window.DEX, { $, esc, short } = D;
const W = D.wallet = { provider: null, pub: null, name: null, sol: null };
const PROGS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const enc = encodeURIComponent, here = () => location.href.split("#")[0];
const LIST = [
  { id: "phantom", name: "Phantom", icon: "icons/phantom.svg", get: () => window.phantom?.solana?.isPhantom ? window.phantom.solana : null, install: "https://phantom.app/download", deep: u => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { id: "solflare", name: "Solflare", icon: "icons/solflare.svg", get: () => window.solflare?.isSolflare ? window.solflare : null, install: "https://solflare.com/download", deep: u => `https://solflare.com/ul/v1/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { id: "backpack", name: "Backpack", icon: "icons/backpack.png", get: () => window.backpack?.isBackpack ? window.backpack : null, install: "https://backpack.app/download", deep: u => `https://backpack.app/ul/v1/browse/${enc(u)}?ref=${enc(location.origin)}` },
  { id: "coinbase", name: "Coinbase Wallet", icon: "icons/coinbase.svg", get: () => window.coinbaseSolana || null, install: "https://www.coinbase.com/wallet/downloads", deep: u => `https://go.cb-w.com/dapp?cb_url=${enc(u)}` },
  { id: "trust", name: "Trust Wallet", icon: "icons/trust.svg", get: () => window.trustwallet?.solana || window.trustWallet?.solana || null, install: "https://trustwallet.com/download", deep: u => `https://link.trustwallet.com/open_url?coin_id=501&url=${enc(u)}` },
  { id: "bitget", name: "Bitget Wallet", icon: "icons/bitget.svg", get: () => window.bitkeep?.solana || window.bitget?.solana || null, install: "https://web3.bitget.com/en/wallet-download" },
  { id: "brave", name: "Brave Wallet", icon: "icons/brave.svg", get: () => window.braveSolana?.isBraveWallet ? window.braveSolana : null, install: "https://brave.com/wallet/" },
  { id: "glow", name: "Glow", icon: "icons/glow.png", get: () => window.glow?.solana || null, install: "https://glow.app/download" },
  { id: "exodus", name: "Exodus", icon: "icons/exodus.svg", get: () => window.exodus?.solana || null, install: "https://www.exodus.com/download/" },
  { id: "nightly", name: "Nightly", icon: "icons/nightly.svg", get: () => window.nightly?.solana || null, install: "https://nightly.app/download" },
  { id: "coin98", name: "Coin98", icon: "icons/coin98.svg", get: () => window.coin98?.sol || null, install: "https://coin98.com/wallet" }
];
const detect = w => { try { const p = w.get(); return p && typeof p.connect === "function" ? p : null; } catch { return null; } };
W.list = () => LIST.map(w => ({ ...w, p: detect(w) }));
const byId = id => LIST.find(w => w.id === id);
const bound = new WeakSet();
const rejected = e => e?.code === 4001 || /reject|denied|declin|cancel|closed/i.test(String(e?.message || e));
W.rejected = rejected;
const isTouch = () => matchMedia("(pointer:coarse)").matches || /Android|iPhone|iPad/i.test(navigator.userAgent);

function bind(p) {
  if (bound.has(p)) return; bound.add(p);
  p.on?.("accountChanged", pk => { if (pk) { W.pub = pk.toString(); W.sol = null; W.refresh(); } else drop(); });
  p.on?.("disconnect", drop);
}
function drop() { W.provider = W.pub = W.name = W.id = W.sol = null; D.emit("wallet"); }
W.refresh = async () => { if (!W.pub) return; try { W.sol = (await D.rpc("getBalance", [W.pub])).value / 1e9; } catch { W.sol = null; } D.emit("wallet"); };
W.connect = async (w, quiet) => {
  const p = w.p || detect(w); if (!p) return false;
  try {
    const r = await p.connect(); bind(p);
    const pk = r?.publicKey || p.publicKey; if (!pk) throw new Error("The wallet didn't return an address.");
    W.provider = p; W.name = w.name; W.id = w.id; W.pub = String(pk);
    try { localStorage.setItem("dex.wallet", w.id); } catch {}
    D.emit("wallet"); W.refresh(); if (!quiet) D.toast(`${w.name} connected`, { type: "success", ttl: 2200 }); return true;
  } catch (e) { W.lastError = rejected(e) ? "Connection cancelled." : "Couldn't connect: " + (e?.message || e); return false; }
};
W.disconnect = async () => { try { await W.provider?.disconnect?.(); } catch {} try { localStorage.removeItem("dex.wallet"); } catch {} drop(); };
W.onlyIfTrusted = async () => { // reconnect silently if the user approved this site before
  let saved = null; try { saved = localStorage.getItem("dex.wallet"); } catch {}
  const w = byId(saved), p = w && detect(w); if (!p) return;
  try { const r = await p.connect({ onlyIfTrusted: true }); bind(p); W.provider = p; W.name = w.name; W.id = w.id; W.pub = String(r?.publicKey || p.publicKey); D.emit("wallet"); W.refresh(); } catch {}
};
// Sign and send. Wallets without signAndSendTransaction sign locally and the app submits the signed transaction.
W.submit = async tx => {
  const p = W.provider; if (!p) throw new Error("Wallet not connected");
  if (typeof p.signAndSendTransaction === "function") { const r = await p.signAndSendTransaction(tx); const sig = typeof r === "string" ? r : r?.signature; if (!sig) throw new Error("The wallet didn't return a signature."); return sig; }
  if (typeof p.signTransaction === "function") {
    const signed = await p.signTransaction(tx), bytes = signed.serialize(); let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return D.rpc("sendTransaction", [btoa(bin), { encoding: "base64", skipPreflight: false, maxRetries: 3 }]);
  }
  throw new Error("This wallet can't sign transactions here. Try Phantom or Solflare.");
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

// ---- header button, connect picker and account menu ----
const $m = () => $("#wmenu");
const icon = w => `<img src="${esc(w.icon)}" alt="" width="40" height="40" loading="lazy" decoding="async">`;
function draw() {
  const b = $("#wallet"); if (!b) return; const w = byId(W.id);
  b.classList.toggle("on", !!W.pub);
  b.innerHTML = W.pub
    ? `${w ? `<img class="wi" src="${esc(w.icon)}" alt="" width="20" height="20">` : ""}<span class="wa">${esc(short(W.pub))}</span>${W.sol != null ? `<span class="wb">${W.sol.toFixed(2)} SOL</span>` : ""}`
    : `<svg class="wi" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7H5a2 2 0 0 1 0-4h13v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16.5" cy="14" r="1.2"/></svg><span class="wl">Connect wallet</span><span class="ws">Connect</span>`;
}
function closeMenu() { const m = $m(); if (m) m.hidden = true; $("#wallet")?.setAttribute("aria-expanded", "false"); }
let pick = null, lastFocus = null;
function closePicker() { pick?.remove(); pick = null; document.removeEventListener("keydown", onKey); lastFocus?.focus?.(); }
const onKey = e => { if (e.key === "Escape") closePicker(); };
function row(w) {
  const st = W.busyId === w.id, last = (() => { try { return localStorage.getItem("dex.wallet"); } catch { return null; } })();
  if (w.p) return `<button class="wrow" data-wid="${w.id}" ${W.busyId ? "disabled" : ""}>${icon(w)}<span class="wn"><b>${esc(w.name)}</b>${last === w.id ? "<small>Last used</small>" : "<small>Browser wallet</small>"}</span>${st ? `<span class="spin sm"></span>` : `<span class="wpill ok">Detected</span>`}</button>`;
  const touch = isTouch(), href = touch && w.deep ? w.deep(here()) : w.install;
  return `<a class="wrow" href="${esc(D.safeUrl(href))}" ${touch && w.deep ? "" : 'target="_blank" rel="noopener noreferrer"'}>${icon(w)}<span class="wn"><b>${esc(w.name)}</b><small>${touch && w.deep ? "Open this site in the app" : "Not installed"}</small></span><span class="wpill">${touch && w.deep ? "Open app" : "Install"}</span></a>`;
}
function drawPicker() {
  if (!pick) return; const all = W.list(), det = all.filter(w => w.p), rest = all.filter(w => !w.p);
  pick.querySelector(".wp-list").innerHTML = (det.length ? `<div class="wp-lbl">Detected on this device</div>${det.map(row).join("")}` : `<div class="note">No wallet found in this browser. Install one below${isTouch() ? ", or open this site inside a wallet app" : ""}, then come back.</div>`)
    + (rest.length ? `<div class="wp-lbl">${det.length ? "More wallets" : "Popular wallets"}</div>${rest.map(row).join("")}` : "");
  pick.querySelector("#wpm").textContent = W.lastError || "";
}
W.openPicker = () => {
  if (pick) return; lastFocus = document.activeElement; W.lastError = ""; W.busyId = null; closeMenu();
  pick = document.createElement("div"); pick.className = "modal-back";
  pick.innerHTML = `<div class="modal wpick" role="dialog" aria-modal="true" aria-labelledby="wpt"><div class="wp-head"><div><h3 id="wpt">Connect a wallet</h3><p>Pick a wallet to continue. You approve every transaction yourself, and this site never sees your keys.</p></div><button class="icon-btn" data-wx="close" aria-label="Close">×</button></div><div class="wp-list"></div><p class="wp-msg err" id="wpm" role="alert"></p><p class="wp-foot">Never share your seed phrase. No site or support agent needs it.</p></div>`;
  document.body.append(pick); document.addEventListener("keydown", onKey); drawPicker(); pick.querySelector("[data-wid],.wrow,[data-wx]")?.focus();
  pick.addEventListener("click", async e => {
    if (e.target === pick || e.target.closest("[data-wx]")) return closePicker();
    const b = e.target.closest("[data-wid]"); if (!b || W.busyId) return;
    const w = W.list().find(x => x.id === b.dataset.wid); if (!w) return;
    W.busyId = w.id; W.lastError = ""; drawPicker(); const ok = await W.connect(w); W.busyId = null; ok ? closePicker() : drawPicker();
  });
};
// Opens the picker when disconnected, the account menu when connected.
W.openMenu = () => {
  if (!W.pub) return W.openPicker();
  const m = $m(); if (!m) return; if (!m.hidden) return closeMenu();
  const w = byId(W.id); m.hidden = false; $("#wallet")?.setAttribute("aria-expanded", "true");
  m.innerHTML = `<div class="wm-card">${w ? `<img src="${esc(w.icon)}" alt="" width="36" height="36">` : ""}<div><b>${esc(W.name || "Wallet")}</b><code>${esc(short(W.pub, 6, 6))}</code></div></div><div class="wm-bal"><span>Balance</span><b>${W.sol != null ? W.sol.toFixed(4) + " SOL" : "–"}</b></div>
    <button data-wa="copy">Copy address</button><a href="#/portfolio" data-wa="go">Portfolio</a><a href="#/transactions" data-wa="go">Transactions</a><a href="${esc(D.ex.acct(W.pub))}" target="_blank" rel="noopener noreferrer">View on explorer</a><button data-wa="switch">Switch wallet</button><button data-wa="out" class="dg">Disconnect</button>`;
};
document.addEventListener("click", e => {
  if (e.target.closest("#wallet")) return W.openMenu();
  const b = e.target.closest("#wmenu [data-wa]");
  if (b?.dataset.wa === "out") { W.disconnect(); closeMenu(); }
  else if (b?.dataset.wa === "switch") { W.disconnect().then(W.openPicker); closeMenu(); }
  else if (b?.dataset.wa === "copy") { D.copy(W.pub, "Address copied"); closeMenu(); }
  else if (b || e.target.closest("#wmenu a")) closeMenu();
  else if (!e.target.closest("#wmenu")) closeMenu();
});
D.on("wallet", draw);
window.addEventListener("load", () => { draw(); W.onlyIfTrusted(); });
})();
