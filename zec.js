// Pay with ZEC (Zodl or any Zcash wallet) and optionally auto-buy the coin.
// ZEC is swapped to SOL by NEAR Intents (1Click) and delivered to the connected Solana wallet. Each swap is saved as an
// "order" in local storage and tracked by a background engine, so closing the window, switching pages or reloading never
// loses progress. When the SOL arrives the engine builds the Jupiter buy and asks the wallet to approve it (a wallet
// always needs your approval to sign; nothing is spent without it).
(() => {
"use strict";
const D = window.DEX, CFG = D.cfg, W = D.wallet, { esc, short } = D;
const Z = window.Zec = {};
const ZT = /^t[13][1-9A-HJ-NP-Za-km-z]{33}$/, B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const base = () => String(CFG.API || "").replace(/\/$/, "");
const zatToZec = z => (Number(z) / 1e8).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
const toZat = s => { s = String(s).trim(); if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return 0; const [i, f = ""] = s.split("."); return Number(i || "0") * 1e8 + Number((f + "00000000").slice(0, 8)); };
const apiMsg = e => { const m = String(e?.message || e); const j = m.match(/\{.*\}/); if (j) { try { const o = JSON.parse(j[0]); if (o.message) return String(o.message); } catch {} } return m.replace(/^HTTP \d+:\s*/, "") || "Request failed"; };
const post = (p, body) => D.fetchJson(base() + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), retries: 0, timeout: 15000 });
const get = p => D.fetchJson(base() + p, { retries: 1, timeout: 12000 });

// ---------- order store (survives reloads) ----------
const KEY = "zecOrders", DONE = new Set(["done", "refunded", "failed", "expired"]);
const orders = Z.orders = () => D.store.get(KEY, []).filter(o => o && ZT.test(o.addr || ""));
const save = l => { D.store.set(KEY, l.slice(0, 30)); D.emit("zecorders"); };
const find = id => orders().find(o => o.id === id);
const upd = (id, patch) => { const l = orders(), i = l.findIndex(o => o.id === id); if (i < 0) return null; const n = { ...l[i], ...patch }; if (["stage", "note", "outSol", "buySig", "hidden"].every(k => n[k] === l[i][k])) return l[i]; n.updated = Date.now(); l[i] = n; save(l); return n; };
const isOpen = o => !DONE.has(o.stage);
const STEPS = o => o.auto && o.mint ? ["Send ZEC", "Swap to SOL", "Buy $" + (o.symbol || "coin")] : ["Send ZEC", "Swap to SOL"];
// Which step is active / failed for each stage. Pure, so it is easy to reason about.
function stepState(o) {
  const n = STEPS(o).length, st = Array(n).fill("");
  const at = { deposit: 0, swapping: 1, swapped: 2, buying: 2, buyfail: 2, done: n, refunded: 1, failed: 1, expired: 0 }[o.stage] ?? 0;
  for (let i = 0; i < n; i++) st[i] = i < at ? "done" : "";
  if (at < n) st[at] = ["refunded", "failed", "expired"].includes(o.stage) ? "fail" : o.stage === "buyfail" || o.stage === "swapped" ? "warn" : "active";
  return st;
}
Z._stepState = stepState;
const trackerHtml = o => { const st = stepState(o), labels = STEPS(o); return `<div class="trk"><ol>${labels.map((l, i) => `<li class="${st[i]}">${esc(l)}</li>`).join("")}</ol>${o.note ? `<p class="${["failed", "expired", "buyfail"].includes(o.stage) ? "err" : ""}">${esc(o.note)}</p>` : ""}</div>`; };
function actionsHtml(o, inModal) {
  const b = [];
  if (o.stage === "deposit" && !inModal) b.push(`<button class="btn sm primary" data-zec="pay" data-id="${esc(o.id)}">Payment details</button>`);
  if (o.stage === "swapped" || o.stage === "buyfail") b.push(`<button class="btn sm primary" data-zec="buy" data-id="${esc(o.id)}">${o.stage === "buyfail" ? "Retry buy" : "Approve buy"}</button>`);
  if (o.stage === "done" && o.mint && !(o.auto && o.buySig)) b.push(`<a class="btn sm" href="#/trade/${esc(o.mint)}">Buy $${esc(o.symbol || "coin")}</a>`);
  if (o.buySig) { const u = D.safeUrl(D.ex.tx(o.buySig)); if (u) b.push(`<a class="btn sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Buy tx</a>`); }
  if (o.swapTx) { const u = D.safeUrl(o.swapTx); if (u) b.push(`<a class="btn sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">SOL tx</a>`); }
  if (!isOpen(o) || o.stage === "buyfail") b.push(`<button class="btn sm" data-zec="hide" data-id="${esc(o.id)}">Dismiss</button>`);
  return b.length ? `<div class="zact">${b.join("")}</div>` : "";
}
Z.orderHtml = o => `<article class="zord"><header><b>${esc(zatToZec(o.zat))} ZEC → ${o.auto && o.mint ? "$" + esc(o.symbol || short(o.mint)) : "SOL"}</b><small class="muted">${esc(D.clock(o.created))}</small></header>${trackerHtml(o)}${actionsHtml(o)}</article>`;

// ---------- engine ----------
const live = new Set(), buying = new Set(); // live: orders whose SOL arrived while this page was open (auto-buy may start without a click)
const SOLM = D.SOL;
async function pollOrder(o) {
  let j; try { j = await get("/oneclick/status?depositAddress=" + encodeURIComponent(o.addr)); } catch { return; }
  const s = String(j.status || "");
  if (s === "PENDING_DEPOSIT") { if (Date.now() > Date.parse(o.deadline) + 10 * 60e3) upd(o.id, { stage: "expired", note: "No ZEC arrived before the deadline, so no swap happened." }); return; }
  if (s === "KNOWN_DEPOSIT_TX" || s === "PROCESSING") return void upd(o.id, { stage: "swapping", note: s === "PROCESSING" ? "ZEC received. Swapping to SOL…" : "ZEC seen on the network. Waiting for confirmations…" });
  if (s === "INCOMPLETE_DEPOSIT") return void upd(o.id, { stage: "deposit", note: "Deposit is below the quoted amount. Send the missing ZEC, or wait for the automatic refund." });
  if (s === "REFUNDED") return void upd(o.id, { stage: "refunded", note: "The swap was refunded. Your ZEC is returning to your refund address." });
  if (s === "FAILED") return void upd(o.id, { stage: "failed", note: "The swap failed. If you sent ZEC, check your refund address or contact NEAR Intents support with the deposit address." });
  if (s !== "SUCCESS") return;
  const d = j.swapDetails || {}, got = d.amountOutFormatted ? Number(d.amountOutFormatted) : null, tx = d.destinationChainTxHashes?.[0], link = tx && D.safeUrl(tx.explorerUrl) || "";
  const auto = o.auto && o.mint;
  const n = upd(o.id, { stage: auto ? "swapped" : "done", outSol: got, swapTx: link, note: auto ? `${got != null ? got.toFixed(6) + " SOL" : "SOL"} arrived. Preparing your buy…` : `${got != null ? got.toFixed(6) + " SOL" : "Your SOL"} arrived in your wallet.` });
  D.toast(auto ? "SOL arrived. Buying next…" : "ZEC swap complete", { type: "success" }); W.refresh();
  if (auto && n) { live.add(n.id); runBuy(n.id); }
}

async function runBuy(id) {
  if (buying.has(id)) return; const o0 = find(id); if (!o0 || !o0.mint) return; buying.add(id);
  const fail = (note, stage = "buyfail") => upd(id, { stage, note });
  try {
    if (!W.pub || W.pub !== o0.recipient) return void fail(`Connect the wallet that received the SOL (${short(o0.recipient)}) to finish the buy.`);
    const U = window.Trade?.util; if (!U) return void fail("Trading tools are still loading. Tap Retry buy.");
    upd(id, { stage: "buying", note: "Preparing your buy…" });
    await W.refresh();
    const want = Number(o0.outSol) || 0, have = W.sol ?? 0, spend = Math.floor(Math.min(want || have, have - U.RESERVE) * 1e6) / 1e6;
    if (!(spend >= 0.001)) return void fail("Not enough SOL to buy after keeping a small reserve for fees. Your SOL is safe in your wallet.");
    const coin = D.coin(o0.mint), S = D.settings.get(), slip = S.slip || Math.max(1, Math.ceil(coin?.fee || 0) + 1);
    const q = await D.fetchJson(`${CFG.JUP}/quote?` + new URLSearchParams({ inputMint: SOLM, outputMint: o0.mint, amount: String(Math.round(spend * 1e9)), slippageBps: String(Math.round(slip * 100)), restrictIntermediateTokens: "true" }), { timeout: 9000 });
    if (!q.outAmount) return void fail("Jupiter has no route for this coin right now. Your SOL is safe; buy manually from the coin page.");
    const impact = Number(q.priceImpactPct) * 100;
    if (impact >= 5) return void fail(`Price impact is ${impact.toFixed(1)}%, too high for an automatic buy. Open the coin and review the trade yourself.`);
    const sw = await D.fetchJson(`${CFG.JUP}/swap`, { method: "POST", headers: { "content-type": "application/json" }, retries: 0, timeout: 12000, body: JSON.stringify({ quoteResponse: q, userPublicKey: W.pub, dynamicComputeUnitLimit: true, prioritizationFeeLamports: U.prioParam(S) }) });
    if (!sw.swapTransaction) return void fail(sw.error || "Jupiter didn't return a transaction.");
    const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), ch => ch.charCodeAt(0)));
    if (S.simulate) { try { const r = await D.rpc("simulateTransaction", [sw.swapTransaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }]); if (r.value.err) return void fail(U.chainErr(r.value.err) + " Nothing was sent."); } catch {} }
    upd(id, { stage: "buying", note: "Approve the buy in your wallet…" });
    let sig; try { sig = await W.submit(tx); } catch (e) { return void fail(W.rejected(e) ? "You declined the request in your wallet. Your SOL is safe. Tap Retry buy when you're ready." : "The wallet couldn't send it: " + (e?.message || e)); }
    const dec = (await D.tokenMeta(o0.mint).catch(() => null))?.dec;
    U.logTx({ sig, ts: Date.now(), side: "buy", mint: o0.mint, symbol: o0.symbol, pay: `${spend} SOL`, recv: `${dec != null ? (Number(q.outAmount) / 10 ** dec).toLocaleString(undefined, { maximumFractionDigits: 4 }) : q.outAmount} $${o0.symbol || ""} (quoted)`, wallet: W.pub, status: "submitted" });
    upd(id, { buySig: sig, note: "Buy submitted. Waiting for confirmation…" });
    const r = await U.watchTx(sig, sw.lastValidBlockHeight, () => {});
    U.logTx({ sig, status: r.s === "confirmed" ? (r.fin ? "finalized" : "confirmed") : r.s });
    if (r.s === "confirmed") { upd(id, { stage: "done", note: `Bought $${o0.symbol || "coin"} with ${spend} SOL. Confirmed on-chain.` }); D.toast("Auto-buy confirmed", { type: "success", href: D.ex.tx(sig), linkText: "Explorer" }); W.refresh(); }
    else if (r.s === "failed") fail(U.chainErr(r.err) + " The SOL is still in your wallet.");
    else if (r.s === "expired") fail("The buy expired before landing, so no funds moved. Tap Retry buy.");
    else fail("Still unconfirmed after 90 seconds. Check the explorer before retrying.");
  } catch (e) { fail("The buy couldn't be prepared: " + (e?.message || e) + ". Your SOL is safe. Tap Retry buy."); }
  finally { buying.delete(id); }
}

// Swap transactions that were submitted from this app but whose page was closed before they confirmed.
async function reconcileTx() {
  const l = D.store.get("txlog", []).filter(x => x.status === "submitted" && x.sig && Date.now() - x.ts > 20000 && Date.now() - x.ts < 3 * 864e5);
  for (const x of l.slice(0, 3)) {
    try {
      const v = (await D.rpc("getSignatureStatuses", [[x.sig], { searchTransactionHistory: true }])).value?.[0];
      let st = null; if (v) st = v.err ? "failed" : v.confirmationStatus === "finalized" ? "finalized" : v.confirmationStatus === "confirmed" ? "confirmed" : null; else if (Date.now() - x.ts > 5 * 60e3) st = "expired";
      if (st) { const all = D.store.get("txlog", []), i = all.findIndex(y => y.sig === x.sig); if (i >= 0) { all[i] = { ...all[i], status: st }; D.store.set("txlog", all); D.emit("txlog"); } }
    } catch {}
  }
}

let ticking = false;
async function tick() {
  if (ticking || !D.visible()) return; ticking = true;
  try {
    for (const o of orders().filter(o => o.stage === "deposit" || o.stage === "swapping")) await pollOrder(o);
    for (const o of orders()) if (o.stage === "swapped" && o.auto && live.has(o.id) && !buying.has(o.id) && W.pub === o.recipient) runBuy(o.id);
    await reconcileTx();
  } finally { ticking = false; }
}
Z._tick = tick; setInterval(tick, 6000); document.addEventListener("visibilitychange", () => { if (D.visible()) tick(); }); D.on("wallet", () => { drawTray(); tick(); });
// A buy that was mid-flight when the page closed can't be known to have landed, so ask instead of guessing.
D.store.set(KEY, orders().map(o => o.stage === "buying" && !o.buySig ? { ...o, stage: "buyfail", note: "This page closed before the buy was sent. Your SOL is safe. Tap Retry buy." } : o));

// ---------- activity tray (visible on every page) ----------
const tray = document.createElement("div"); tray.id = "activity"; tray.hidden = true; document.body.append(tray);
let trayOpen = false;
const recent = o => isOpen(o) || o.stage === "buyfail" || (Date.now() - (o.updated || o.created) < 30 * 60e3);
function drawTray() {
  const os = orders().filter(o => !o.hidden && recent(o)), tx = D.store.get("txlog", []).filter(x => x.status === "submitted" && Date.now() - x.ts < 6 * 60e3);
  const open = os.filter(isOpen).length + tx.length; tray.hidden = !os.length && !tx.length;
  if (tray.hidden) { trayOpen = false; return; }
  const attention = os.some(o => o.stage === "swapped" || o.stage === "buyfail");
  tray.innerHTML = `<button class="act-pill ${attention ? "warn" : open ? "busy" : "ok"}" data-zec="tray" aria-expanded="${trayOpen}" aria-label="Activity">${open ? `<i></i>${open} in progress` : "Activity"}${attention ? " · action needed" : ""}</button>
    ${trayOpen ? `<div class="act-panel" role="region" aria-label="Activity">${tx.map(x => `<article class="zord"><header><b>${x.side === "buy" ? "Buy" : "Sell"} $${esc(x.symbol || "")}</b><small class="muted">${esc(D.clock(x.ts))}</small></header><div class="trk"><ol><li class="done">Submitted</li><li class="active">Confirming</li></ol><p>${esc(x.pay)} → ${esc(x.recv)}</p></div></article>`).join("")}${os.map(Z.orderHtml).join("")}<a class="link" href="#/transactions">All activity</a></div>` : ""}`;
}
D.on("zecorders", () => { drawTray(); }); D.on("txlog", drawTray);
setInterval(drawTray, 15000);

document.addEventListener("click", e => {
  const b = e.target.closest("[data-zec]"); if (!b) { if (trayOpen && !e.target.closest("#activity")) { trayOpen = false; drawTray(); } return; }
  const a = b.dataset.zec, id = b.dataset.id;
  if (a === "tray") { trayOpen = !trayOpen; drawTray(); }
  else if (a === "pay") { trayOpen = false; drawTray(); Z.show(id); }
  else if (a === "buy") { const o = find(id); if (o) { if (!W.pub) W.openMenu(); else runBuy(id); } }
  else if (a === "hide") { upd(id, { hidden: true }); }
});
drawTray(); setTimeout(tick, 1500);

// ---------- modal: new order / payment details ----------
function check(j, zat, recipient, dry) {
  const q = j && j.quote, r = j && j.quoteRequest;
  if (!q || !r || String(q.amountIn) !== String(zat) || r.recipient !== recipient || r.destinationAsset !== "nep141:sol.omft.near" || r.originAsset !== "nep141:zec.omft.near") throw new Error("The quote didn't match your request, so it was discarded. Try again.");
  if (!dry && !ZT.test(q.depositAddress || "")) throw new Error("The quote returned an unexpected deposit address, so it was discarded.");
  return q;
}
function shell() {
  const last = document.activeElement, modal = document.createElement("div"); modal.className = "modal-back";
  modal.innerHTML = `<div class="modal zec" role="dialog" aria-modal="true" aria-labelledby="zt"><div class="zec-body"></div></div>`;
  const ctl = { modal, body: modal.querySelector(".zec-body"), offs: [], closed: false };
  ctl.close = () => { ctl.closed = true; ctl.offs.forEach(f => f()); modal.remove(); document.removeEventListener("keydown", key); last?.focus?.(); };
  const key = e => { if (e.key === "Escape") ctl.close(); };
  document.body.append(modal); document.addEventListener("keydown", key);
  modal.addEventListener("click", e => { if (e.target === modal) ctl.close(); });
  return ctl;
}

Z.show = function (id) {
  if (!find(id)) return; const m = shell(), $ = s => m.body.querySelector(s);
  function draw() {
    const o = find(id); if (!o) return m.close();
    let pay = "";
    if (o.stage === "deposit") {
      const uri = `zcash:${o.addr}?amount=${zatToZec(o.zat)}`; let qr = ""; try { const q = window.qrcode(0, "M"); q.addData(uri); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch {}
      pay = `<ol class="zsteps"><li>Open <b>Zodl</b> and tap <b>Send</b> (or scan the QR below).</li><li>Paste the address and send <b>exactly ${esc(zatToZec(o.zat))} ZEC</b>.</li><li>You can close this window. Progress is saved and shown in the Activity pill.</li></ol>
      ${qr ? `<div class="zqr"><div class="zqr-img" role="img" aria-label="QR code with the deposit address and amount">${qr}</div></div>` : ""}
      <div class="field"><div class="field-top"><span>Deposit address (transparent)</span><button class="link" data-c="a">Copy</button></div><div class="zaddr">${esc(o.addr)}</div></div>
      <div class="field"><div class="field-top"><span>Amount</span><button class="link" data-c="n">Copy</button></div><div class="zaddr">${esc(zatToZec(o.zat))} ZEC</div></div>
      <div class="note warn">This address is <b>transparent</b>, so the payment is visible on the Zcash chain. It is valid for this one swap only. Sending a different amount, or after ${esc(new Date(o.deadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}, can leave the swap incomplete and trigger a refund to your refund address.</div>`;
    }
    m.body.innerHTML = `<h3 id="zt">${esc(zatToZec(o.zat))} ZEC → ${o.auto && o.mint ? "$" + esc(o.symbol || "coin") : "SOL"}</h3>${trackerHtml(o)}${pay}${actionsHtml(o, true)}<div class="modal-actions one"><button class="btn" data-c="x">Close</button></div>`;
  }
  draw(); m.offs.push(D.on("zecorders", () => { if (!m.closed) draw(); }));
  m.body.addEventListener("click", async e => {
    const b = e.target.closest("[data-c]"); if (!b) { if (e.target.closest("[data-zec]")) m.close(); return; }
    if (b.dataset.c === "x") m.close();
    else { const o = find(id); if (!o) return; try { await navigator.clipboard.writeText(b.dataset.c === "a" ? o.addr : zatToZec(o.zat)); D.toast("Copied", { ttl: 1400 }); } catch { D.toast("Couldn't copy. Select the text instead.", { type: "error" }); } }
  });
};

Z.open = function ({ coin } = {}) {
  if (!base()) return D.toast("API not configured", { type: "error" });
  if (!W.pub) { D.toast("Connect your Solana wallet first. SOL is delivered there."); return W.openMenu(); }
  const recipient = W.pub, m = shell(), $ = s => m.body.querySelector(s);
  const st = { zat: 0, refund: D.store.get("zecRefund", ""), dry: null, err: "", seq: 0, timer: null, auto: true };
  m.offs.push(() => clearTimeout(st.timer));
  const slipTxt = () => { const S = D.settings.get(); return (S.slip || Math.max(1, Math.ceil(coin?.fee || 0) + 1)) + "%"; };
  const active = orders().filter(o => !o.hidden && isOpen(o) && o.recipient === recipient);
  m.body.innerHTML = `<h3 id="zt">Pay with ZEC</h3>
    ${active.length ? `<div class="note">You have ${active.length} order${active.length > 1 ? "s" : ""} in progress. Find ${active.length > 1 ? "them" : "it"} in the Activity pill at the bottom of the screen.</div>` : ""}
    <p class="hint">Send ZEC from <b>Zodl</b> (or any Zcash wallet). It is swapped to SOL by NEAR Intents and delivered to your connected Solana wallet <code>${esc(recipient.slice(0, 4))}…${esc(recipient.slice(-4))}</code>.</p>
    <div class="field"><div class="field-top"><span>You send</span></div><div class="field-row"><input id="zamt" inputmode="decimal" placeholder="0.0" autocomplete="off" aria-label="Amount of ZEC to send"><span class="unit">ZEC</span></div></div>
    <div class="field"><div class="field-top"><span>Refund address (transparent, starts with t1)</span></div><div class="field-row"><input id="zref" placeholder="t1…" autocomplete="off" spellcheck="false" aria-label="Zcash refund address"></div></div>
    <p class="hint">If the swap can't complete, ZEC is refunded here. In Zodl, open Receive and copy your <b>transparent</b> address. Double-check it: refunds can't be redirected later.</p>
    ${coin ? `<label class="chk"><input type="checkbox" id="zauto" checked> Automatically buy $${esc(coin.symbol || "the coin")} with the SOL when it arrives. You approve in your wallet. Slippage ${esc(slipTxt())}; skipped if price impact is 5% or more.</label>` : ""}
    <div id="zq" class="qd" aria-live="polite"></div><div id="zerr"></div>
    <div class="modal-actions"><button class="btn" data-z="cancel">Cancel</button><button class="btn primary" data-z="go" disabled>Enter an amount</button></div>`;
  $("#zref").value = st.refund; $("#zamt").focus();
  const gate = () => { const b = $('[data-z="go"]'); if (!b) return; const t = !st.zat ? "Enter an amount" : !st.dry ? (st.err ? "Quote unavailable" : "Getting quote…") : !ZT.test(st.refund) ? "Add a refund address" : "Get payment details"; b.textContent = t; b.disabled = !(st.zat && st.dry && ZT.test(st.refund)); };
  const drawQuote = () => {
    const q = st.dry; if (!q) { $("#zq").innerHTML = ""; $("#zerr").innerHTML = st.err ? `<p class="hint err">${esc(st.err)}</p>` : ""; return; } $("#zerr").innerHTML = "";
    $("#zq").innerHTML = `<dl class="kv2"><div><dt>You receive (estimate)</dt><dd>${esc(q.amountOutFormatted)} SOL <small>${q.amountOutUsd ? "≈ $" + esc(Number(q.amountOutUsd).toFixed(2)) : ""}</small></dd></div>
      <div><dt>Minimum received</dt><dd>${esc((Number(q.minAmountOut) / 1e9).toFixed(6))} SOL</dd></div>
      <div><dt>Estimated time</dt><dd>about ${Math.max(1, Math.round(Number(q.timeEstimate || 0) / 60))} min after your ZEC confirms</dd></div></dl>
      <p class="hint">Price includes the swap fee and slippage up to 1%. The final amount is set when ZEC arrives.</p>`;
  };
  const sched = () => {
    clearTimeout(st.timer); const zat = st.zat, my = ++st.seq; st.dry = null; st.err = ""; drawQuote(); gate(); if (!zat) return;
    st.timer = setTimeout(async () => {
      try { const j = await post("/oneclick/quote", { dry: true, amountZat: String(zat), recipient, ...(ZT.test(st.refund) ? { refundTo: st.refund } : {}) }); if (my !== st.seq || m.closed) return; st.dry = check(j, zat, recipient, true); }
      catch (e) { if (my !== st.seq || m.closed) return; st.dry = null; st.err = apiMsg(e); }
      drawQuote(); gate();
    }, 450);
  };
  m.body.addEventListener("input", e => {
    if (e.target.id === "zamt") { let v = e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""); const i = v.indexOf("."); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, ""); if (v !== e.target.value) e.target.value = v; st.zat = toZat(v); sched(); }
    else if (e.target.id === "zref") { st.refund = e.target.value.trim(); gate(); }
    else if (e.target.id === "zauto") st.auto = e.target.checked;
  });
  m.body.addEventListener("click", async e => {
    const b = e.target.closest("[data-z]"); if (!b) return;
    if (b.dataset.z === "cancel") return m.close();
    if (b.dataset.z !== "go" || !st.zat || !ZT.test(st.refund)) return;
    b.disabled = true; b.textContent = "Creating swap…";
    try {
      const j = await post("/oneclick/quote", { dry: false, amountZat: String(st.zat), recipient, refundTo: st.refund });
      const q = check(j, st.zat, recipient, false); if (m.closed) return;
      D.store.set("zecRefund", st.refund);
      const o = { id: q.depositAddress, addr: q.depositAddress, zat: st.zat, recipient, refund: st.refund, mint: coin?.mint || null, symbol: coin?.symbol || "", auto: !!(coin && st.auto), deadline: q.deadline, created: Date.now(), stage: "deposit", note: "Waiting for your ZEC…" };
      save([o, ...orders().filter(x => x.id !== o.id)]); m.close(); Z.show(o.id);
    } catch (err) { $("#zerr").innerHTML = `<p class="hint err">${esc(apiMsg(err))}</p>`; gate(); }
  });
};
})();
