// Jupiter-routed buy/sell panel. Non-custodial: Jupiter builds the transaction, the wallet signs and sends it.
// Sapling launchpad / bonding-curve trading stays on Sapling's terminal; this panel never invents a pool or route.
(() => {
"use strict";
const D = window.DEX, CFG = D.cfg, W = D.wallet, { esc, short } = D, SOL = D.SOL;
const T = window.Trade = { coin: null, _off: null };
const RESERVE = 0.005; // SOL kept back for network fees and token-account rent
const fromRaw = (r, d, p = 4) => { const n = Number(r) / 10 ** d; return n.toLocaleString(undefined, { maximumFractionDigits: n < 1 ? Math.max(p, 6) : p }); };
const toRaw = (s, d) => { s = String(s).trim(); if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return 0n; const [i, f = ""] = s.split("."); return BigInt(i || "0") * 10n ** BigInt(d) + BigInt((f + "0".repeat(d)).slice(0, d)); };
const rawStr = (r, d) => { const s = r.toString().padStart(d + 1, "0"), ip = s.slice(0, s.length - d), fp = s.slice(s.length - d).replace(/0+$/, ""); return fp ? ip + "." + fp : ip; };
const isNoRoute = m => /route|not tradable|could_not_find|no routes/i.test(m || "");
const chainErr = err => { const s = JSON.stringify(err || ""); if (/6001|Slippage/i.test(s)) return "Price moved past your slippage limit."; if (/InsufficientFunds|"Custom":1\b/.test(s)) return "Not enough balance to cover this swap."; if (/Blockhash/i.test(s)) return "The transaction expired before it was processed."; return "The program rejected the transaction (" + s.slice(0, 80) + ")."; };
const prioParam = s => s.prio === "none" ? 0 : s.prio === "auto" ? "auto" : { priorityLevelWithMaxLamports: { priorityLevel: s.prio, maxLamports: Math.max(1000, Math.round(s.prioCap * 1e9)) } };

D.tokenMeta = mint => D.cached("tok:" + mint, 600000, async () => { const r = await D.rpc("getTokenSupply", [mint]); return { dec: r.value.decimals, supply: Number(r.value.uiAmountString ?? r.value.uiAmount) }; });

// ---- swap log (this app's submissions) ----
const logTx = rec => { const l = D.store.get("txlog", []), i = l.findIndex(x => x.sig === rec.sig); if (i >= 0) l[i] = { ...l[i], ...rec }; else l.unshift(rec); D.store.set("txlog", l.slice(0, 50)); D.emit("txlog"); };
// Poll until the transaction is confirmed, fails, expires or we give up. A flaky RPC never counts as a failure.
async function watchTx(sig, lastValid, onState) {
  const t0 = Date.now(); let n = 0;
  while (Date.now() - t0 < 90000) {
    await new Promise(r => setTimeout(r, 1500)); n++;
    try {
      const v = (await D.rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: false }])).value[0];
      if (v?.err) return { s: "failed", err: v.err };
      if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) return { s: "confirmed", fin: v.confirmationStatus === "finalized" };
      if (lastValid && n % 4 === 0) { const h = await D.rpc("getBlockHeight", []); if (h > lastValid) { const v2 = (await D.rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }])).value[0]; if (!v2) return { s: "expired" }; } }
    } catch {}
    onState?.();
  }
  return { s: "unknown" };
}

T.unmount = () => { if (T._off) { T._off(); T._off = null; } };
T.util = { watchTx, prioParam, chainErr, logTx, RESERVE }; // shared with the ZEC auto-buy engine
// ---- brand marks (simple vector redraws; swap for the official brand-kit files if you prefer exact artwork) ----
let gid = 0;
const LOGO = {
  sol: () => { const id = "sg" + ++gid; return `<svg viewBox="0 0 397.7 311.7" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#9945FF"/><stop offset="1" stop-color="#14F195"/></linearGradient></defs><g fill="url(#${id})"><path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z"/><path d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z"/><path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z"/></g></svg>`; },
  zec: () => `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="16" fill="#F4B728"/><path d="M10 9.5h12v2.6L13.6 20H22v2.5H10v-2.6L18.4 12H10z" fill="#1a1a1a"/><path d="M15 6.5h2v3h-2zM15 22.5h2v3h-2z" fill="#1a1a1a"/></svg>`
};
const chev = `<svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const tip = (txt) => `<button class="tip" type="button" aria-label="${esc(txt)}" data-tip="${esc(txt)}">?</button>`;

// ---- token selector: pick the coin to trade (Sapling coins, recents, or a pasted mint) ----
function openPicker(current) {
  const last = document.activeElement, m = document.createElement("div"); m.className = "modal-back";
  m.innerHTML = `<div class="modal tpick" role="dialog" aria-modal="true" aria-labelledby="tpt"><header class="tp-head"><h3 id="tpt">Select a token</h3><button class="icon-btn" data-x aria-label="Close token selector">×</button></header>
    <label class="tp-search"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="tpq" placeholder="Search name, ticker or paste a mint" autocomplete="off" spellcheck="false" aria-label="Search tokens"></label>
    <div class="tp-pay"><span class="muted">Pay with</span><span class="tchip static sm"><i class="tl">${LOGO.sol()}</i><b>SOL</b><small>Solana</small></span></div>
    <div class="tp-body" id="tpb"></div></div>`;
  document.body.append(m);
  const body = m.querySelector("#tpb"), q = m.querySelector("#tpq"); let held = new Map(), items = [];
  const close = () => { m.remove(); document.removeEventListener("keydown", key); last?.focus?.(); };
  const key = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", key);
  const dest = mint => (location.hash.startsWith("#/trade") ? "#/trade/" : "#/token/") + mint;
  const row = c => { const bal = held.get(c.mint), pr = c.priceUsd != null ? D.price(c.priceUsd) : (c.mc ? D.usd(c.mc) + " MC" : "–");
    return `<a class="tp-row ${c.mint === current ? "on" : ""}" href="${esc(dest(c.mint))}" role="option" aria-selected="${c.mint === current}" data-m="${esc(c.mint)}">${D.avatar(c, "tl")}<span class="mn"><b>${esc(c.name || short(c.mint))}</b><small>$${esc(c.symbol || "")} · Solana</small></span><span class="tp-r"><b>${bal != null ? D.num(bal, 4) : ""}</b><small>${esc(pr)}</small></span>${c.mint === current ? `<svg class="ck" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-label="Selected"><path d="m5 12 5 5 9-10"/></svg>` : ""}</a>`; };
  function draw() {
    const t = q.value.trim(), all = D.market.coins; let html = "";
    if (!t) {
      const rv = D.recent.views().map(D.coin).filter(Boolean).slice(0, 5);
      if (rv.length) html += `<div class="sh">Recently selected</div>` + rv.map(row).join("");
      html += `<div class="sh">Sapling coins</div>` + all.slice().sort((a, b) => b.mc - a.mc).slice(0, 40).map(row).join("");
    } else {
      const hit = all.filter(c => D.ui.matches(c, t)).sort((a, b) => b.mc - a.mc).slice(0, 40); html += hit.map(row).join("");
      if (D.isMint(t) && !D.coin(t)) html += `<a class="tp-row" href="${esc(dest(t))}" data-m="${esc(t)}"><span class="av ph tl" aria-hidden="true">?</span><span class="mn"><b>Open mint address</b><small>${esc(short(t, 8, 8))} · not in Sapling's list, metadata unverified</small></span></a>`;
      if (!hit.length && !D.isMint(t)) html += `<p class="muted pad">${all.length ? "No coins match." : "Loading coins…"}</p>`;
    }
    body.innerHTML = html;
  }
  m.addEventListener("click", e => { if (e.target === m || e.target.closest("[data-x]")) return close(); if (e.target.closest(".tp-row")) setTimeout(close, 0); });
  q.addEventListener("input", draw);
  q.addEventListener("keydown", e => { if (e.key === "Enter") { const a = body.querySelector(".tp-row"); if (a) { location.hash = a.getAttribute("href"); close(); } } else if (e.key === "ArrowDown") { e.preventDefault(); body.querySelector(".tp-row")?.focus(); } });
  body.addEventListener("keydown", e => { const rows = [...body.querySelectorAll(".tp-row")], i = rows.indexOf(document.activeElement); if (e.key === "ArrowDown") { e.preventDefault(); rows[i + 1]?.focus(); } else if (e.key === "ArrowUp") { e.preventDefault(); (rows[i - 1] || q).focus(); } });
  draw(); q.focus();
  if (W.pub) W.tokenAccounts().then(h => { h.forEach(x => held.set(x.mint, x.ui)); if (m.isConnected) draw(); }).catch(() => {});
}

T.mount = function (c, host) {
  T.unmount(); host = host || D.$("#trade"); T.coin = c; if (!host || !c) return;
  const S0 = D.settings.get(), fee = c.fee || 0, $ = s => root.querySelector(s);
  const st = { side: "buy", pay: "sol", dec: null, metaErr: false, bal: null, accts: null, quote: null, quoteAt: 0, stale: false, busy: false, sending: false, reviewing: false, seq: 0, slip: S0.slip || Math.max(1, Math.ceil(fee) + 1), cfg: S0, solUsd: null, noRoute: false, err: "", destroyed: false, pending: null, phase: null };
  const defSlip = Math.max(1, Math.ceil(fee) + 1);
  const off = [], root = document.createElement("div"); root.className = "sw"; host.replaceChildren(root);
  const termUrl = D.safeUrl(CFG.TERMINAL + c.mint), pageUrl = D.safeUrl(CFG.COIN_PAGE + c.mint);
  const sym = "$" + (c.symbol || short(c.mint)), coinLogo = cls => D.avatar(c, cls || "tl");
  root.innerHTML = `<div class="sw-top"><div class="sw-tabs" role="tablist" aria-label="Trade direction" data-side="buy"><span class="sw-ind" aria-hidden="true"></span><button role="tab" data-s="buy" aria-selected="true">Buy</button><button role="tab" data-s="sell" aria-selected="false">Sell</button></div>
      <button class="icon-btn sw-gear" data-a="adv" aria-haspopup="dialog" aria-expanded="false" aria-label="Swap settings, slippage ${st.slip}%" title="Swap settings"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h8M16 6h4M4 12h4M12 12h8M4 18h10M18 18h2"/><circle cx="14" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="16" cy="18" r="2"/></svg><span class="slipbadge" id="slipbadge"></span></button></div>
    <div class="sw-pair"><span class="logos" aria-hidden="true"><i class="tl">${LOGO.sol()}</i>${coinLogo("tl")}</span><span class="pair-t"><b id="paira">SOL ⇄ ${esc(sym)}</b><small>Solana network</small></span><button class="link" data-a="pick">Change</button></div>
    <div class="paymeth" id="paymeth" role="radiogroup" aria-label="Payment method"><button role="radio" data-pm="sol" aria-checked="true"><i class="tl">${LOGO.sol()}</i><span><b>SOL</b><small>Jupiter swap</small></span></button><button role="radio" data-pm="zec" aria-checked="false"><i class="tl">${LOGO.zec()}</i><span><b>ZEC</b><small>via Zodl</small></span></button></div>
    <div id="solflow">
      <div class="tcard pay" id="paycard"><div class="tc-top"><span id="inlbl">You pay</span><span class="tc-bal"><span id="baltxt"></span><button class="max" data-a="max" type="button" id="maxbtn" disabled>MAX</button></span></div>
        <div class="tc-row"><input id="amt" inputmode="decimal" placeholder="0.0" autocomplete="off" aria-label="Amount you pay"><span id="inchip"></span></div>
        <div class="tc-sub"><span id="usdin"></span></div><div class="chips pct" id="chips"></div><div id="inwarn" aria-live="polite"></div></div>
      <button class="flip" data-a="flip" type="button" aria-label="Switch between buying and selling" title="Switch direction"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg></button>
      <div class="tcard recv"><div class="tc-top"><span>You receive</span><span class="tc-bal" id="recvbal"></span></div>
        <div class="tc-row"><output id="outv" aria-live="polite">–</output><span id="outchip"></span></div><div class="tc-sub"><span id="usdout"></span></div></div>
      <details class="txd" id="txd"><summary><span class="sum-l" id="sumrate">Transaction details</span><span class="sum-r" id="sumimp"></span>${chev}</summary><div id="quote" class="qd" aria-live="polite"></div></details>
      <div id="warn"></div>
      <button class="btn primary wide go" id="go" disabled>Enter an amount</button>
      <div id="status" aria-live="polite"></div>
      <p class="powered"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h4l2-6 3 12 2-6h3"/></svg>Routed by <b>Jupiter</b>. Non-custodial: you sign in your wallet.</p>
    </div>
    <div id="zecflow" hidden><div class="zeccard"><div class="zc-head"><i class="tl lg">${LOGO.zec()}</i><div><b>Pay with ZEC</b><small>Zodl or any Zcash wallet</small></div></div>
      <ol class="zc-steps"><li><span>1</span>Send ZEC to a one-time deposit address</li><li><span>2</span>NEAR Intents swaps it to SOL in your connected wallet</li><li><span>3</span>Jupiter buys <b>${esc(sym)}</b> with that SOL. You approve it in your wallet</li></ol>
      <p class="hint">ZEC can't buy this coin in one step, so this is a two-part payment. It takes a few minutes, and progress is saved in the Activity pill even if you close this page.</p>
      <button class="btn primary wide go" data-a="zec" type="button">Pay with ZEC</button></div></div>
    <div class="sw-set" id="adv" role="dialog" aria-labelledby="swst" aria-modal="false" hidden>
      <div class="set-head"><h3 id="swst">Swap settings</h3><button class="icon-btn" data-a="adv-close" aria-label="Close settings">×</button></div>
      <section><div class="set-t"><b>Slippage tolerance</b>${tip("The most the price may move against you before the swap is cancelled. Too low and swaps fail; too high accepts bad fills.")}<button class="link" data-a="slip-reset">Default (${defSlip}%)</button></div>
        <div class="chips" id="slipchips"></div><label class="mini wide-in"><input id="slipc" inputmode="decimal" placeholder="Custom" autocomplete="off" aria-label="Custom slippage percent"><i>%</i></label><div id="slipnote"></div></section>
      <section><div class="set-t"><b>Priority fee</b>${tip("An optional tip that helps your transaction land faster when the network is busy. 'Auto' lets Jupiter choose within the cap.")}</div>
        <div class="adv-row"><select id="prio" aria-label="Priority fee level"><option value="auto">Auto</option><option value="medium">Medium</option><option value="high">High</option><option value="veryHigh">Very high</option><option value="none">None</option></select><label class="mini"><input id="cap" inputmode="decimal" autocomplete="off" aria-label="Maximum priority fee in SOL"><i>SOL max</i></label></div></section>
      <section><div class="set-t"><b>Transaction preferences</b></div>
        <label class="chk"><input type="checkbox" id="direct"> Direct routes only <small class="muted block">Fewer hops and fewer fees, but may find no route.</small></label>
        <label class="chk"><input type="checkbox" id="sim"> Simulate before sending <small class="muted block">Checks the swap would succeed before your wallet is asked to sign.</small></label></section>
      <button class="btn primary wide" data-a="adv-close">Done</button></div>`;

  const buy = () => st.side === "buy", inDec = () => buy() ? 9 : st.dec, outDec = () => buy() ? st.dec : 9, mints = () => buy() ? [SOL, c.mint] : [c.mint, SOL];
  const slipOK = () => st.slip >= 0.01 && st.slip <= 50;
  const rawIn = () => { const d = inDec(); return d == null ? 0n : toRaw($("#amt").value, d); };
  const impact = () => st.quote ? Number(st.quote.priceImpactPct) * 100 : 0;
  const feeText = () => { const s = st.cfg; return s.prio === "none" ? "≈ 0.000005 SOL" : s.prio === "auto" ? "0.000005 SOL + priority (auto)" : `0.000005 SOL + up to ${s.prioCap} SOL priority`; };
  const chipSol = () => `<span class="tchip static"><i class="tl">${LOGO.sol()}</i><span><b>SOL</b><small>Solana</small></span></span>`;
  const chipCoin = () => `<button class="tchip" data-a="pick" type="button" aria-haspopup="dialog" aria-label="Change token, currently ${esc(sym)}">${coinLogo("tl")}<span><b>${esc(sym)}</b><small>${esc(c.name || "Solana")}</small></span>${chev}</button>`;
  const coinUsd = () => c.priceUsd != null && isFinite(c.priceUsd) ? Number(c.priceUsd) : null;
  const incomplete = !c.name || !(c.imageUrl || c.ds?.info?.imageUrl);

  function drawSettings() {
    $("#slipchips").innerHTML = [0.5, 1, 3, 5].map(v => `<button data-sl="${v}" aria-pressed="${st.slip === v}">${v}%</button>`).join("");
    $("#slipc").value = [0.5, 1, 3, 5].includes(st.slip) ? "" : st.slip || "";
    $("#prio").value = st.cfg.prio; $("#cap").value = st.cfg.prioCap; $("#cap").disabled = !["medium", "high", "veryHigh"].includes(st.cfg.prio);
    $("#direct").checked = st.cfg.direct; $("#sim").checked = st.cfg.simulate;
    $("#slipbadge").textContent = st.slip + "%"; $("#slipbadge").className = "slipbadge" + (st.slip > 10 ? " bad" : st.slip > 5 ? " warn" : "");
    $(".sw-gear").setAttribute("aria-label", `Swap settings, slippage ${st.slip}%`);
    $("#slipnote").innerHTML = !slipOK() ? `<p class="hint err">Slippage must be between 0.01% and 50%.</p>` : st.slip > 10 ? `<p class="hint warn">Above 10% accepts much worse fills and makes sandwich attacks easier.</p>` : fee && st.slip <= fee ? `<p class="hint warn">This coin pays ${fee}% of every trade to holders. Slippage at or below that can make the swap fail.</p>` : "";
  }
  function drawSide() {
    $(".sw-tabs").dataset.side = root.dataset.side = st.side; root.querySelectorAll(".sw-tabs button").forEach(x => x.setAttribute("aria-selected", x.dataset.s === st.side));
    $("#inlbl").textContent = buy() ? "You pay" : "You sell"; $("#inchip").innerHTML = buy() ? chipSol() : chipCoin(); $("#outchip").innerHTML = buy() ? chipCoin() : chipSol();
    $("#paira").textContent = buy() ? "SOL ⇄ " + sym : sym + " ⇄ SOL"; $("#amt").setAttribute("aria-label", buy() ? "Amount of SOL you pay" : "Amount of " + sym + " you sell");
    $("#chips").innerHTML = [25, 50, 75, 100].map(p => `<button data-p="${p}" type="button" disabled>${p}%</button>`).join("");
    const zOK = !!window.Zec; $("#paymeth").hidden = !buy() || !zOK;
    if (!buy() && st.pay === "zec") st.pay = "sol"; drawPay(); drawBal();
  }
  function drawPay() { const z = st.pay === "zec" && buy(); $("#solflow").hidden = z; $("#zecflow").hidden = !z; root.querySelectorAll("#paymeth button").forEach(b => b.setAttribute("aria-checked", String(b.dataset.pm === st.pay))); }
  function drawBal() {
    const w = !!W.pub, bs = buy() ? (W.sol != null ? `${D.num(W.sol, 4)} SOL` : "") : (st.bal != null && st.dec != null ? `${fromRaw(st.bal, st.dec)} ${sym}` : "");
    $("#baltxt").textContent = w && bs ? "Balance " + bs : ""; $("#maxbtn").disabled = !w || !bs; root.querySelectorAll("#chips button").forEach(b => b.disabled = !w || !bs);
    const rs = buy() ? (st.bal != null && st.dec != null ? `${fromRaw(st.bal, st.dec)} ${sym}` : "") : (W.sol != null ? `${D.num(W.sol, 4)} SOL` : ""); $("#recvbal").textContent = w && rs ? "Balance " + rs : "";
  }
  function usdLine() { // USD values come only from real data: the SOL price and the coin's market price when known
    const q = st.quote; let i = "", o = "";
    if (q && st.solUsd) { const inn = Number(q.inAmount) / 10 ** inDec(), out = Number(q.outAmount) / 10 ** outDec(), cu = coinUsd();
      if (buy()) { i = "≈ " + D.usd(inn * st.solUsd); o = "≈ " + D.usd(cu != null ? out * cu : inn * st.solUsd); } else { i = "≈ " + D.usd(cu != null ? inn * cu : out * st.solUsd); o = "≈ " + D.usd(out * st.solUsd); } }
    $("#usdin").textContent = i; $("#usdout").textContent = o;
  }
  function go() { // button state is derived from one place so invalid submissions can't slip through
    const g = $("#go"), set = (t, dis, act, cls) => { g.innerHTML = (cls === "busy" ? `<i class="sp" aria-hidden="true"></i>` : "") + esc(t); g.disabled = dis; g.dataset.act = act || ""; g.className = "btn primary wide go" + (cls ? " " + cls : ""); };
    if (st.phase === "wallet") return set("Confirm in wallet…", true, "", "busy");
    if (st.phase === "pending") return set("Transaction pending…", true, "", "busy");
    if (st.phase === "success") return set("Swap successful", true, "", "ok");
    if (st.phase === "failed") return set("Transaction failed. Try again", false, "retry", "bad");
    if (!W.pub) return set("Connect wallet", false, "connect");
    if (st.metaErr) return set("Token unavailable", true);
    if (st.busy) return set("Preparing swap…", true, "", "busy");
    const raw = rawIn(); if (raw <= 0n) return set("Enter an amount", true);
    if (!slipOK()) return set("Fix slippage", true);
    if (buy() && W.sol != null && Number(raw) / 1e9 > W.sol - RESERVE) return set("Insufficient SOL balance", true);
    if (!buy() && st.bal != null && raw > st.bal) return set("Insufficient " + sym + " balance", true);
    if (st.noRoute) return set("No Jupiter route", true);
    if (!st.quote) return set(st.err ? "Quote unavailable" : "Fetching quote…", true, "", st.err ? "" : "busy");
    if (st.stale) return set("Quote expired. Refreshing…", true, "", "busy");
    if (impact() >= 50) return set("Price impact too high", true);
    set(`Review ${buy() ? "buy" : "sell"}`, false, "review");
  }
  function inWarn() {
    const raw = rawIn(); let t = "";
    if (raw > 0n) { if (buy() && W.pub && W.sol != null && Number(raw) / 1e9 > W.sol - RESERVE) t = W.sol - RESERVE > 0 ? `You have ${D.num(Math.max(0, W.sol - RESERVE), 4)} SOL available after keeping ${RESERVE} SOL for network fees.` : "Not enough SOL to cover the swap and network fees."; else if (!buy() && W.pub && st.bal != null && raw > st.bal) t = `You only hold ${fromRaw(st.bal, st.dec)} ${sym}.`; }
    $("#inwarn").innerHTML = t ? `<p class="inw" role="alert">${esc(t)}</p>` : "";
  }
  function drawQuote() {
    const q = st.quote, w = [];
    $("#sumimp").innerHTML = ""; $("#sumrate").textContent = "Transaction details"; inWarn();
    if (st.noRoute) { $("#txd").hidden = true; $("#quote").innerHTML = ""; $("#warn").innerHTML = `<div class="note warn"><b>Jupiter has no route for this coin right now.</b> It may still be on Sapling's bonding curve, where trading goes through Sapling's own terminal.<div class="note-links">${termUrl ? `<a class="btn sm" href="${esc(termUrl)}" target="_blank" rel="noopener noreferrer">Open Sapling terminal</a>` : ""}${pageUrl ? `<a class="btn sm" href="${esc(pageUrl)}" target="_blank" rel="noopener noreferrer">Coin page</a>` : ""}</div></div>`; $("#outv").textContent = "–"; usdLine(); return; }
    $("#txd").hidden = !q && !st.err;
    if (!q) { $("#quote").innerHTML = st.err ? `<p class="hint err">${esc(st.err)}</p>` : ""; $("#outv").textContent = "–"; usdLine(); $("#warn").innerHTML = incomplete ? `<p class="hint">Limited token metadata (no logo or name from Sapling). Verify the mint address before trading.</p>` : ""; return; }
    const o = outDec(), inn = Number(q.inAmount) / 10 ** inDec(), out = Number(q.outAmount) / 10 ** o, pi = impact(), lvl = pi >= 5 ? "bad" : pi >= 1 ? "warn" : "ok";
    const route = (q.routePlan || []).map(x => `<span class="rt">${esc(x.swapInfo?.label || "?")}${x.percent < 100 ? ` <small>${x.percent}%</small>` : ""}</span>`).join('<i class="rt-a" aria-hidden="true">→</i>') || "–";
    const rate = buy() ? `1 SOL ≈ ${D.num(out / inn, 2)} ${esc(sym)}` : `1 ${esc(sym)} ≈ ${D.sm(out / inn)} SOL`;
    const pf = q.platformFee && Number(q.platformFee.amount) > 0 ? q.platformFee : null;
    $("#outv").textContent = fromRaw(q.outAmount, o); usdLine();
    $("#sumrate").textContent = rate; $("#sumimp").innerHTML = `<i class="dot ${lvl}" aria-hidden="true"></i>Impact ${pi.toFixed(2)}%`;
    $("#quote").innerHTML = `<dl class="kv2">
      <div><dt>Exchange rate ${tip("The price you'd get for this trade, including the effect of your trade size.")}</dt><dd>${rate}</dd></div>
      <div><dt>Estimated output</dt><dd>${fromRaw(q.outAmount, o)} ${buy() ? esc(sym) : "SOL"}</dd></div>
      <div><dt>Minimum received ${tip("If the price moves beyond your slippage tolerance, the swap is cancelled instead of giving you less than this.")}</dt><dd>${fromRaw(q.otherAmountThreshold, o)} ${buy() ? esc(sym) : "SOL"}</dd></div>
      <div><dt>Slippage tolerance</dt><dd class="${st.slip > 10 ? "warn" : ""}">${st.slip}%</dd></div>
      <div><dt>Price impact ${tip("How much your own trade moves the price, based on available liquidity. Lower is better.")}</dt><dd class="${lvl === "ok" ? "" : lvl === "warn" ? "warn" : "down"}"><span class="impbar ${lvl}" aria-hidden="true"><i style="width:${Math.min(100, Math.max(4, pi * 10))}%"></i></span>${pi.toFixed(2)}%</dd></div>
      <div><dt>Network fee ${tip("Solana's base fee for one signature, plus an optional priority tip. Set in Swap settings.")}</dt><dd>${esc(feeText())}</dd></div>
      ${pf ? `<div><dt>Platform fee</dt><dd>${esc(fromRaw(pf.amount, o))} (${esc(String(pf.feeBps / 100))}%)</dd></div>` : ""}
      ${fee ? `<div><dt>Coin holder fee ${tip("This coin sends a share of every trade to its holders. It is set by the coin, not by this site.")}</dt><dd>${fee}%</dd></div>` : ""}
      <div><dt>Route ${tip("The liquidity sources Jupiter combines for this swap. Percentages show how the amount is split.")}</dt><dd class="route">${route}</dd></div>
      <div class="qage"><dt id="age">Quote just updated</dt><dd><span class="qbar"><i id="qbar"></i></span></dd></div></dl>`;
    if (pi >= 5) w.push(`<div class="note bad">High price impact: this trade moves the price about ${pi.toFixed(1)}%. A smaller amount costs less.</div>`);
    if (st.slip > 10) w.push(`<div class="note warn">Slippage above 10% accepts much worse fills and makes sandwich attacks easier.</div>`);
    if (fee && st.slip <= fee) w.push(`<div class="note warn">This coin pays ${fee}% of every trade to holders. Slippage at or below that can make the swap fail.</div>`);
    if (st.stale) w.push(`<div class="note warn">This quote is out of date and is being refreshed. You can't review it until it updates.</div>`);
    if (incomplete) w.push(`<p class="hint">Limited token metadata (no logo or name from Sapling). Verify the mint address before trading.</p>`);
    if (buy() && st.accts === 0) w.push(`<p class="hint">First time holding this coin: the wallet may pay about 0.002 SOL of refundable token-account rent.</p>`);
    $("#warn").innerHTML = w.join("");
  }

  async function getQuote(silent) {
    const my = ++st.seq, raw = rawIn(); st.noRoute = false; st.err = ""; if (!silent) st.stale = false;
    if (raw <= 0n || !slipOK()) { st.quote = null; drawQuote(); return go(); }
    if (!silent) { st.quote = null; $("#txd").hidden = false; $("#quote").innerHTML = `<div class="skel-lines"><i></i><i></i><i></i></div>`; go(); }
    try {
      const [i, o] = mints(), p = new URLSearchParams({ inputMint: i, outputMint: o, amount: raw.toString(), slippageBps: String(Math.round(st.slip * 100)), restrictIntermediateTokens: "true" });
      if (st.cfg.direct) p.set("onlyDirectRoutes", "true");
      const j = await D.fetchJson(`${CFG.JUP}/quote?${p}`, { timeout: 9000 });
      if (my !== st.seq || st.destroyed) return;
      if (!j.outAmount) throw new Error(j.error || "No route");
      st.quote = j; st.quoteAt = Date.now(); st.stale = false;
    } catch (e) {
      if (my !== st.seq || st.destroyed) return;
      if (silent && st.quote) { drawQuote(); go(); return; } // keep the last quote visible while a refresh retries; the stale timer protects the user
      st.quote = null;
      if (isNoRoute(e.message)) st.noRoute = true; else st.err = e.status === 429 ? "Too many quote requests. Wait a few seconds." : e.timeout ? "Quote timed out. Retrying shortly." : "Couldn't get a quote. Check your connection and try again.";
    }
    drawQuote(); go();
  }
  const sched = (() => { let t; return () => { clearTimeout(t); t = setTimeout(getQuote, 350); off.push(() => clearTimeout(t)); }; })();

  async function loadBal() {
    if (!W.pub) { st.bal = st.accts = null; drawBal(); inWarn(); return go(); }
    try { const r = await W.tokenBalance(c.mint); st.bal = r.raw; st.accts = r.accounts; } catch {}
    drawBal(); inWarn(); go();
  }
  function track(stage, msg, link) {
    const steps = [["wallet", "Approve in wallet"], ["sent", "Submitted"], ["confirmed", "Confirmed"]], idx = { wallet: 0, sent: 1, confirmed: 2, failed: 2, expired: 2, unknown: 2 }[stage];
    const li = steps.map(([k, l], i) => { let cl = i < idx ? "done" : i === idx ? (stage === "confirmed" ? "done" : stage === "failed" || stage === "expired" ? "fail" : stage === "unknown" ? "warn" : "active") : ""; if (i === 2 && ["failed", "expired"].includes(stage)) l = stage === "failed" ? "Failed" : "Expired"; return `<li class="${cl}">${l}</li>`; }).join("");
    const u = link && D.safeUrl(link);
    $("#status").innerHTML = `<div class="trk"><ol>${li}</ol><p class="${stage === "failed" || stage === "expired" ? "err" : ""}">${esc(msg)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">View on explorer</a>` : ""}</p></div>`;
  }
  let phaseT = 0; const setPhase = (p, ms) => { clearTimeout(phaseT); st.phase = p; go(); if (p && ms) phaseT = setTimeout(() => { st.phase = null; go(); }, ms); }; off.push(() => clearTimeout(phaseT));

  // ---- review -> confirm -> send ----
  let modal = null, lastFocus = null;
  const closeModal = () => { modal?.remove(); modal = null; st.reviewing = false; lastFocus?.focus?.(); document.removeEventListener("keydown", esc2); };
  const esc2 = e => { if (e.key === "Escape" && modal && !st.sending) { closeModal(); st.busy = false; go(); } };
  async function review() {
    if (!W.pub) return W.openMenu();
    if (st.busy || st.sending) return;
    st.busy = true; go(); $("#status").innerHTML = "";
    try {
      const prev = st.quote, before = BigInt(prev.outAmount), at0 = st.quoteAt; await getQuote(true); st.busy = true;
      if (st.quote && st.quoteAt === at0 && Date.now() - at0 > 20000) throw new Error("The quote is out of date and couldn't be refreshed. Try again.");
      if (!st.quote) throw new Error("The quote expired and couldn't be refreshed. Try again.");
      const now = BigInt(st.quote.outAmount); if (now < before * 99n / 100n) throw new Error("The price moved more than 1% while you were reviewing. Check the updated quote and review again.");
      const sw = await D.fetchJson(`${CFG.JUP}/swap`, { method: "POST", headers: { "content-type": "application/json" }, retries: 0, timeout: 12000,
        body: JSON.stringify({ quoteResponse: st.quote, userPublicKey: W.pub, dynamicComputeUnitLimit: true, prioritizationFeeLamports: prioParam(st.cfg) }) });
      if (!sw.swapTransaction) throw new Error(sw.error || "Jupiter didn't return a transaction");
      const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), ch => ch.charCodeAt(0)));
      let sim = null;
      if (st.cfg.simulate) { try { const r = await D.rpc("simulateTransaction", [sw.swapTransaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }]); sim = { err: r.value.err, units: r.value.unitsConsumed }; } catch (e) { sim = { unavailable: true }; } }
      st.pending = { sw, tx, quote: st.quote, sim, pub: W.pub, builtAt: Date.now(), buy: buy() };
      openModal();
    } catch (e) { st.busy = false; $("#status").innerHTML = `<p class="err">${esc(e.message || e)}</p>`; go(); }
  }
  function openModal() {
    const p = st.pending, q = p.quote, o = outDec(), inn = fromRaw(q.inAmount, inDec()), pi = impact(), prio = p.sw.prioritizationFeeLamports;
    const simHtml = !p.sim ? `<span class="muted">Skipped</span>` : p.sim.unavailable ? `<span class="warn">Unavailable. Proceed with care.</span>` : p.sim.err ? `<span class="down">Failed: ${esc(chainErr(p.sim.err))}</span>` : `<span class="up">Passed</span>`;
    const blocked = !!(p.sim && !p.sim.unavailable && p.sim.err);
    lastFocus = document.activeElement; st.reviewing = true;
    modal = document.createElement("div"); modal.className = "modal-back";
    modal.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="rvt"><h3 id="rvt">Review ${buy() ? "buy" : "sell"}</h3>
      <dl class="kv2"><div><dt>You pay</dt><dd>${inn} ${buy() ? "SOL" : esc(sym)}</dd></div><div><dt>You receive (estimate)</dt><dd>${fromRaw(q.outAmount, o)} ${buy() ? esc(sym) : "SOL"}</dd></div>
      <div><dt>Minimum received</dt><dd>${fromRaw(q.otherAmountThreshold, o)}</dd></div><div><dt>Price impact</dt><dd class="${pi >= 5 ? "down" : pi >= 1 ? "warn" : ""}">${pi.toFixed(2)}%</dd></div>
      <div><dt>Slippage</dt><dd>${st.slip}%</dd></div><div><dt>Route</dt><dd>${(q.routePlan || []).map(x => esc(x.swapInfo?.label || "?")).join(" → ") || "–"}</dd></div>
      <div><dt>Network fee</dt><dd>0.000005 SOL${prio != null ? " + " + (prio / 1e9).toFixed(6) + " SOL priority" : ""}</dd></div><div><dt>Simulation</dt><dd>${simHtml}</dd></div></dl>
      ${pi >= 5 ? `<label class="chk"><input type="checkbox" id="ack"> I understand I may lose about ${pi.toFixed(1)}% to price impact.</label>` : ""}
      <p class="hint">You sign in your wallet. Nothing is final until the transaction confirms on-chain.</p>
      <div class="modal-actions"><button class="btn" data-m="cancel">Cancel</button><button class="btn primary" data-m="ok" ${blocked || pi >= 5 ? "disabled" : ""}>${blocked ? "Simulation failed" : "Confirm in wallet"}</button></div></div>`;
    document.body.append(modal); document.addEventListener("keydown", esc2);
    const ok = modal.querySelector('[data-m="ok"]'); ok.focus();
    modal.addEventListener("change", e => { if (e.target.id === "ack") ok.disabled = !e.target.checked; });
    modal.addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (e.target === modal || b?.dataset.m === "cancel") { if (!st.sending) { closeModal(); st.busy = false; go(); } } else if (b?.dataset.m === "ok" && !ok.disabled) send(); });
  }
  async function send() {
    if (st.sending) return; const p = st.pending; st.sending = true;
    if (!p || W.pub !== p.pub) { closeModal(); st.sending = st.busy = false; $("#status").innerHTML = `<p class="err">Wallet changed. Review the swap again.</p>`; return go(); }
    if (Date.now() - p.builtAt > 45000) { closeModal(); st.sending = st.busy = false; st.quote = null; $("#status").innerHTML = `<p class="err">That transaction expired while you reviewed it. Review again for a fresh one.</p>`; getQuote(); return; }
    closeModal(); st.busy = true; st.quote = null; setPhase("wallet"); track("wallet", "Waiting for your approval in the wallet…");
    let sig;
    try { sig = await W.submit(p.tx); }
    catch (e) { st.sending = st.busy = false; setPhase(null); if (W.rejected(e)) $("#status").innerHTML = `<p class="muted">You rejected the request in your wallet. Nothing was sent.</p>`; else { $("#status").innerHTML = `<p class="err">${esc("The wallet couldn't send it: " + (e?.message || e))}</p>`; D.toast("Swap not sent", { type: "error" }); } getQuote(); return; }
    const link = D.ex.tx(sig), rec = { sig, ts: Date.now(), side: p.buy ? "buy" : "sell", mint: c.mint, symbol: c.symbol, pay: `${fromRaw(p.quote.inAmount, p.buy ? 9 : st.dec)} ${p.buy ? "SOL" : "$" + c.symbol}`, recv: `${fromRaw(p.quote.outAmount, p.buy ? st.dec : 9)} ${p.buy ? "$" + c.symbol : "SOL"} (quoted)`, wallet: p.pub, status: "submitted" };
    logTx(rec); setPhase("pending"); track("sent", "Submitted. Waiting for confirmation…", link); D.toast("Swap submitted", { href: link, linkText: "Explorer", ttl: 4000 });
    const r = await watchTx(sig, p.sw.lastValidBlockHeight, () => {});
    const done = { confirmed: ["Confirmed on-chain.", "success", "Swap confirmed"], failed: [chainErr(r.err) + " No swap happened; only the network fee was spent.", "error", "Swap failed on-chain"], expired: ["The transaction expired before landing, so no funds moved.", "error", "Swap expired"], unknown: ["Still unconfirmed after 90 seconds. Check the explorer or your wallet history before retrying.", "info", "Swap status unknown"] }[r.s];
    logTx({ sig, status: r.s === "confirmed" ? (r.fin ? "finalized" : "confirmed") : r.s });
    if (!st.destroyed) track(r.s, done[0], link); D.toast(done[2], { type: done[1], href: link, linkText: "Explorer" });
    st.sending = st.busy = false;
    if (r.s === "confirmed") setPhase("success", 5000); else if (r.s === "failed" || r.s === "expired") setPhase("failed", 8000); else setPhase(null);
    if (r.s === "confirmed") { W.refresh(); if (!st.destroyed) { $("#amt").value = ""; loadBal(); } }
    if (!st.destroyed) { drawQuote(); go(); }
  }

  // ---- events ----
  const closeAdv = () => { const a = $("#adv"); if (a.hidden) return; a.hidden = true; $(".sw-gear").setAttribute("aria-expanded", "false"); $(".sw-gear").focus({ preventScroll: true }); };
  const openAdv = () => { drawSettings(); $("#adv").hidden = false; $(".sw-gear").setAttribute("aria-expanded", "true"); $("#adv [data-sl], #adv #slipc")?.focus({ preventScroll: true }); };
  const setSide = s => { if (st.side === s) return; st.side = s; $("#amt").value = ""; st.quote = null; st.noRoute = false; st.err = ""; st.stale = false; drawSide(); drawQuote(); go(); };
  const fillPct = p => {
    if (buy()) { if (W.sol == null) return; $("#amt").value = Math.max(0, Math.floor((W.sol - RESERVE) * p / 100 * 1e6) / 1e6).toString(); }
    else if (st.bal != null && st.dec != null) $("#amt").value = rawStr(st.bal * BigInt(p) / 100n, st.dec); else return;
    st.quote = null; go(); getQuote();
  };
  root.addEventListener("click", e => {
    const b = e.target.closest("button, a"); if (!b || !root.contains(b)) return;
    if (b.dataset.s) setSide(b.dataset.s);
    else if (b.dataset.pm) { st.pay = b.dataset.pm; drawPay(); }
    else if (b.dataset.a === "flip") setSide(buy() ? "sell" : "buy");
    else if (b.dataset.p) fillPct(Number(b.dataset.p));
    else if (b.dataset.a === "max") fillPct(100);
    else if (b.dataset.a === "adv") { $("#adv").hidden ? openAdv() : closeAdv(); }
    else if (b.dataset.a === "adv-close") closeAdv();
    else if (b.dataset.a === "slip-reset") { st.slip = defSlip; drawSettings(); getQuote(); }
    else if (b.dataset.a === "pick") openPicker(c.mint);
    else if (b.dataset.a === "zec") window.Zec?.open({ coin: c });
    else if (b.dataset.sl) { st.slip = Number(b.dataset.sl); drawSettings(); getQuote(); }
    else if (b.id === "go") { if (b.dataset.act === "connect") W.openMenu(); else if (b.dataset.act === "review") review(); else if (b.dataset.act === "retry") { setPhase(null); st.err = ""; $("#status").innerHTML = ""; getQuote(); } }
  });
  root.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#adv").hidden) { e.stopPropagation(); closeAdv(); } });
  const outside = e => { const a = $("#adv"); if (a && !a.hidden && !a.contains(e.target) && !e.target.closest(".sw-gear")) closeAdv(); };
  document.addEventListener("pointerdown", outside); off.push(() => document.removeEventListener("pointerdown", outside));
  $("#amt").addEventListener("input", e => { let v = e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""); const i = v.indexOf("."); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, ""); if (v !== e.target.value) e.target.value = v; st.quote = null; st.stale = false; go(); inWarn(); sched(); });
  $("#slipc").addEventListener("input", e => { const n = Number(e.target.value.replace(",", ".")); st.slip = isFinite(n) && n > 0 ? n : 0; root.querySelectorAll("#slipchips button").forEach(x => x.setAttribute("aria-pressed", "false")); drawSettings(); if (slipOK()) sched(); else { st.quote = null; go(); } });
  $("#prio").addEventListener("change", e => { D.settings.set({ prio: e.target.value }); st.cfg = D.settings.get(); drawSettings(); drawQuote(); });
  $("#cap").addEventListener("change", e => { const n = Number(e.target.value); D.settings.set({ prioCap: isFinite(n) && n > 0 && n <= 0.1 ? n : 0.005 }); st.cfg = D.settings.get(); drawSettings(); drawQuote(); });
  $("#direct").addEventListener("change", e => { D.settings.set({ direct: e.target.checked }); st.cfg = D.settings.get(); getQuote(); });
  $("#sim").addEventListener("change", e => { D.settings.set({ simulate: e.target.checked }); st.cfg = D.settings.get(); });
  off.push(D.on("wallet", () => { loadBal(); drawBal(); inWarn(); go(); }));
  const tick = setInterval(() => { // quotes go stale quickly on thin coins: refresh while idle, show a countdown, and block review once stale
    if (!D.visible() || !root.isConnected || st.busy || st.reviewing || !st.quote || st.phase) return;
    const a = Math.floor((Date.now() - st.quoteAt) / 1000), el = $("#age"), bar = $("#qbar");
    if (el) el.textContent = a >= 15 ? "Refreshing quote…" : `Quote refreshes in ${15 - a}s`; if (bar) bar.style.width = Math.max(0, Math.min(100, (15 - a) / 15 * 100)) + "%";
    if (a >= 15 && a % 5 === 0) getQuote(true);
    if (a >= 30 && !st.stale) { st.stale = true; drawQuote(); go(); }
  }, 1000);
  off.push(() => clearInterval(tick));
  T._off = () => { st.destroyed = true; off.forEach(f => f()); closeModal(); };

  drawSettings(); drawSide(); drawQuote(); go();
  D.solUsd().then(v => { st.solUsd = v; usdLine(); });
  D.tokenMeta(c.mint).then(m => { st.dec = m.dec; drawSide(); loadBal(); }).catch(() => { st.metaErr = true; st.err = "Couldn't load token info. Try again shortly."; drawQuote(); go(); });
};
})();
