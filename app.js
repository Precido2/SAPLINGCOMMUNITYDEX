(() => {
const CFG = window.DEX_CONFIG, $ = s => document.querySelector(s);
const TABS = [["all","All"],["orchard","Orchard"],["graduating","About to graduate"],["new","New"]];
const S = { tab:"all", q:"", sort:"mc", coins:[], zecUsd:0, sel:null, chart:null };
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usd = n => n == null ? "–" : n >= 1e6 ? "$"+(n/1e6).toFixed(2)+"M" : n >= 1e3 ? "$"+(n/1e3).toFixed(1)+"K" : "$"+Number(n).toFixed(n < 10 ? 2 : 0);
const short = m => m.slice(0,4)+"…"+m.slice(-4);
const get = p => fetch((CFG.PROXY||CFG.API) + p).then(r => { if(!r.ok) throw new Error(r.status); return r.json(); });
const notice = t => { const n=$("#notice"); n.hidden=!t; n.textContent=t||""; };

// Sapling returns amounts as strings in base units; ZEC has 8 decimals.
const norm = c => ({ ...c,
  mc: c.marketCapUsd ?? 0,
  vol: c.volumeUsd ?? c.volume24hUsd ?? (c.volume24hZec ? Number(c.volume24hZec)/1e8*S.zecUsd : 0),
  ts: c.launchedAt ? Date.parse(c.launchedAt) : 0 });

async function load() {
  try {
    const st = await get("/api/stats");
    S.zecUsd = st.zecUsd;
    $("#stats").innerHTML = `<span>ZEC <b>$${esc(Number(st.zecUsd).toFixed(2))}</b></span><span>24h volume <b>${usd(st.volume24hUsd)}</b></span><span>Coins <b>${esc(st.coinsLaunched)}</b></span>`;
    const tabs = ["orchard","graduating","new"];
    const sets = await Promise.all(tabs.map(t => get(`/api/coins?tab=${t}&limit=100`).catch(() => [])));
    const seen = new Map();
    sets.flat().forEach(c => seen.set(c.mint, c));
    if (!seen.size) throw new Error("empty");
    S.coins = [...seen.values()].map(norm);
    notice("");
  } catch (e) {
    S.zecUsd = DEX_SAMPLE.zecUsd;
    S.coins = DEX_SAMPLE.coins.map(norm);
    notice("Showing a saved snapshot. The browser couldn't reach Sapling's live API (usually CORS). Deploy worker/cors-proxy.js and set API in config.js to fix this.");
  }
  render();
  const m = location.hash.slice(1);
  if (m) select(m);
}

function visible() {
  const q = S.q.toLowerCase();
  let l = S.coins.filter(c => (S.tab==="all" || c.stage===S.tab) &&
    (!q || [c.name,c.symbol,c.mint].some(x => String(x||"").toLowerCase().includes(q))));
  const key = {mc:"mc",vol:"vol",new:"ts"}[S.sort];
  return l.sort((a,b) => b[key]-a[key]);
}

function render() {
  $("#tabs").innerHTML = TABS.map(([k,l]) => `<button role="tab" data-t="${k}" aria-selected="${S.tab===k}">${l}</button>`).join("");
  const l = visible();
  $("#rows").innerHTML = l.length ? l.map(c => `<tr tabindex="0" data-m="${esc(c.mint)}" aria-selected="${S.sel===c.mint}">
    <td><div class="coin">${c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="" loading="lazy">` : `<span class="ph"></span>`}
      <div>${esc(c.name)}<small>$${esc(c.symbol)}${c.venue?`<span class="tag">${esc(c.venue==="launchlab"?"LaunchLab":c.venue)}</span>`:""}</small></div></div></td>
    <td>${usd(c.mc)}</td><td>${usd(c.vol)}</td><td>${c.holderCount ?? "–"}</td>
    <td>${c.holderRewards && c.taxBps ? (c.taxBps/100)+"%" : "–"}</td></tr>`).join("")
    : `<tr><td colspan="5" class="empty">No coins match. Clear the search or switch tab.</td></tr>`;
}

async function select(mint) {
  S.sel = mint; location.hash = mint; render();
  const c = S.coins.find(x => x.mint===mint) || { mint, name: short(mint), symbol:"" };
  const d = $("#detail");
  d.innerHTML = `<h2>${esc(c.name)}</h2><div class="sub">$${esc(c.symbol)} · ${esc(c.mint)}</div>
    <div class="price" id="price">…</div>
    <div class="kv"><div><span>Market cap</span>${usd(c.mc)}</div><div><span>24h volume</span>${usd(c.vol)}</div>
    <div><span>Stage</span>${esc(c.stage||"–")}</div><div><span>Holder fee</span>${c.holderRewards&&c.taxBps?(c.taxBps/100)+"% paid in ZEC":"none"}</div></div>
    <div id="chart"></div>
    <div class="actions"><a class="btn primary" target="_blank" rel="noopener" href="${esc(CFG.TERMINAL+mint)}">Swap on Sapling terminal</a>
    <a class="btn" target="_blank" rel="noopener" href="${esc(CFG.COIN_PAGE+mint)}">Coin page</a>
    <a class="btn" target="_blank" rel="noopener" href="https://dexscreener.com/solana/${esc(mint)}">DexScreener</a>
    <a class="btn" target="_blank" rel="noopener" href="https://solscan.io/account/${esc(mint)}">Solscan</a></div>
    <div id="trade"></div>
    <h3>Recent trades</h3><table class="trades" id="trades"><tbody><tr><td class="empty">Loading…</td></tr></tbody></table>`;
  if (window.Trade) Trade.mount(c);
  try {
    const cd = await get(`/api/coins/${mint}/candles?interval=1m`);
    if (S.sel!==mint) return;
    const last = cd[cd.length-1];
    $("#price").textContent = last ? `${last.close.toExponential(3)} ZEC` : "–";
    if (window.LightweightCharts && cd.length) {
      const ch = LightweightCharts.createChart($("#chart"), { layout:{background:{color:"transparent"},textColor:"#a6abdc"}, grid:{vertLines:{visible:false},horzLines:{color:"#2e3585"}}, timeScale:{timeVisible:true}, autoSize:true });
      ch.addCandlestickSeries({ upColor:"#7be0b0", downColor:"#ff8a8a", borderVisible:false, wickUpColor:"#7be0b0", wickDownColor:"#ff8a8a",
        priceFormat:{type:"price",precision:12,minMove:1e-12} }).setData(cd.map(x => ({time:x.time,open:x.open,high:x.high,low:x.low,close:x.close})));
      ch.timeScale().fitContent();
    }
  } catch { $("#price").textContent = "–"; $("#chart").innerHTML = `<p class="empty">Chart unavailable. Open the Sapling terminal for live charts.</p>`; }
  try {
    const tr = await get(`/api/coins/${mint}/trades?limit=15`);
    if (S.sel!==mint) return;
    $("#trades").innerHTML = tr.map(t => `<tr><td class="${t.isBuy?"buy":"sell"}">${t.isBuy?"Buy":"Sell"}</td><td>${(Number(t.quoteAmount)/1e8).toFixed(4)} ZEC</td><td>${usd(t.valueUsd)}</td><td>${esc(new Date(t.blockTime).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}))}</td><td><a href="https://solscan.io/tx/${esc(t.signature)}" target="_blank" rel="noopener">${esc(short(t.signature))}</a></td></tr>`).join("") || `<tr><td class="empty">No trades yet.</td></tr>`;
  } catch { $("#trades").innerHTML = `<tr><td class="empty">Trades unavailable right now.</td></tr>`; }
}

$("#tabs").addEventListener("click", e => { const t=e.target.closest("[data-t]"); if(t){S.tab=t.dataset.t; render();} });
$("#q").addEventListener("input", e => { S.q=e.target.value; render(); });
$("#sort").addEventListener("change", e => { S.sort=e.target.value; render(); });
const pick = e => { const r=e.target.closest("[data-m]"); if(r) select(r.dataset.m); };
$("#rows").addEventListener("click", pick);
$("#rows").addEventListener("keydown", e => { if(e.key==="Enter") pick(e); });
load();
})();
