// Trading terminal (#/trade/<mint>) and token detail page (#/token/<mint>): chart, stats, trades, pools, holders, swap.
(() => {
"use strict";
const D = window.DEX, CFG = D.cfg, M = D.market, { $, esc, short, usd, price, sm, num, chg, ago, date } = D, U = D.ui;
const V = window.Views = window.Views || {};
const TFS = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];
const UP = "#3dbd7d", DOWN = "#e5645d";

function tokenView(root, mint, term) {
  if (!D.isMint(mint)) { root.innerHTML = U.empty("That isn't a valid token address", "Pick a coin from Markets or search by name, ticker or mint.", `<a class="btn" href="#/markets">Open markets</a>`); return; }
  D.recent.addView(mint);
  const off = [], timers = []; let alive = true, ch = null, candle, line, vol;
  let c = D.coin(mint) || { mint, name: short(mint), symbol: "", mc: 0, vol: 0, fee: 0, stage: null, unknown: true };
  const st = { tf: TFS.includes(D.store.get("tf")) ? D.store.get("tf") : "1h", type: "candles", cur: "usd", log: false, vol: true, bars: [], agg: false, m1: [], meta: null, tab: "trades", trades: null, tradesErr: null, pools: undefined, holders: null, loaded: false, chartErr: null };
  const shareUrl = () => location.origin + location.pathname + "#/token/" + mint;
  const zec = () => M.zecUsd || 0;

  root.innerHTML = `<div class="term ${term ? "has-list" : ""}">${term ? `<aside class="tlist panel"><div class="tl-top"><input id="tlq" type="search" placeholder="Filter coins" aria-label="Filter coins" autocomplete="off"></div><div id="tl" class="tl-body"></div></aside>` : ""}
    <section class="tmain">
      <header class="thead panel" id="thead"></header>
      <div id="alertbox" class="panel" hidden></div>
      <details class="panel stats-d" id="statsd"><summary>Market stats</summary><div class="stats-grid" id="stats"></div></details>
      <div class="panel chartbox">
        <div class="ctool" id="ctool" role="toolbar" aria-label="Chart controls">
          <div class="tfs" role="group" aria-label="Timeframe">${TFS.map(t => `<button data-tf="${t}" aria-pressed="${t === st.tf}">${t}</button>`).join("")}</div>
          <div class="ctools"><button data-ct="type" aria-pressed="false" title="Toggle candles and line">Line</button><button data-ct="cur" aria-pressed="true" title="Show prices in USD or ZEC">USD</button><button data-ct="log" aria-pressed="false" title="Logarithmic price scale">Log</button><button data-ct="vol" aria-pressed="true" title="Show volume bars">Vol</button><button data-ct="fit" title="Fit all data">Fit</button><button data-ct="full" title="Full screen">⛶</button></div>
        </div>
        <div class="legend" id="legend" aria-live="off"></div>
        <div class="chart-wrap"><div id="chart"></div><div class="overlay" id="cov"><div class="loading" role="status"><span class="spin"></span><span>Loading chart…</span></div></div></div>
        <p class="hint cnote" id="cnote"></p>
      </div>
      <div class="panel tabs-panel"><div class="tabbar" role="tablist" id="tabbar">${[["trades", "Trades"], ["pools", "Pools & routing"], ["holders", "Top holders"], ["about", "About"]].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === "trades"}">${l}</button>`).join("")}</div><div id="tabbody" class="tabbody"></div></div>
    </section>
    <aside class="tside" id="tside"><div class="sheet-bar"><b>Trade $${esc(c.symbol || short(mint))}</b><button class="icon-btn" data-a="sheet-close" aria-label="Close trade panel">×</button></div><div class="panel swapbox" id="trade"></div></aside>
    <div class="sheet-back" data-a="sheet-close"></div>
  </div>
  <div class="mbar"><button class="btn up-b" data-a="sheet" data-side="buy">Buy</button><button class="btn down-b" data-a="sheet" data-side="sell">Sell</button></div>`;
  if (matchMedia("(min-width: 900px)").matches) $("#statsd", root).open = true;

  // ---------- derived values ----------
  const lastBar = () => { const b = st.m1.length ? st.m1 : st.bars; return b.length ? b[b.length - 1] : null; };
  const priceUsd = () => { const l = lastBar(); if (l && zec() && Date.now() / 1000 - l.time < 86400) return { usd: l.close * zec(), zec: l.close }; return c.priceUsd != null ? { usd: c.priceUsd, zec: null } : l && zec() ? { usd: l.close * zec(), zec: l.close } : null; };
  const change24 = () => c.chg24 != null ? { v: c.chg24, src: "DexScreener" } : st.m1.length ? { v: D.change24(st.m1), src: "candles" } : null;
  const link = (u, t, cls = "btn sm") => { u = D.safeUrl(u); return u ? `<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>` : ""; };

  function drawHead() {
    const p = priceUsd(), cg = change24(), mcap = c.mc || c.ds?.best?.marketCap || 0;
    $("#thead", root).innerHTML = `<div class="th-id">${D.avatar(c, "lg")}<div><h1>${esc(c.name)} <span class="sym">$${esc(c.symbol)}</span></h1>
      <div class="th-sub">${c.stage ? U.stage(c) : ""}${c.unknown ? `<span class="tag">Not listed by Sapling</span>` : ""}<button class="chip" data-a="copy" title="Copy mint address"><code>${esc(short(mint, 6, 6))}</code><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button></div></div></div>
      <div class="th-price"><b>${p ? price(p.usd) : "–"}</b><small>${p?.zec != null ? sm(p.zec) + " ZEC" : ""}</small>${cg && cg.v != null ? `<span title="Source: ${esc(cg.src)}">${chg(cg.v)} <i class="muted">24h</i></span>` : ""}</div>
      <div class="th-act">${U.star(mint)}<button class="icon-btn" data-a="alert" aria-label="Set price alert" title="Market cap alert"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg></button>
      <button class="icon-btn" data-a="share" aria-label="Share" title="Share"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg></button>
      <a class="icon-btn" href="#/compare/${esc(mint)}" aria-label="Compare" title="Compare with other coins"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></a>
      ${link(D.ex.token(mint), "Explorer")}</div>`;
    const prog = D.progress(c), mc = mcap, supply = st.meta?.supply, fdv = supply && p ? supply * p.usd : c.ds?.fdv ?? null;
    const cell = (k, v, t = "") => `<div ${t ? `title="${esc(t)}"` : ""}><span>${k}</span><b>${v}</b></div>`;
    $("#stats", root).innerHTML = cell("Market cap", mc ? usd(mc) : "–") + cell("FDV", fdv != null ? usd(fdv) : "–", "Total on-chain supply × current price") + cell("Liquidity", c.liq != null ? usd(c.liq) : st.pools === null || (c.ds === null && M.enriched) ? "No pools" : "–", "Combined liquidity across DEX pools (DexScreener)")
      + cell("24h volume", usd(c.vol)) + cell("Holders", c.holders != null ? num(c.holders, 0) : "–") + cell("Holder fee", c.fee ? `${c.fee}% of each trade, paid in ZEC` : "None") + cell("Launched", c.ts ? `${date(c.ts)} <small>(${ago(c.ts)} ago)</small>` : "–")
      + cell("Launch stage", c.stage ? esc(D.stageLabel(c.stage)) : "–") + (prog != null ? `<div class="wide-c"><span>Graduation progress</span><b>${Math.round(prog)}%</b><div class="bar"><i style="width:${prog}%"></i></div></div>` : "");
  }

  // ---------- chart ----------
  const fmt = { type: "custom", formatter: v => sm(v), minMove: 1e-12 };
  function initChart() {
    const box = $("#chart", root);
    if (!window.LightweightCharts) { setOverlay(U.err("The chart couldn't load. Check your connection and reload the page.", false)); return; }
    ch = LightweightCharts.createChart(box, { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: "#a0a8cb", fontFamily: "Geist, system-ui, sans-serif", fontSize: 12 },
      grid: { vertLines: { color: "rgba(255,255,255,.03)" }, horzLines: { color: "rgba(255,255,255,.045)" } }, rightPriceScale: { borderColor: "#2e3663", scaleMargins: { top: .08, bottom: .2 } },
      timeScale: { borderColor: "#2e3663", timeVisible: true, secondsVisible: false, rightOffset: 4 }, crosshair: { mode: 0, vertLine: { color: "#4a5490", labelBackgroundColor: "#273373" }, horzLine: { color: "#4a5490", labelBackgroundColor: "#273373" } },
      handleScroll: { pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, handleScale: { pinch: true, mouseWheel: true, axisPressedMouseMove: true } });
    candle = ch.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceFormat: fmt });
    line = ch.addLineSeries({ color: UP, lineWidth: 2, visible: false, priceFormat: fmt, lastValueVisible: true });
    vol = ch.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false });
    ch.priceScale("vol").applyOptions({ scaleMargins: { top: .84, bottom: 0 } });
    ch.subscribeCrosshairMove(p => { const d = p.time && p.seriesData.get(candle); legend(d || mapped().slice(-1)[0]); });
    off.push(() => { ch.remove(); ch = null; });
  }
  const mult = () => st.cur === "usd" && zec() ? zec() : 1;
  const mapped = () => st.bars.map(b => ({ time: b.time, open: b.open * mult(), high: b.high * mult(), low: b.low * mult(), close: b.close * mult() }));
  function legend(b) { $("#legend", root).innerHTML = b ? `<span>O <b>${sm(b.open)}</b></span><span>H <b>${sm(b.high)}</b></span><span>L <b>${sm(b.low)}</b></span><span>C <b class="${b.close >= b.open ? "up" : "down"}">${sm(b.close)}</b></span><i class="muted">${st.cur === "usd" && zec() ? "USD" : "ZEC"} · ${st.tf}</i>` : ""; }
  function applyData(fit) {
    if (!ch) return; const m = mapped(), hasVol = st.bars.some(b => b.volume != null);
    candle.setData(m); line.setData(m.map(b => ({ time: b.time, value: b.close })));
    vol.setData(hasVol ? st.bars.map(b => ({ time: b.time, value: b.volume || 0, color: b.close >= b.open ? "rgba(61,189,125,.4)" : "rgba(229,100,93,.4)" })) : []);
    candle.applyOptions({ visible: st.type === "candles" }); line.applyOptions({ visible: st.type === "line" }); vol.applyOptions({ visible: st.vol && hasVol });
    ch.priceScale("right").applyOptions({ mode: st.log ? 1 : 0 }); legend(m[m.length - 1]);
    $("#cnote", root).textContent = [st.agg ? `${st.tf} candles are built from Sapling's 1m candles.` : "", st.cur === "usd" ? "USD uses today's ZEC price for all bars." : "", !hasVol && m.length ? "Volume bars are hidden: Sapling's candle data has no volume field." : ""].filter(Boolean).join(" ");
    if (fit) ch.timeScale().fitContent();
  }
  const setOverlay = h => { const o = $("#cov", root); o.innerHTML = h || ""; o.hidden = !h; };
  async function loadBars(initial) {
    try {
      const r = await D.candles(mint, st.tf); if (!alive) return; st.bars = r.bars; st.agg = r.agg; st.chartErr = null;
      if (st.tf === "1m") st.m1 = r.bars;
      setOverlay(r.bars.length ? "" : U.empty("No trades yet", "The chart appears after the first trade."));
      applyData(initial); drawHead();
    } catch (e) { if (!alive) return; st.chartErr = e; if (!st.bars.length) setOverlay(U.err("Chart data isn't available right now.")); }
  }
  async function load1m() { try { const r = await D.candles(mint, "1m"); if (alive) { st.m1 = r.bars; drawHead(); } } catch {} }

  // ---------- tabs ----------
  const tabBody = () => $("#tabbody", root);
  async function loadTrades() {
    try { st.trades = await D.sap(`/api/coins/${encodeURIComponent(mint)}/trades?limit=50`, 6000); st.tradesErr = null; } catch (e) { st.tradesErr = e; }
    if (alive && st.tab === "trades") drawTab();
  }
  function tradesHtml() {
    if (st.tradesErr && !st.trades) return U.err("Trades aren't available right now.");
    if (!st.trades) return U.skel(5);
    const t = st.trades; if (!t.length) return U.empty("No trades yet", "Trades show up here as they happen.");
    const z = x => Number(x.quoteAmount) / 1e8, buys = t.filter(x => x.isBuy), bv = buys.reduce((s, x) => s + z(x), 0), sv = t.filter(x => !x.isBuy).reduce((s, x) => s + z(x), 0), tot = bv + sv || 1;
    return `<div class="tsum"><span><b class="up">${buys.length}</b> buys · <b class="down">${t.length - buys.length}</b> sells in the last ${t.length} trades</span><span>Buy volume ${bv.toFixed(3)} ZEC · Sell volume ${sv.toFixed(3)} ZEC</span><div class="split"><i style="width:${bv / tot * 100}%"></i></div></div>
      <div class="tw"><table class="dt"><thead><tr><th>Side</th><th class="r">Amount</th><th class="r">Value</th><th class="r">Time</th><th>Transaction</th></tr></thead><tbody>${t.map(x => `<tr><td class="${x.isBuy ? "up" : "down"}">${x.isBuy ? "Buy" : "Sell"}</td><td class="r">${z(x).toFixed(4)} ZEC</td><td class="r">${usd(Number(x.valueUsd))}</td><td class="r" title="${esc(new Date(x.blockTime).toLocaleString())}">${ago(Date.parse(x.blockTime) || x.blockTime)} ago</td><td>${x.signature ? `<a href="${esc(D.ex.tx(x.signature))}" target="_blank" rel="noopener noreferrer">${esc(short(x.signature))}</a>` : "–"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  async function loadPools() {
    try { const r = await D.pools([mint]); st.pools = r.get(mint) || null; if (st.pools) { const s = st.pools; Object.assign(c, { liq: s.liq, chg24: s.chg24 ?? c.chg24, priceUsd: s.priceUsd, ds: s, buys24: s.buys24, sells24: s.sells24 }); if (c.unknown) Object.assign(c, { name: s.name || c.name, symbol: s.symbol || c.symbol, imageUrl: s.info?.imageUrl, mc: s.best?.marketCap || c.mc, vol: c.vol || s.best?.volume?.h24 || 0 }); } } catch { st.pools = null; st.poolsErr = true; }
    if (alive) { if (stub && c.symbol && c.unknown) { stub = false; refreshTrade(); } drawHead(); if (st.tab === "pools" || st.tab === "about") drawTab(); }
  }
  function poolsHtml() {
    if (st.pools === undefined) return U.skel(4);
    const termUrl = D.safeUrl(CFG.TERMINAL + mint);
    if (!st.pools) return `<div class="note">${st.poolsErr ? "Pool data isn't available right now." : "No DEX pools are listed for this coin yet."} Coins still on Sapling's bonding curve trade through Sapling's terminal, not through a pool. Jupiter can only route coins that have pools.${termUrl ? `<div class="note-links"><a class="btn sm" href="${esc(termUrl)}" target="_blank" rel="noopener noreferrer">Open Sapling terminal</a></div>` : ""}</div>`;
    return `<p class="hint">Jupiter picks the best route across these pools at quote time. The swap panel shows the route it chose.</p><div class="tw"><table class="dt"><thead><tr><th>DEX</th><th>Pool</th><th class="r">Liquidity</th><th class="r hm">24h volume</th><th class="r hm">24h buys / sells</th><th class="r hm">Price</th></tr></thead><tbody>${st.pools.pools.slice(0, 12).map(p => `<tr><td>${esc(p.dexId || "–")}</td><td>${D.isMint(p.pairAddress) ? `<a href="${esc(D.safeUrl(p.url) || D.ex.acct(p.pairAddress))}" target="_blank" rel="noopener noreferrer">${esc(short(p.pairAddress))}</a>` : "–"} <small class="muted">${esc(p.quoteToken?.symbol || "")}</small></td><td class="r">${usd(p.liquidity?.usd)}</td><td class="r hm">${usd(p.volume?.h24)}</td><td class="r hm"><span class="up">${p.txns?.h24?.buys ?? 0}</span> / <span class="down">${p.txns?.h24?.sells ?? 0}</span></td><td class="r hm">${p.priceUsd ? price(Number(p.priceUsd)) : "–"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  async function loadHolders() {
    st.holders = undefined; drawTab();
    try { const [r, meta] = await Promise.all([D.rpc("getTokenLargestAccounts", [mint]), D.tokenMeta(mint)]); st.meta = meta; st.holders = r.value.slice(0, 15).map(x => ({ addr: x.address, ui: Number(x.uiAmountString ?? x.uiAmount) })); }
    catch (e) { st.holders = null; st.holdersErr = e.message; }
    if (alive && st.tab === "holders") drawTab();
  }
  function holdersHtml() {
    if (st.holders === undefined) return U.skel(5);
    if (!st.holders) return U.err(st.holdersErr || "Holder data isn't available right now.");
    const sup = st.meta?.supply;
    return `<p class="hint">Largest token accounts by balance. Pools and bonding-curve vaults appear here too, and one wallet can own several accounts. ${c.holders != null ? `Sapling reports ${num(c.holders, 0)} holders in total.` : ""}</p><div class="tw"><table class="dt"><thead><tr><th>#</th><th>Token account</th><th class="r">Balance</th><th class="r">% of supply</th></tr></thead><tbody>${st.holders.map((h, i) => `<tr><td>${i + 1}</td><td><a href="${esc(D.ex.acct(h.addr))}" target="_blank" rel="noopener noreferrer">${esc(short(h.addr, 6, 6))}</a></td><td class="r">${num(h.ui, 2)}</td><td class="r">${sup ? (h.ui / sup * 100).toFixed(2) + "%" : "–"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function aboutHtml() {
    const info = c.ds?.info || {}, links = [[CFG.COIN_PAGE + mint, "Sapling coin page"], [CFG.TERMINAL + mint, "Sapling terminal"], [CFG.DEXSCREENER || "https://dexscreener.com/solana/" + mint, "DexScreener"], [D.ex.token(mint), "Explorer"]];
    (info.websites || []).slice(0, 3).forEach(w => links.push([w.url, w.label || "Website"])); (info.socials || []).slice(0, 4).forEach(s => links.push([s.url, s.type ? s.type[0].toUpperCase() + s.type.slice(1) : "Social"]));
    [["website", "Website"], ["twitter", "X / Twitter"], ["telegram", "Telegram"]].forEach(([k, l]) => c[k] && links.push([/^https?:/.test(c[k]) ? c[k] : k === "twitter" ? "https://x.com/" + String(c[k]).replace(/^@/, "") : "", l]));
    const seen = new Set();
    return `<p class="about">${c.description ? esc(String(c.description).slice(0, 1200)) : `<span class="muted">Sapling doesn't provide a description for this coin.</span>`}</p>
      <div class="addr"><span>Mint address</span><code>${esc(mint)}</code><button class="btn sm" data-a="copy">Copy</button></div><div class="linkrow">${links.map(([u, t]) => { const s = D.safeUrl(u); if (!s || seen.has(s)) return ""; seen.add(s); return `<a class="btn sm" href="${esc(s)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`; }).join("")}</div>`;
  }
  function drawTab() {
    const b = tabBody(); if (!b) return;
    b.innerHTML = st.tab === "trades" ? tradesHtml() : st.tab === "pools" ? poolsHtml() : st.tab === "holders" ? holdersHtml() : aboutHtml();
  }

  // ---------- alerts ----------
  function drawAlerts() {
    const box = $("#alertbox", root), mine = D.alerts.list().filter(a => a.mint === mint);
    box.innerHTML = `<h3>Market cap alert</h3><p class="hint">Alerts check every ${Math.round((CFG.POLL_MS || 30000) / 1000)} seconds and only fire while this page is open in your browser.</p>
      <div class="alert-form"><select id="adir" aria-label="Direction"><option value="above">Rises above</option><option value="below">Falls below</option></select><label class="mini"><i>$</i><input id="aval" inputmode="decimal" placeholder="${c.mc ? Math.round(c.mc * 1.5) : "50000"}" autocomplete="off" aria-label="Market cap in USD"></label><button class="btn sm primary" data-a="alert-add">Add alert</button></div>
      ${mine.length ? `<ul class="alist">${mine.map(a => `<li>Market cap ${a.dir} <b>${usd(a.value)}</b><button class="link" data-rm="${esc(a.id)}">Remove</button></li>`).join("")}</ul>` : ""}`;
  }

  // ---------- terminal list ----------
  function drawList() {
    const el = $("#tl", root); if (!el) return; const q = $("#tlq", root)?.value || "";
    const l = U.sortBy(M.coins.filter(x => U.matches(x, q)), "vol", -1).slice(0, 80);
    el.innerHTML = l.length ? l.map(x => `<a href="#/trade/${esc(x.mint)}" class="tl-row ${x.mint === mint ? "on" : ""}">${D.avatar(x)}<span class="mn"><b>$${esc(x.symbol)}</b><small>${usd(x.mc)}</small></span>${x.chg24 != null ? chg(x.chg24) : `<small class="muted">${usd(x.vol)}</small>`}</a>`).join("") : `<p class="muted pad">${M.coins.length ? "No matches." : "Loading…"}</p>`;
  }

  // ---------- events ----------
  root.addEventListener("click", async e => {
    const b = e.target.closest("button,a"); if (!b) return;
    if (b.dataset.tf) { st.tf = b.dataset.tf; D.store.set("tf", st.tf); root.querySelectorAll("[data-tf]").forEach(x => x.setAttribute("aria-pressed", x === b)); st.bars = []; setOverlay(U.spin("Loading chart…")); loadBars(true); }
    else if (b.dataset.ct) { const k = b.dataset.ct;
      if (k === "type") { st.type = st.type === "candles" ? "line" : "candles"; b.textContent = st.type === "candles" ? "Line" : "Candles"; b.setAttribute("aria-pressed", st.type === "line"); applyData(false); }
      else if (k === "cur") { if (!zec() && st.cur === "zec") return D.toast("The ZEC/USD rate isn't available.", { ttl: 2500 }); st.cur = st.cur === "usd" ? "zec" : "usd"; b.textContent = st.cur === "usd" ? "USD" : "ZEC"; applyData(true); }
      else if (k === "log") { st.log = !st.log; b.setAttribute("aria-pressed", st.log); applyData(false); }
      else if (k === "vol") { st.vol = !st.vol; b.setAttribute("aria-pressed", st.vol); applyData(false); }
      else if (k === "fit") ch?.timeScale().fitContent();
      else if (k === "full") { const w = $(".chart-wrap", root); if (document.fullscreenElement) document.exitFullscreen(); else w.requestFullscreen?.().catch(() => D.toast("Full screen isn't available here.", { ttl: 2500 })); } }
    else if (b.dataset.tab) { st.tab = b.dataset.tab; root.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b)); if (st.tab === "holders" && st.holders == null && !st.holdersErr) loadHolders(); else if (st.tab === "holders" && st.holdersErr && !st.holders) { st.holdersErr = null; loadHolders(); } else drawTab(); }
    else if (b.dataset.a === "copy") D.copy(mint, "Mint address copied");
    else if (b.dataset.a === "share") { const u = shareUrl(); if (navigator.share) navigator.share({ title: `${c.name} on Sapling Community DEX`, url: u }).catch(() => {}); else D.copy(u, "Link copied"); }
    else if (b.dataset.a === "alert") { const a = $("#alertbox", root); a.hidden = !a.hidden; if (!a.hidden) drawAlerts(); }
    else if (b.dataset.a === "alert-add") { const v = Number($("#aval", root).value.replace(/[,$\s]/g, "")); if (!(v > 0)) return D.toast("Enter a market cap in USD.", { type: "error", ttl: 2500 });
      D.alerts.add({ mint, symbol: c.symbol, dir: $("#adir", root).value, value: v }); try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); } catch {} drawAlerts(); D.toast("Alert added", { type: "success", ttl: 2000 }); }
    else if (b.dataset.rm) { D.alerts.remove(b.dataset.rm); drawAlerts(); }
    else if (b.dataset.a === "sheet") { root.classList.add("sheet-open"); root.querySelector(`.sides [data-s="${b.dataset.side}"]`)?.click(); }
    else if (b.dataset.a === "sheet-close") root.classList.remove("sheet-open");
    else if (b.dataset.a === "retry") { e.stopPropagation(); loadBars(true); }
  });
  root.querySelector(".sheet-back")?.addEventListener("click", () => root.classList.remove("sheet-open"));
  $("#tlq", root)?.addEventListener("input", drawList);

  // The swap panel can mount before market data arrives (direct links): remount once the real coin is known.
  let stub = !!c.unknown;
  function refreshTrade() { const host = $("#trade", root); if (!host || ($("#amt", host)?.value || "")) return; window.Trade.mount(c, host); const t = $(".sheet-bar b", root); if (t) t.textContent = "Trade $" + (c.symbol || short(mint)); }

  // ---------- start ----------
  drawHead(); drawTab(); drawList(); initChart(); window.Trade.mount(c, $("#trade", root));
  loadBars(true); load1m(); loadTrades(); loadPools();
  D.tokenMeta(mint).then(m => { st.meta = m; drawHead(); }).catch(() => {});
  off.push(D.on("market", () => { const n = D.coin(mint); if (n) { c = n; if (stub) { stub = false; refreshTrade(); } } drawHead(); drawList(); }), D.on("alerts", () => !$("#alertbox", root).hidden && drawAlerts()));
  timers.push(setInterval(() => { if (!D.visible() || !root.isConnected) return; loadBars(false); loadTrades(); }, 12000));
  return () => { alive = false; timers.forEach(clearInterval); off.forEach(f => f()); window.Trade.unmount(); };
}

V.token = (root, ctx) => tokenView(root, ctx.parts[1], false);
V.trade = (root, ctx) => {
  let m = ctx.parts[1];
  if (!m) { const r = (() => { const rv = D.recent.views().find(x => D.coin(x)); return rv || M.coins.slice().sort((a, b) => b.mc - a.mc)[0]?.mint; })(); if (r) { location.replace("#/trade/" + r); return; }
    root.innerHTML = U.head("Trade", "Pick a coin to open the terminal.") + U.skel(6); const off = D.on("market", () => { off(); const x = M.coins.slice().sort((a, b) => b.mc - a.mc)[0]; if (x && location.hash.startsWith("#/trade")) location.replace("#/trade/" + x.mint); }); return off; }
  return tokenView(root, m, true);
};
})();
