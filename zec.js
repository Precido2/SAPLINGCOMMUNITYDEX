// Pay with ZEC (from Zodl or any Zcash wallet). ZEC is swapped to SOL by NEAR Intents (1Click) and delivered to the
// connected Solana wallet; the normal Jupiter buy then continues from that SOL. The worker builds every 1Click request,
// so this file only sends an amount, the recipient and an optional refund address.
(() => {
"use strict";
const D = window.DEX, CFG = D.cfg, W = D.wallet, { esc } = D;
const Z = window.Zec = {};
const ZT = /^t[13][1-9A-HJ-NP-Za-km-z]{33}$/, B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const base = () => String(CFG.API || "").replace(/\/$/, "");
const zatToZec = z => (Number(z) / 1e8).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
const toZat = s => { s = String(s).trim(); if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return 0; const [i, f = ""] = s.split("."); return Number(i || "0") * 1e8 + Number((f + "00000000").slice(0, 8)); };
const apiMsg = e => { const m = String(e?.message || e); const j = m.match(/\{.*\}/); if (j) { try { const o = JSON.parse(j[0]); if (o.message) return String(o.message); } catch {} } return m.replace(/^HTTP \d+:\s*/, "") || "Request failed"; };
const post = (p, body) => D.fetchJson(base() + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), retries: 0, timeout: 15000 });
const get = p => D.fetchJson(base() + p, { retries: 1, timeout: 12000 });
const pend = () => D.store.get("zecPending", null), setPend = v => v ? D.store.set("zecPending", v) : D.store.del("zecPending");

// Validates the swap that 1Click returned before showing a deposit address: wrong amount or recipient means stop.
function check(j, zat, recipient, dry) {
  const q = j && j.quote, r = j && j.quoteRequest;
  if (!q || !r || String(q.amountIn) !== String(zat) || r.recipient !== recipient || r.destinationAsset !== "nep141:sol.omft.near" || r.originAsset !== "nep141:zec.omft.near") throw new Error("The quote didn't match your request, so it was discarded. Try again.");
  if (!dry && !ZT.test(q.depositAddress || "")) throw new Error("The quote returned an unexpected deposit address, so it was discarded.");
  return q;
}

Z.open = function ({ coin, onDone } = {}) {
  if (!base()) return D.toast("API not configured", { type: "error" });
  if (!W.pub) { D.toast("Connect your Solana wallet first. SOL is delivered there."); return W.openMenu(); }
  const recipient = W.pub, last = document.activeElement;
  const st = { zat: 0, refund: D.store.get("zecRefund", ""), quote: null, dry: null, err: "", seq: 0, timer: null, poll: null, live: null, closed: false };
  const modal = document.createElement("div"); modal.className = "modal-back";
  modal.innerHTML = `<div class="modal zec" role="dialog" aria-modal="true" aria-labelledby="zt"><div class="zec-body"></div></div>`;
  const body = modal.querySelector(".zec-body"), $ = s => body.querySelector(s);
  const close = () => { st.closed = true; clearTimeout(st.timer); clearInterval(st.poll); modal.remove(); document.removeEventListener("keydown", onKey); last?.focus?.(); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.body.append(modal); document.addEventListener("keydown", onKey);
  modal.addEventListener("click", e => { if (e.target === modal) close(); });

  // ---- step 1: amount + refund address ----
  function setup() {
    clearInterval(st.poll);
    body.innerHTML = `<h3 id="zt">Pay with ZEC</h3>
      <p class="hint">Send ZEC from <b>Zodl</b> (or any Zcash wallet). It is swapped to SOL by NEAR Intents and delivered to your connected Solana wallet <code>${esc(recipient.slice(0, 4))}…${esc(recipient.slice(-4))}</code>. Then you buy ${coin ? "$" + esc(coin.symbol || "the coin") : "the coin"} with that SOL on the normal Buy panel.</p>
      <div class="field"><div class="field-top"><span>You send</span></div><div class="field-row"><input id="zamt" inputmode="decimal" placeholder="0.0" autocomplete="off" aria-label="Amount of ZEC to send"><span class="unit">ZEC</span></div></div>
      <div class="field"><div class="field-top"><span>Refund address (transparent, starts with t1)</span></div><div class="field-row"><input id="zref" placeholder="t1…" autocomplete="off" spellcheck="false" aria-label="Zcash refund address"></div></div>
      <p class="hint">If the swap can't complete, ZEC is refunded here. In Zodl, open Receive and copy your <b>transparent</b> address. Double-check it: refunds can't be redirected later.</p>
      <div id="zq" class="qd" aria-live="polite"></div><div id="zerr"></div>
      <div class="modal-actions"><button class="btn" data-z="cancel">Cancel</button><button class="btn primary" data-z="go" disabled>Enter an amount</button></div>`;
    $("#zref").value = st.refund; $("#zamt").value = st.zat ? zatToZec(st.zat) : "";
    $("#zamt").focus(); drawQuote(); gate();
  }
  function gate() {
    const b = $('[data-z="go"]'); if (!b) return;
    const okRef = ZT.test(st.refund);
    const t = !st.zat ? "Enter an amount" : !st.dry ? (st.err ? "Quote unavailable" : "Getting quote…") : !okRef ? "Add a refund address" : "Get payment details";
    b.textContent = t; b.disabled = !(st.zat && st.dry && okRef);
  }
  function drawQuote() {
    const q = st.dry; if (!$("#zq")) return;
    if (!q) { $("#zq").innerHTML = ""; $("#zerr").innerHTML = st.err ? `<p class="hint err">${esc(st.err)}</p>` : ""; return; }
    $("#zerr").innerHTML = "";
    $("#zq").innerHTML = `<dl class="kv2"><div><dt>You receive (estimate)</dt><dd>${esc(q.amountOutFormatted)} SOL <small>${q.amountOutUsd ? "≈ $" + esc(Number(q.amountOutUsd).toFixed(2)) : ""}</small></dd></div>
      <div><dt>Minimum received</dt><dd>${esc((Number(q.minAmountOut) / 1e9).toFixed(6))} SOL</dd></div>
      <div><dt>You send</dt><dd>${esc(q.amountInFormatted)} ZEC <small>${q.amountInUsd ? "≈ $" + esc(Number(q.amountInUsd).toFixed(2)) : ""}</small></dd></div>
      <div><dt>Estimated time</dt><dd>about ${Math.max(1, Math.round(Number(q.timeEstimate || 0) / 60))} min after your ZEC confirms</dd></div></dl>
      <p class="hint">Price includes the swap fee and slippage up to 1%. The final amount is set when ZEC arrives.</p>`;
  }
  function sched() {
    clearTimeout(st.timer); const zat = st.zat, my = ++st.seq; st.dry = null; st.err = ""; drawQuote(); gate();
    if (!zat) return;
    st.timer = setTimeout(async () => {
      try {
        const j = await post("/oneclick/quote", { dry: true, amountZat: String(zat), recipient, ...(ZT.test(st.refund) ? { refundTo: st.refund } : {}) });
        if (my !== st.seq || st.closed) return;
        st.dry = check(j, zat, recipient, true);
      } catch (e) { if (my !== st.seq || st.closed) return; st.dry = null; st.err = apiMsg(e); }
      drawQuote(); gate();
    }, 450);
  }

  // ---- step 2: pay from Zodl ----
  function pay(rec) {
    const uri = `zcash:${rec.addr}?amount=${zatToZec(rec.zat)}`;
    let qr = ""; try { const q = window.qrcode(0, "M"); q.addData(uri); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch {}
    body.innerHTML = `<h3 id="zt">Send ${esc(zatToZec(rec.zat))} ZEC</h3>
      <ol class="zsteps"><li>Open <b>Zodl</b> and tap <b>Send</b> (or scan the QR below).</li><li>Paste the address and send <b>exactly ${esc(zatToZec(rec.zat))} ZEC</b>.</li><li>Keep this window open. We'll show when SOL arrives.</li></ol>
      <div class="zqr">${qr ? `<div class="zqr-img" role="img" aria-label="QR code with the deposit address and amount">${qr}</div>` : ""}</div>
      <div class="field"><div class="field-top"><span>Deposit address (transparent)</span><button class="link" data-z="copy-a">Copy</button></div><div class="zaddr" id="zaddr">${esc(rec.addr)}</div></div>
      <div class="field"><div class="field-top"><span>Amount</span><button class="link" data-z="copy-n">Copy</button></div><div class="zaddr">${esc(zatToZec(rec.zat))} ZEC</div></div>
      <div class="note warn">This address is <b>transparent</b>, so this payment is visible on the Zcash chain. It is valid for this one swap only. Sending a different amount, or sending after ${esc(new Date(rec.deadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}, can leave the swap incomplete and trigger a refund to your refund address.</div>
      <div id="zstat" class="zstat" aria-live="polite"></div>
      <div class="modal-actions"><button class="btn" data-z="back">Start over</button><button class="btn" data-z="cancel">Close</button></div>`;
    status(rec); st.poll = setInterval(() => status(rec), 6000);
  }
  const LABEL = { PENDING_DEPOSIT: ["Waiting for your ZEC…", "active"], KNOWN_DEPOSIT_TX: ["ZEC seen on the network. Waiting for confirmations…", "active"], PROCESSING: ["ZEC received. Swapping to SOL…", "active"], INCOMPLETE_DEPOSIT: ["Deposit is below the quoted amount. Send the missing ZEC or wait for a refund.", "warn"] };
  async function status(rec) {
    if (st.closed || st.live === rec.addr + ":busy") return; st.live = rec.addr + ":busy";
    let j; try { j = await get("/oneclick/status?depositAddress=" + encodeURIComponent(rec.addr)); } catch { st.live = null; return; }
    st.live = null; const el = $("#zstat"); if (!el || st.closed) return;
    const s = String(j.status || "");
    if (s === "SUCCESS") {
      clearInterval(st.poll); setPend(null); W.refresh();
      const d = j.swapDetails || {}, got = d.amountOutFormatted ? Number(d.amountOutFormatted) : null;
      const tx = d.destinationChainTxHashes?.[0], link = tx && D.safeUrl(tx.explorerUrl);
      el.innerHTML = `<div class="note good"><b>${got != null ? esc(got.toFixed(6)) + " SOL" : "Your SOL"} arrived in your wallet.</b>${link ? ` <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">View transaction</a>` : ""}</div>`;
      body.querySelector(".modal-actions").innerHTML = `<button class="btn" data-z="cancel">Close</button><button class="btn primary" data-z="buy">${coin ? "Buy $" + esc(coin.symbol || "coin") + " with SOL" : "Continue"}</button>`;
      st.got = got; D.toast("ZEC swap complete", { type: "success" });
    } else if (s === "REFUNDED" || s === "FAILED") {
      clearInterval(st.poll); setPend(null);
      el.innerHTML = `<div class="note bad"><b>${s === "REFUNDED" ? "The swap was refunded." : "The swap failed."}</b> ${s === "REFUNDED" ? "Your ZEC is returning to your refund address." : "If you sent ZEC, check your refund address or contact NEAR Intents support with the deposit address above."}</div>`;
    } else { const [t, c] = LABEL[s] || ["Checking status…", "active"]; el.innerHTML = `<div class="zpulse ${c}"><i></i>${esc(t)}</div>`; }
  }

  body.addEventListener("input", e => {
    if (e.target.id === "zamt") { let v = e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""); const i = v.indexOf("."); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, ""); if (v !== e.target.value) e.target.value = v; st.zat = toZat(v); sched(); }
    else if (e.target.id === "zref") { st.refund = e.target.value.trim(); gate(); }
  });
  body.addEventListener("click", async e => {
    const b = e.target.closest("[data-z]"); if (!b) return; const a = b.dataset.z;
    if (a === "cancel") close();
    else if (a === "back") { setPend(null); setup(); sched(); }
    else if (a === "copy-a" || a === "copy-n") { const r = pend(); if (!r) return; try { await navigator.clipboard.writeText(a === "copy-a" ? r.addr : zatToZec(r.zat)); D.toast("Copied", { ttl: 1400 }); } catch { D.toast("Couldn't copy. Select the text instead.", { type: "error" }); } }
    else if (a === "buy") { const got = st.got; close(); onDone?.(got); }
    else if (a === "go") {
      if (!st.zat || !ZT.test(st.refund)) return; b.disabled = true; b.textContent = "Creating swap…";
      try {
        const j = await post("/oneclick/quote", { dry: false, amountZat: String(st.zat), recipient, refundTo: st.refund });
        const q = check(j, st.zat, recipient); if (st.closed) return;
        D.store.set("zecRefund", st.refund);
        const rec = { addr: q.depositAddress, zat: st.zat, deadline: q.deadline, recipient, mint: coin?.mint || null, ts: Date.now() }; setPend(rec); pay(rec);
      } catch (err) { $("#zerr").innerHTML = `<p class="hint err">${esc(apiMsg(err))}</p>`; gate(); }
    }
  });

  // Resume an unfinished swap for this wallet (the page may have been reloaded after paying).
  const p = pend();
  if (p && p.recipient === recipient && ZT.test(p.addr) && B58.test(p.recipient) && Date.parse(p.deadline) > Date.now() - 6 * 3600 * 1000) { st.zat = p.zat; pay(p); } else { setPend(null); setup(); }
};
})();
