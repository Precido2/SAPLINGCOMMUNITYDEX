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
T.mount = function (c, host) {
  T.unmount(); host = host || D.$("#trade"); T.coin = c; if (!host || !c) return;
  const S0 = D.settings.get(), fee = c.fee || 0, $ = s => root.querySelector(s);
  const st = { side: "buy", dec: null, bal: null, accts: null, quote: null, quoteAt: 0, busy: false, sending: false, reviewing: false, seq: 0, slip: S0.slip || Math.max(1, Math.ceil(fee) + 1), cfg: S0, solUsd: null, noRoute: false, err: "", destroyed: false, pending: null };
  const off = [], root = document.createElement("div"); host.replaceChildren(root);
  const termUrl = D.safeUrl(CFG.TERMINAL + c.mint), pageUrl = D.safeUrl(CFG.COIN_PAGE + c.mint);
  root.innerHTML = `<div class="swap-head"><div class="seg sides" role="tablist"><button role="tab" data-s="buy" aria-selected="true">Buy</button><button role="tab" data-s="sell" aria-selected="false">Sell</button></div>
    <button class="icon-btn" data-a="adv" aria-label="Trade settings" aria-expanded="false" title="Trade settings"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></div>
    <div class="adv" id="adv" hidden>
      <div class="adv-row"><span>Slippage</span><div class="chips" id="slipchips"></div><label class="mini"><input id="slipc" inputmode="decimal" placeholder="Custom" autocomplete="off" aria-label="Custom slippage percent"><i>%</i></label></div>
      <div class="adv-row"><span>Priority fee</span><select id="prio" aria-label="Priority fee level"><option value="auto">Auto</option><option value="medium">Medium</option><option value="high">High</option><option value="veryHigh">Very high</option><option value="none">None</option></select>
        <label class="mini"><input id="cap" inputmode="decimal" autocomplete="off" aria-label="Maximum priority fee in SOL"><i>SOL max</i></label></div>
      <label class="chk"><input type="checkbox" id="direct"> Direct routes only (fewer hops, may find no route)</label>
      <label class="chk"><input type="checkbox" id="sim"> Simulate before sending</label>
      <p class="hint">Priority fees speed up inclusion when the network is busy. Higher slippage tolerance means worse fills are accepted.</p></div>
    <div class="pair"><span>${esc("SOL ⇄ $" + (c.symbol || short(c.mint)))}</span><button class="link" data-a="pick">Change coin</button></div>
    <div class="field"><div class="field-top"><span id="inlbl">You pay</span><button class="bal link" id="bal" data-a="max" type="button" disabled></button></div>
      <div class="field-row"><input id="amt" inputmode="decimal" placeholder="0.0" autocomplete="off" aria-label="Amount"><span class="unit" id="inunit">SOL</span></div><div class="sub" id="usdin"></div></div>
    <div class="chips" id="chips"></div>
    <div class="field out"><div class="field-top"><span>You receive (estimate)</span></div><div class="field-row"><output id="outv">–</output><span class="unit" id="outunit">$${esc(c.symbol)}</span></div><div class="sub" id="usdout"></div></div>
    <div id="quote" class="qd" aria-live="polite"></div><div id="warn"></div>
    <button class="btn zec-btn" id="zecbtn" data-a="zec" type="button">Pay with ZEC (Zodl)</button>
    <button class="btn primary wide" id="go" disabled>Enter an amount</button>
    <div id="status" aria-live="polite"></div>`;

  const buy = () => st.side === "buy", inDec = () => buy() ? 9 : st.dec, outDec = () => buy() ? st.dec : 9;
  const sym = "$" + (c.symbol || short(c.mint)), mints = () => buy() ? [SOL, c.mint] : [c.mint, SOL];
  const slipOK = () => st.slip >= 0.01 && st.slip <= 50;
  const rawIn = () => { const d = inDec(); return d == null ? 0n : toRaw($("#amt").value, d); };
  const impact = () => st.quote ? Number(st.quote.priceImpactPct) * 100 : 0;
  const feeText = () => { const s = st.cfg; return s.prio === "none" ? "≈ 0.000005 SOL" : s.prio === "auto" ? "0.000005 SOL + priority (auto)" : `0.000005 SOL + up to ${s.prioCap} SOL priority`; };

  function drawSettings() {
    $("#slipchips").innerHTML = [0.5, 1, 3, 5].map(v => `<button data-sl="${v}" aria-pressed="${st.slip === v}">${v}%</button>`).join("");
    $("#slipc").value = [0.5, 1, 3, 5].includes(st.slip) ? "" : st.slip;
    $("#prio").value = st.cfg.prio; $("#cap").value = st.cfg.prioCap; $("#cap").disabled = !["medium", "high", "veryHigh"].includes(st.cfg.prio);
    $("#direct").checked = st.cfg.direct; $("#sim").checked = st.cfg.simulate;
  }
  function drawSide() {
    $("#inlbl").textContent = buy() ? "You pay" : "You sell"; $("#inunit").textContent = buy() ? "SOL" : sym; $("#outunit").textContent = buy() ? sym : "SOL";
    $("#chips").innerHTML = buy() ? [0.1, 0.5, 1, 2].map(v => `<button data-v="${v}">${v} SOL</button>`).join("") : [25, 50, 75, 100].map(p => `<button data-p="${p}">${p === 100 ? "Max" : p + "%"}</button>`).join("");
    $("#zecbtn").hidden = !buy() || !window.Zec; drawBal();
  }
  function drawBal() {
    const b = $("#bal"); b.disabled = !W.pub;
    b.textContent = !W.pub ? "" : buy() ? (W.sol != null ? `Balance ${W.sol.toFixed(4)} SOL` : "") : (st.bal != null && st.dec != null ? `Balance ${fromRaw(st.bal, st.dec)} ${sym}` : "");
  }
  function go() { // button state is derived from one place so invalid submissions can't slip through
    const g = $("#go"), set = (t, dis, act) => { g.textContent = t; g.disabled = dis; g.dataset.act = act || ""; };
    if (!W.pub) return set("Connect wallet", false, "connect");
    if (st.busy) return set("Working…", true);
    const raw = rawIn(); if (raw <= 0n) return set("Enter an amount", true);
    if (!slipOK()) return set("Fix slippage", true);
    if (buy() && W.sol != null && Number(raw) / 1e9 > W.sol - RESERVE) return set("Not enough SOL", true);
    if (!buy() && st.bal != null && raw > st.bal) return set("Insufficient balance", true);
    if (st.noRoute) return set("No Jupiter route", true);
    if (!st.quote) return set(st.err ? "Quote unavailable" : "Getting quote…", true);
    if (impact() >= 50) return set("Price impact too high", true);
    set(`Review ${buy() ? "buy" : "sell"}`, false, "review");
  }
  function drawQuote() {
    const q = st.quote, w = [];
    if (st.noRoute) { $("#quote").innerHTML = `<div class="note warn"><b>Jupiter has no route for this coin right now.</b> It may still be on Sapling's bonding curve, where trading goes through Sapling's own terminal.<div class="note-links">${termUrl ? `<a class="btn sm" href="${esc(termUrl)}" target="_blank" rel="noopener noreferrer">Open Sapling terminal</a>` : ""}${pageUrl ? `<a class="btn sm" href="${esc(pageUrl)}" target="_blank" rel="noopener noreferrer">Coin page</a>` : ""}</div></div>`; $("#outv").textContent = "–"; $("#usdout").textContent = ""; $("#usdin").textContent = ""; return; }
    if (!q) { $("#quote").innerHTML = st.err ? `<p class="hint err">${esc(st.err)}</p>` : ""; $("#outv").textContent = "–"; $("#usdout").textContent = ""; return; }
    const o = outDec(), inn = Number(q.inAmount) / 10 ** inDec(), out = Number(q.outAmount) / 10 ** o, pi = impact();
    const route = (q.routePlan || []).map(x => `${esc(x.swapInfo?.label || "?")}${x.percent < 100 ? " " + x.percent + "%" : ""}`).join(" → ") || "–";
    const rate = buy() ? `1 SOL ≈ ${D.num(out / inn, 2)} ${esc(sym)}` : `1 ${esc(sym)} ≈ ${D.sm(out / inn)} SOL`;
    $("#outv").textContent = fromRaw(q.outAmount, o);
    const solAmt = buy() ? inn : out; $("#usdin").textContent = st.solUsd && buy() ? "≈ " + D.usd(inn * st.solUsd) : ""; $("#usdout").textContent = st.solUsd && !buy() ? "≈ " + D.usd(out * st.solUsd) : "";
    $("#quote").innerHTML = `<dl class="kv2"><div><dt>Rate</dt><dd>${rate}</dd></div><div><dt>Minimum received</dt><dd>${fromRaw(q.otherAmountThreshold, o)} ${buy() ? esc(sym) : "SOL"}</dd></div>
      <div><dt>Price impact</dt><dd class="${pi >= 5 ? "down" : pi >= 1 ? "warn" : ""}">${pi.toFixed(2)}%</dd></div><div><dt>Slippage</dt><dd>${st.slip}%</dd></div>
      <div><dt>Route</dt><dd>${route}</dd></div><div><dt>Network fee</dt><dd>${esc(feeText())}</dd></div><div><dt id="age"></dt><dd></dd></div></dl>`;
    if (pi >= 5) w.push(`<div class="note bad">High price impact: this trade moves the price about ${pi.toFixed(1)}%. A smaller amount costs less.</div>`);
    if (st.slip > 10) w.push(`<div class="note warn">Slippage above 10% accepts much worse fills and makes sandwich attacks easier.</div>`);
    if (fee && st.slip <= fee) w.push(`<div class="note warn">This coin pays ${fee}% of every trade to holders. Slippage at or below that can make the swap fail.</div>`);
    if (buy() && st.accts === 0) w.push(`<p class="hint">First time holding this coin: the wallet may pay about 0.002 SOL of refundable token-account rent.</p>`);
    $("#warn").innerHTML = w.join("");
  }

  async function getQuote(silent) {
    const my = ++st.seq, raw = rawIn(); st.noRoute = false; st.err = "";
    if (raw <= 0n || !slipOK()) { st.quote = null; drawQuote(); return go(); }
    if (!silent) { st.quote = null; $("#quote").innerHTML = `<div class="skel-lines"><i></i><i></i><i></i></div>`; go(); }
    try {
      const [i, o] = mints(), p = new URLSearchParams({ inputMint: i, outputMint: o, amount: raw.toString(), slippageBps: String(Math.round(st.slip * 100)), restrictIntermediateTokens: "true" });
      if (st.cfg.direct) p.set("onlyDirectRoutes", "true");
      const j = await D.fetchJson(`${CFG.JUP}/quote?${p}`, { timeout: 9000 });
      if (my !== st.seq || st.destroyed) return;
      if (!j.outAmount) throw new Error(j.error || "No route");
      st.quote = j; st.quoteAt = Date.now();
    } catch (e) {
      if (my !== st.seq || st.destroyed) return;
      st.quote = null;
      if (isNoRoute(e.message)) st.noRoute = true; else st.err = e.status === 429 ? "Too many quote requests. Wait a few seconds." : e.timeout ? "Quote timed out. Retrying shortly." : "Couldn't get a quote. Check your connection and try again.";
    }
    drawQuote(); go();
  }
  const sched = (() => { let t; return () => { clearTimeout(t); t = setTimeout(getQuote, 350); off.push(() => clearTimeout(t)); }; })();

  async function loadBal() {
    if (!W.pub) { st.bal = st.accts = null; drawBal(); return go(); }
    try { const r = await W.tokenBalance(c.mint); st.bal = r.raw; st.accts = r.accounts; } catch {}
    drawBal(); go();
  }
  function track(stage, msg, link) {
    const steps = [["wallet", "Approve in wallet"], ["sent", "Submitted"], ["confirmed", "Confirmed"]], idx = { wallet: 0, sent: 1, confirmed: 2, failed: 2, expired: 2, unknown: 2 }[stage];
    const li = steps.map(([k, l], i) => { let cl = i < idx ? "done" : i === idx ? (stage === "confirmed" ? "done" : stage === "failed" || stage === "expired" ? "fail" : stage === "unknown" ? "warn" : "active") : ""; if (i === 2 && ["failed", "expired"].includes(stage)) l = stage === "failed" ? "Failed" : "Expired"; return `<li class="${cl}">${l}</li>`; }).join("");
    const u = link && D.safeUrl(link);
    $("#status").innerHTML = `<div class="trk"><ol>${li}</ol><p class="${stage === "failed" || stage === "expired" ? "err" : ""}">${esc(msg)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">View on explorer</a>` : ""}</p></div>`;
  }

  // ---- review -> confirm -> send ----
  let modal = null, lastFocus = null;
  const closeModal = () => { modal?.remove(); modal = null; st.reviewing = false; lastFocus?.focus?.(); document.removeEventListener("keydown", esc2); };
  const esc2 = e => { if (e.key === "Escape" && modal && !st.sending) { closeModal(); st.busy = false; go(); } };
  async function review() {
    if (!W.pub) return W.openMenu();
    if (st.busy || st.sending) return;
    st.busy = true; go(); $("#status").innerHTML = "";
    try {
      const prev = st.quote, before = BigInt(prev.outAmount); await getQuote(true); st.busy = true;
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
    closeModal(); st.busy = true; st.quote = null; go(); track("wallet", "Waiting for your approval in the wallet…");
    let sig;
    try { sig = await W.submit(p.tx); }
    catch (e) { st.sending = st.busy = false; if (W.rejected(e)) $("#status").innerHTML = `<p class="muted">You rejected the request in your wallet. Nothing was sent.</p>`; else { $("#status").innerHTML = `<p class="err">${esc("The wallet couldn't send it: " + (e?.message || e))}</p>`; D.toast("Swap not sent", { type: "error" }); } getQuote(); return; }
    const link = D.ex.tx(sig), rec = { sig, ts: Date.now(), side: p.buy ? "buy" : "sell", mint: c.mint, symbol: c.symbol, pay: `${fromRaw(p.quote.inAmount, p.buy ? 9 : st.dec)} ${p.buy ? "SOL" : "$" + c.symbol}`, recv: `${fromRaw(p.quote.outAmount, p.buy ? st.dec : 9)} ${p.buy ? "$" + c.symbol : "SOL"} (quoted)`, wallet: p.pub, status: "submitted" };
    logTx(rec); track("sent", "Submitted. Waiting for confirmation…", link); D.toast("Swap submitted", { href: link, linkText: "Explorer", ttl: 4000 });
    const r = await watchTx(sig, p.sw.lastValidBlockHeight, () => {});
    const done = { confirmed: ["Confirmed on-chain.", "success", "Swap confirmed"], failed: [chainErr(r.err) + " No swap happened; only the network fee was spent.", "error", "Swap failed on-chain"], expired: ["The transaction expired before landing, so no funds moved.", "error", "Swap expired"], unknown: ["Still unconfirmed after 90 seconds. Check the explorer or your wallet history before retrying.", "info", "Swap status unknown"] }[r.s];
    logTx({ sig, status: r.s === "confirmed" ? (r.fin ? "finalized" : "confirmed") : r.s });
    if (!st.destroyed) track(r.s, done[0], link); D.toast(done[2], { type: done[1], href: link, linkText: "Explorer" });
    st.sending = st.busy = false;
    if (r.s === "confirmed") { W.refresh(); if (!st.destroyed) { $("#amt").value = ""; loadBal(); } }
    if (!st.destroyed) { drawQuote(); go(); }
  }

  // ---- events ----
  root.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { st.side = b.dataset.s; root.querySelectorAll(".sides button").forEach(x => x.setAttribute("aria-selected", x === b)); $("#amt").value = ""; st.quote = null; st.noRoute = false; drawSide(); drawQuote(); go(); }
    else if (b.dataset.v) { $("#amt").value = b.dataset.v; getQuote(); }
    else if (b.dataset.p && st.bal != null && st.dec != null) { const r = st.bal * BigInt(b.dataset.p) / 100n; $("#amt").value = rawStr(r, st.dec); getQuote(); }
    else if (b.dataset.a === "max") { if (buy()) { if (W.sol != null) { $("#amt").value = Math.max(0, Math.floor((W.sol - RESERVE) * 1e6) / 1e6).toString(); getQuote(); } } else if (st.bal != null && st.dec != null) { $("#amt").value = rawStr(st.bal, st.dec); getQuote(); } }
    else if (b.dataset.a === "adv") { const a = $("#adv"); a.hidden = !a.hidden; b.setAttribute("aria-expanded", String(!a.hidden)); }
    else if (b.dataset.a === "pick") D.emit("search:open");
    else if (b.dataset.a === "zec") window.Zec?.open({ coin: c, onDone: got => { const sol = got != null ? Math.max(0, Math.floor((Math.min(got, W.sol ?? got) - RESERVE) * 1e6) / 1e6) : 0; if (sol > 0) { $("#amt").value = String(sol); getQuote(); } W.refresh(); } });
    else if (b.dataset.sl) { st.slip = Number(b.dataset.sl); drawSettings(); getQuote(); }
    else if (b.id === "go") { if (b.dataset.act === "connect") W.openMenu(); else if (b.dataset.act === "review") review(); }
  });
  $("#amt").addEventListener("input", e => { let v = e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""); const i = v.indexOf("."); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, ""); if (v !== e.target.value) e.target.value = v; st.quote = null; go(); sched(); });
  $("#slipc").addEventListener("input", e => { const n = Number(e.target.value.replace(",", ".")); st.slip = isFinite(n) && n > 0 ? n : 0; root.querySelectorAll("#slipchips button").forEach(x => x.setAttribute("aria-pressed", "false")); if (slipOK()) sched(); else { st.quote = null; $("#warn").innerHTML = `<div class="note bad">Slippage must be between 0.01% and 50%.</div>`; go(); } });
  $("#prio").addEventListener("change", e => { D.settings.set({ prio: e.target.value }); st.cfg = D.settings.get(); drawSettings(); drawQuote(); });
  $("#cap").addEventListener("change", e => { const n = Number(e.target.value); D.settings.set({ prioCap: isFinite(n) && n > 0 && n <= 0.1 ? n : 0.005 }); st.cfg = D.settings.get(); drawSettings(); drawQuote(); });
  $("#direct").addEventListener("change", e => { D.settings.set({ direct: e.target.checked }); st.cfg = D.settings.get(); getQuote(); });
  $("#sim").addEventListener("change", e => { D.settings.set({ simulate: e.target.checked }); st.cfg = D.settings.get(); });
  off.push(D.on("wallet", () => { loadBal(); drawBal(); go(); }));
  const tick = setInterval(() => { // quotes go stale quickly on thin coins: refresh while idle and show the countdown
    if (!D.visible() || st.busy || st.reviewing || !st.quote) return;
    const a = Math.floor((Date.now() - st.quoteAt) / 1000), el = $("#age"); if (el) el.textContent = a >= 15 ? "Refreshing quote…" : `Quote refreshes in ${15 - a}s`;
    if (a >= 15) getQuote(true);
  }, 1000);
  off.push(() => clearInterval(tick));
  T._off = () => { st.destroyed = true; off.forEach(f => f()); closeModal(); };

  drawSettings(); drawSide(); drawQuote(); go();
  D.solUsd().then(v => { st.solUsd = v; drawQuote(); });
  D.tokenMeta(c.mint).then(m => { st.dec = m.dec; drawSide(); loadBal(); }).catch(() => { st.err = "Couldn't load token info. Try again shortly."; drawQuote(); });
};
})();
