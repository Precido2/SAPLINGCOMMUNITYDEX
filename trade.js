(() => {
const CFG = window.DEX_CONFIG, $ = s => document.querySelector(s);
const SOL = "So11111111111111111111111111111111111111112";
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const short = a => a.slice(0,4)+"…"+a.slice(-4);
const T = window.Trade = { provider:null, pub:null, sol:null };
const rpc = (method, params) => fetch(CFG.RPC, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}) })
  .then(r => r.json()).then(j => { if (j.error) throw new Error(j.error.message); return j.result; });
const WALLETS = () => [
  { name:"Phantom", p: window.phantom?.solana?.isPhantom ? window.phantom.solana : null, url:"https://phantom.app/download" },
  { name:"Solflare", p: window.solflare?.isSolflare ? window.solflare : null, url:"https://solflare.com/download" }];

// ---- wallet ----
async function refreshSol() { try { T.sol = (await rpc("getBalance",[T.pub])).value/1e9; } catch { T.sol = null; } drawWallet(); }
async function connect(w) {
  try {
    const r = await w.p.connect();
    T.provider = w.p; T.pub = (r?.publicKey || w.p.publicKey).toString();
    localStorage.setItem("dex.wallet", w.name);
    closeMenu(); drawWallet(); refreshSol(); Trade.mount(Trade.coin);
  } catch (e) { menuMsg(e?.code === 4001 ? "Connection cancelled." : "Couldn't connect: " + (e?.message || e)); }
}
async function disconnect() { try { await T.provider?.disconnect(); } catch {} T.provider = T.pub = T.sol = null; localStorage.removeItem("dex.wallet"); closeMenu(); drawWallet(); Trade.mount(Trade.coin); }
function drawWallet() {
  const b = $("#wallet"); if (!b) return;
  b.textContent = T.pub ? `${short(T.pub)}${T.sol != null ? " · " + T.sol.toFixed(3) + " SOL" : ""}` : "Connect wallet";
}
function menuMsg(t) { const m=$("#wmenu"); m.hidden=false; m.innerHTML = `<p class="empty">${esc(t)}</p>`; }
function closeMenu() { $("#wmenu").hidden = true; }
function openMenu() {
  const m = $("#wmenu");
  if (!m.hidden) return closeMenu();
  m.hidden = false;
  if (T.pub) { m.innerHTML = `<button data-a="out">Disconnect</button>`; return; }
  m.innerHTML = WALLETS().map((w,i) => w.p ? `<button data-w="${i}">Connect ${w.name}</button>` : `<a href="${w.url}" target="_blank" rel="noopener">Get ${w.name}</a>`).join("");
}

// ---- trading ----
const decCache = {};
const decimals = async m => decCache[m] ??= (await rpc("getTokenSupply",[m])).value.decimals;
async function tokenBal(m) {
  const r = await rpc("getTokenAccountsByOwner",[T.pub,{mint:m},{encoding:"jsonParsed"}]);
  return r.value.reduce((s,a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
}
const toRaw = (s, d) => { const [i,f=""] = String(s).trim().split("."); if (!/^\d*$/.test(i+f) || !(i+f)) return 0n; return BigInt(i||"0") * 10n**BigInt(d) + BigInt((f+"0".repeat(d)).slice(0,d)); };
const fromRaw = (r, d, p=4) => { const n = Number(r)/10**d; return n.toLocaleString(undefined,{maximumFractionDigits: n < 1 ? Math.max(p,6) : p}); };

T.mount = function (c) {
  T.coin = c; const el = $("#trade"); if (!el || !c) return;
  const fee = c.holderRewards && c.taxBps ? c.taxBps/100 : 0;
  const st = { side:"buy", dec:null, bal:null, quote:null, busy:false, seq:0, timer:0 };
  el.innerHTML = `<h3>Trade</h3>
   <div class="tabs sides" role="tablist"><button role="tab" data-s="buy" aria-selected="true">Buy</button><button role="tab" data-s="sell" aria-selected="false">Sell</button></div>
   <label class="fld"><span id="inlbl">Spend (SOL)</span><input id="amt" inputmode="decimal" placeholder="0.0" autocomplete="off"></label>
   <div class="chips" id="chips"></div>
   <label class="fld"><span>Slippage</span><select id="slip">${[1,3,5,10,15].map(n=>`<option value="${n}" ${n===Math.max(1,Math.ceil(fee)+1)?"selected":""}>${n}%</option>`).join("")}</select></label>
   ${fee ? `<p class="hint">This coin pays ${fee}% of each trade to holders, so slippage defaults a little higher.</p>` : ""}
   <div class="quote" id="quote" aria-live="polite"></div>
   <button class="btn primary wide" id="go" disabled>Enter an amount</button>
   <p class="hint" id="status" aria-live="polite"></p>`;
  const q = s => el.querySelector(s);
  const side = () => st.side, mints = () => side()==="buy" ? [SOL, c.mint] : [c.mint, SOL];
  const setGo = (t, dis) => { const g=q("#go"); g.textContent=t; g.disabled=dis; };

  async function prep() {
    try { st.dec = await decimals(c.mint); } catch { q("#quote").textContent = "Couldn't read token info from the RPC. Try again."; return; }
    if (T.pub) try { st.bal = await tokenBal(c.mint); } catch {}
    drawChips();
  }
  function drawChips() {
    q("#chips").innerHTML = side()==="buy"
      ? [0.1,0.5,1,2].map(v=>`<button data-v="${v}">${v} SOL</button>`).join("")
      : (st.bal != null ? [25,50,100].map(p=>`<button data-p="${p}">${p}%</button>`).join("") + `<span class="hint">Balance ${fromRaw(st.bal, st.dec ?? 6)}</span>` : "");
    q("#inlbl").textContent = side()==="buy" ? "Spend (SOL)" : `Sell ($${c.symbol})`;
  }
  async function getQuote() {
    const my = ++st.seq; st.quote = null; const val = q("#amt").value;
    const inDec = side()==="buy" ? 9 : st.dec; const raw = inDec == null ? 0n : toRaw(val, inDec);
    if (raw <= 0n) { q("#quote").textContent = ""; return setGo(T.pub ? "Enter an amount" : "Connect wallet", !T.pub ? false : true); }
    q("#quote").textContent = "Getting quote…"; setGo("Getting quote…", true);
    try {
      const [i,o] = mints(); const bps = Number(q("#slip").value)*100;
      const r = await fetch(`${CFG.JUP}/quote?inputMint=${i}&outputMint=${o}&amount=${raw}&slippageBps=${bps}`);
      const j = await r.json(); if (my !== st.seq) return;
      if (!r.ok || j.error || !j.outAmount) throw new Error(j.error || j.message || "No route");
      st.quote = j;
      const outDec = side()==="buy" ? st.dec : 9;
      const route = [...new Set((j.routePlan||[]).map(x=>x.swapInfo?.label).filter(Boolean))].join(" → ");
      q("#quote").innerHTML = `<div class="kv"><div><span>You receive</span>${fromRaw(j.outAmount,outDec)} ${side()==="buy"?"$"+esc(c.symbol):"SOL"}</div><div><span>Minimum after slippage</span>${fromRaw(j.otherAmountThreshold,outDec)}</div><div><span>Price impact</span>${(Number(j.priceImpactPct)*100).toFixed(2)}%</div><div><span>Route</span>${esc(route||"–")}</div></div>`;
      setGo(T.pub ? (side()==="buy"?"Buy":"Sell")+` $${c.symbol}` : "Connect wallet", false);
    } catch (e) {
      if (my !== st.seq) return;
      q("#quote").innerHTML = `<p class="empty">No Jupiter route for this coin right now (${esc(e.message)}). It may still be on its bonding curve. <a href="${esc(CFG.TERMINAL+c.mint)}" target="_blank" rel="noopener">Trade it on Sapling's terminal</a>.</p>`;
      setGo("No route", true);
    }
  }
  async function exec() {
    if (!T.pub) return openMenu();
    if (!st.quote || st.busy) return;
    st.busy = true; setGo("Confirm in your wallet…", true); const s = q("#status"); s.textContent = "";
    try {
      const sw = await fetch(`${CFG.JUP}/swap`, { method:"POST", headers:{"content-type":"application/json"},
        body: JSON.stringify({ quoteResponse: st.quote, userPublicKey: T.pub, dynamicComputeUnitLimit:true, prioritizationFeeLamports:"auto" }) }).then(r=>r.json());
      if (!sw.swapTransaction) throw new Error(sw.error || sw.message || "Jupiter didn't return a transaction");
      const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), ch => ch.charCodeAt(0)));
      const { signature } = await T.provider.signAndSendTransaction(tx);
      s.innerHTML = `Sent. <a href="https://solscan.io/tx/${esc(signature)}" target="_blank" rel="noopener">View on Solscan</a>. Waiting for confirmation…`;
      for (let n = 0; n < 20; n++) {
        await new Promise(r => setTimeout(r, 1500));
        let v; try { v = (await rpc("getSignatureStatuses",[[signature]])).value[0]; } catch { continue; } // a flaky RPC must not report a sent swap as failed
        if (v?.err) throw new Error("The transaction failed on-chain (often slippage). Try a higher slippage.");
        if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) { s.innerHTML = `Done. <a href="https://solscan.io/tx/${esc(signature)}" target="_blank" rel="noopener">View on Solscan</a>.`; break; }
      }
      if (!/Done\./.test(s.textContent)) s.innerHTML = `Sent. Confirmation is taking a while, so check <a href="https://solscan.io/tx/${esc(signature)}" target="_blank" rel="noopener">Solscan</a> or your wallet history.`;
      refreshSol(); st.bal = await tokenBal(c.mint).catch(()=>st.bal); drawChips();
    } catch (e) { s.textContent = e?.code === 4001 ? "You rejected the request in your wallet." : "Swap failed: " + (e?.message || e); }
    st.busy = false; getQuote();
  }
  const sched = () => { clearTimeout(st.timer); st.timer = setTimeout(getQuote, 400); };
  q("#amt").addEventListener("input", sched);
  q("#slip").addEventListener("change", getQuote);
  q("#go").addEventListener("click", () => st.quote ? exec() : (!T.pub && openMenu()));
  el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { st.side = b.dataset.s; el.querySelectorAll(".sides button").forEach(x=>x.setAttribute("aria-selected", x===b)); q("#amt").value=""; drawChips(); getQuote(); }
    if (b.dataset.v) { q("#amt").value = b.dataset.v; getQuote(); }
    if (b.dataset.p && st.bal != null) { const r = st.bal * BigInt(b.dataset.p) / 100n; q("#amt").value = (Number(r)/10**st.dec).toFixed(st.dec).replace(/\.?0+$/,""); getQuote(); }
  });
  setGo(T.pub ? "Enter an amount" : "Connect wallet", !!T.pub);
  prep();
};

document.addEventListener("click", e => {
  if (e.target.closest("#wallet")) return openMenu();
  const b = e.target.closest("#wmenu [data-w],#wmenu [data-a]");
  if (b?.dataset.w) connect(WALLETS()[b.dataset.w]); else if (b) disconnect();
  else if (!e.target.closest("#wmenu")) closeMenu();
});
window.addEventListener("load", async () => { // reconnect silently if the user approved this site before
  const saved = localStorage.getItem("dex.wallet"), w = WALLETS().find(x => x.name === saved && x.p);
  if (w) try { const r = await w.p.connect({ onlyIfTrusted: true }); T.provider = w.p; T.pub = r.publicKey.toString(); drawWallet(); refreshSol(); } catch {}
  drawWallet();
});
})();
