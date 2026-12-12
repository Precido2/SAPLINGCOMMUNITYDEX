// Lazy-loaded views: Analytics, Liquidity, Compare, Settings.
(() => {
"use strict";
const D = window.DEX, CFG = D.cfg, M = D.market, W = D.wallet, { $, esc, short, usd, price, num, chg, ago } = D, U = D.ui;
const V = window.Views = window.Views || {};
const hbars = (items, f = usd) => { const mx = Math.max(...items.map(i => i[1]), 1e-9); return items.length ? `<ul class="hbars">${items.map(([l, v, href]) => `<li><a ${href ? `href="${esc(href)}"` : ""}><span class="hl">${esc(l)}</span><span class="hb"><i style="width:${Math.max(2, v / mx * 100)}%"></i></span><span class="hv">${f(v)}</span></a></li>`).join("")}</ul>` : `<p class="muted pad">No data.</p>`; };
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

V.analytics = root => {
  const off = [];
  root.innerHTML = U.head("Analytics", "A snapshot of the Sapling market. Sapling's API doesn't expose historical totals, so charts show the current state, not a time series.") + `<div id="bn"></div><div id="ab"></div>`;
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    if (!M.coins.length) { $("#ab", root).innerHTML = `<div class="cards">${"<section class='panel card'><div class='skel-lines'><i></i><i></i><i></i><i></i></div></section>".repeat(4)}</div>`; return; }
    const l = M.coins.map(c => ({ ...c, tx24: (c.buys24 || 0) + (c.sells24 || 0) })), st = M.stats || {}, tot = l.reduce((s, c) => s + c.mc, 0), vol = st.volume24hUsd ?? l.reduce((s, c) => s + c.vol, 0);
    const holders = l.map(c => c.holders).filter(h => h != null), buys = l.reduce((s, c) => s + (c.buys24 || 0), 0), sells = l.reduce((s, c) => s + (c.sells24 || 0), 0), withPools = l.filter(c => c.liq > 0).length;
    const stages = {}; l.forEach(c => { const k = c.stage || "unknown"; (stages[k] ||= { n: 0, mc: 0 }).n++; stages[k].mc += c.mc; });
    const buckets = [["0–9", 0, 10], ["10–49", 10, 50], ["50–99", 50, 100], ["100–499", 100, 500], ["500+", 500, 1e12]].map(([n, a, b]) => [n, holders.filter(h => h >= a && h < b).length]);
    const top = (k, n = 8) => U.sortBy(l.filter(c => c[k] > 0), k, -1).slice(0, n).map(c => ["$" + c.symbol, c[k], "#/token/" + c.mint]);
    const gain = U.sortBy(l.filter(c => c.chg24 > 0), "chg24", -1).slice(0, 8).map(c => ["$" + c.symbol, c.chg24, "#/token/" + c.mint]);
    $("#ab", root).innerHTML = `<div class="stat-strip"><div><span>Coins listed</span><b>${num(st.coinsLaunched ?? l.length, 0)}</b><small>${l.length} loaded here</small></div><div><span>24h volume</span><b>${usd(vol)}</b></div><div><span>Combined market cap</span><b>${usd(tot)}</b></div><div><span>Median holders</span><b>${median(holders) != null ? num(median(holders), 0) : "–"}</b><small>${holders.length ? "max " + num(Math.max(...holders), 0) : ""}</small></div></div>
      <div class="cards"><section class="panel card"><header><h2>Volume by coin (24h)</h2></header>${hbars(top("vol"))}</section><section class="panel card"><header><h2>Market cap by coin</h2></header>${hbars(top("mc"))}</section>
      <section class="panel card"><header><h2>Top performers (24h)</h2></header>${M.enriched ? hbars(gain, v => D.pct(v)) : `<p class="muted pad">Loading 24h data…</p>`}</section>
      <section class="panel card"><header><h2>Market activity</h2></header>${buys + sells ? `<div class="tsum"><span><b class="up">${num(buys, 0)}</b> buys · <b class="down">${num(sells, 0)}</b> sells in 24h across pooled coins</span><div class="split"><i style="width:${buys / (buys + sells) * 100}%"></i></div></div>` : `<p class="muted pad">No 24h trade counts available (DexScreener).</p>`}<p class="hint pad">${withPools} of ${l.length} coins have DEX pools. The rest trade on Sapling's curve.</p></section>
      <section class="panel card"><header><h2>Stages</h2></header>${hbars(Object.entries(stages).map(([k, v]) => [`${D.stageLabel(k)} (${v.n})`, v.mc]))}</section>
      <section class="panel card"><header><h2>Holder distribution</h2></header>${hbars(buckets, v => num(v, 0) + " coins")}<p class="hint pad">Number of coins by holder count, from Sapling.</p></section></div>
      <section class="panel card"><header><h2>Data coverage</h2></header><div class="tw"><table class="dt"><thead><tr><th>Feature</th><th>Status</th><th>Source</th></tr></thead><tbody>
        ${[["Market cap, volume, holders, stage, holder fee", "Live", "Sapling API"], ["Candles and trades", "Live", "Sapling API (timeframes above 1m are built from 1m candles if not served natively)"], ["Liquidity, pools, 24h change, buy/sell counts", M.enriched && !M.enrichFailed ? "Live" : "Unavailable right now", "DexScreener"], ["Swaps and quotes", "Live", "Jupiter"], ["Wallet balances and history", "Live", "Solana RPC via the worker"], ["Token prices for portfolio", "Live", "Jupiter, DexScreener fallback"], ["Historical market-wide volume or market-cap series", "Not available", "Sapling doesn't expose it"], ["Profit and loss per token", "Not available", "No cost-basis data source"], ["Alerts when the page is closed", "Not available", "Needs a backend"]].map(([a, b, c]) => `<tr><td>${a}</td><td><span class="st ${/Live/.test(b) ? "st-confirmed" : "st-failed"}">${b}</span></td><td>${c}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  off.push(D.on("market", draw)); draw(); return () => off.forEach(f => f());
};

V.liquidity = root => {
  const off = []; let dex = "all", minL = 0;
  root.innerHTML = U.head("Liquidity", "Pools where Sapling coins trade on Solana DEXes.") + `<div class="note">This app doesn't run its own liquidity pools. Coins trade in pools on Raydium, Meteora and others, and Jupiter routes across them. Open a pool to add liquidity on that DEX.</div><div id="bn"></div><div id="lb"></div>`;
  function draw() {
    $("#bn", root).innerHTML = U.banner(); const b = $("#lb", root);
    if (!M.coins.length || !M.enriched) { b.innerHTML = M.enrichFailed ? U.err("Pool data from DexScreener is unavailable right now.") : U.skel(8); return; }
    const pools = M.coins.flatMap(c => (c.ds?.pools || []).map(p => ({ c, p }))), dexes = [...new Set(pools.map(x => x.p.dexId).filter(Boolean))].sort();
    const rows = pools.filter(x => (dex === "all" || x.p.dexId === dex) && (x.p.liquidity?.usd || 0) >= minL).sort((a, b) => (b.p.liquidity?.usd || 0) - (a.p.liquidity?.usd || 0)).slice(0, 100);
    const tl = pools.reduce((s, x) => s + (x.p.liquidity?.usd || 0), 0), none = M.coins.length - new Set(pools.map(x => x.c.mint)).size;
    b.innerHTML = `<div class="stat-strip"><div><span>Total pool liquidity</span><b>${usd(tl)}</b></div><div><span>Pools</span><b>${pools.length}</b></div><div><span>Coins with pools</span><b>${M.coins.length - none}</b></div><div><span>Coins without pools</span><b>${none}</b></div></div>
      <div class="filters-inline"><label class="fld2"><span>DEX</span><select id="ld"><option value="all">All</option>${dexes.map(d => `<option value="${esc(d)}" ${d === dex ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></label><label class="fld2"><span>Min liquidity</span><select id="lm">${[[0, "Any"], [1e3, "$1K"], [1e4, "$10K"], [1e5, "$100K"]].map(([v, l]) => `<option value="${v}" ${v === minL ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      ${rows.length ? `<div class="tw"><table class="dt"><thead><tr><th>Coin</th><th>DEX</th><th class="r">Liquidity</th><th class="r">24h volume</th><th class="r">24h buys / sells</th><th class="r">Price</th><th></th></tr></thead><tbody>${rows.map(({ c, p }) => `<tr data-href="#/token/${esc(c.mint)}" tabindex="0"><td>${U.coinCell(c)}</td><td>${esc(p.dexId || "–")}<small class="muted block">${esc(p.quoteToken?.symbol || "")}</small></td><td class="r">${usd(p.liquidity?.usd)}</td><td class="r">${usd(p.volume?.h24)}</td><td class="r"><span class="up">${p.txns?.h24?.buys ?? 0}</span> / <span class="down">${p.txns?.h24?.sells ?? 0}</span></td><td class="r">${p.priceUsd ? price(Number(p.priceUsd)) : "–"}</td><td>${D.safeUrl(p.url) ? `<a class="btn sm" href="${esc(D.safeUrl(p.url))}" target="_blank" rel="noopener noreferrer">Open pool</a>` : ""}</td></tr>`).join("")}</tbody></table></div>` : U.empty("No pools match", "Loosen the filters.")}`;
    $("#ld", root).onchange = e => { dex = e.target.value; draw(); }; $("#lm", root).onchange = e => { minL = Number(e.target.value); draw(); };
  }
  off.push(D.on("market", draw)); draw(); return () => off.forEach(f => f());
};

V.compare = (root, ctx) => {
  const off = []; let mints = (ctx.parts[1] || "").split(",").filter(D.isMint).slice(0, 4), tf = "1h", ch = null, alive = true, seq = 0;
  const COLORS = ["#3dbd7d", "#d8a73f", "#7b8fd1", "#c8704f"];
  root.innerHTML = U.head("Compare", "Put up to four coins side by side. The chart rebases each price to 100 at the start of the range.") + `<div class="panel card"><div class="cmp-pick"><input id="cq" type="search" placeholder="Add a coin by name, ticker or mint" autocomplete="off" aria-label="Add a coin"><div id="cr" class="cmp-res" hidden></div></div><div id="chips" class="chips-row"></div></div><div id="cb"></div>`;
  const setHash = () => history.replaceState(null, "", "#/compare/" + mints.join(","));
  function drawChips() { $("#chips", root).innerHTML = mints.map((m, i) => { const c = D.coin(m); return `<span class="chip" style="--cc:${COLORS[i]}"><i class="dot"></i>${esc(c ? "$" + c.symbol : short(m))}<button class="x" data-rm="${esc(m)}" aria-label="Remove">×</button></span>`; }).join(""); }
  function drawTable() {
    if (mints.length < 2) { $("#cb", root).innerHTML = U.empty("Pick at least two coins", "Search above, or select coins in Markets and press Compare."); return; }
    const cs = mints.map(m => D.coin(m) || { mint: m, name: short(m), symbol: "", mc: 0, vol: 0 }), rowsDef = [["Price", c => c.priceUsd != null ? price(c.priceUsd) : "–"], ["24h change", c => c.chg24 != null ? chg(c.chg24) : "–"], ["Market cap", c => usd(c.mc)], ["24h volume", c => usd(c.vol)], ["Liquidity", c => c.liq != null ? usd(c.liq) : "–"], ["Holders", c => c.holders != null ? num(c.holders, 0) : "–"], ["Holder fee", c => c.fee ? c.fee + "%" : "None"], ["Stage", c => esc(D.stageLabel(c.stage))], ["Age", c => c.ts ? ago(c.ts) : "–"]];
    $("#cb", root).innerHTML = `<section class="panel card"><header><h2>Performance</h2><div class="tfs">${["1h", "4h", "1D"].map(t => `<button data-tf="${t}" aria-pressed="${t === tf}">${t}</button>`).join("")}</div></header><div class="chart-wrap short"><div id="cc"></div><div class="overlay" id="cov"><div class="skel-chart"></div></div></div></section>
      <div class="tw"><table class="dt cmp"><thead><tr><th></th>${cs.map((c, i) => `<th class="r"><a href="#/token/${esc(c.mint)}" style="color:${COLORS[i]}">$${esc(c.symbol || short(c.mint))}</a></th>`).join("")}</tr></thead><tbody>${rowsDef.map(([k, f]) => `<tr><td class="muted">${k}</td>${cs.map(c => `<td class="r">${f(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    drawChart();
  }
  async function drawChart() {
    const my = ++seq; if (ch) { ch.remove(); ch = null; } const box = $("#cc", root); if (!box) return;
    if (!window.LightweightCharts) { $("#cov", root).innerHTML = U.err("Chart library failed to load.", false); return; }
    const res = await Promise.all(mints.map(m => D.candles(m, tf).then(r => r.bars).catch(() => []))); if (!alive || my !== seq || !$("#cc", root)) return;
    const have = res.filter(b => b.length > 1);
    if (!have.length) { $("#cov", root).innerHTML = U.empty("Not enough trades to chart", "These coins need at least two candles in this range."); return; }
    $("#cov", root).hidden = true;
    ch = LightweightCharts.createChart(box, { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: "#8d9b93", fontFamily: "Geist, system-ui, sans-serif", fontSize: 12 }, grid: { vertLines: { color: "rgba(255,255,255,.03)" }, horzLines: { color: "rgba(255,255,255,.045)" } }, rightPriceScale: { borderColor: "#222c27" }, timeScale: { borderColor: "#222c27", timeVisible: true } });
    const start = Math.max(...have.map(b => b[0].time));
    res.forEach((bars, i) => { const f = bars.filter(b => b.time >= start); if (f.length < 2) return; const base = f[0].close; ch.addLineSeries({ color: COLORS[i], lineWidth: 2, title: "$" + (D.coin(mints[i])?.symbol || ""), priceFormat: { type: "custom", formatter: v => v.toFixed(1), minMove: 0.01 } }).setData(f.map(b => ({ time: b.time, value: b.close / base * 100 }))); });
    ch.timeScale().fitContent();
  }
  function search() {
    const q = $("#cq", root).value, r = $("#cr", root);
    const l = q.trim() ? M.coins.filter(c => U.matches(c, q) && !mints.includes(c.mint)).slice(0, 6) : [];
    r.hidden = !l.length; r.innerHTML = l.map(c => `<button data-add="${esc(c.mint)}">${D.avatar(c)}<b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></button>`).join("");
  }
  $("#cq", root).addEventListener("input", search);
  root.addEventListener("click", e => {
    const a = e.target.closest("[data-add]"); if (a) { if (mints.length >= 4) return D.toast("Compare up to 4 coins.", { ttl: 2500 }); mints.push(a.dataset.add); $("#cq", root).value = ""; search(); setHash(); drawChips(); drawTable(); return; }
    const r = e.target.closest("[data-rm]"); if (r) { mints = mints.filter(m => m !== r.dataset.rm); setHash(); drawChips(); drawTable(); return; }
    const t = e.target.closest("[data-tf]"); if (t) { tf = t.dataset.tf; root.querySelectorAll("[data-tf]").forEach(x => x.setAttribute("aria-pressed", x === t)); drawChart(); }
  });
  off.push(D.on("market", () => { drawChips(); }));
  drawChips(); drawTable(); return () => { alive = false; off.forEach(f => f()); ch?.remove(); };
};

V.settings = root => {
  const off = [], S = D.settings.get();
  const sel = (id, label, opts, v) => `<label class="fld2"><span>${label}</span><select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select></label>`;
  root.innerHTML = U.head("Settings", "Saved in this browser. Nothing here is sent anywhere.") + `<div class="split-2"><section class="panel card grow"><header><h2>Trading defaults</h2></header><div class="fgrid one">
    ${sel("s-slip", "Default slippage", [[0, "Automatic (higher for coins with a holder fee)"], [0.5, "0.5%"], [1, "1%"], [3, "3%"], [5, "5%"], [10, "10%"]], S.slip)}
    ${sel("s-prio", "Priority fee", [["auto", "Auto"], ["medium", "Medium"], ["high", "High"], ["veryHigh", "Very high"], ["none", "None"]], S.prio)}
    <label class="fld2"><span>Max priority fee (SOL)</span><input id="s-cap" inputmode="decimal" value="${esc(S.prioCap)}" autocomplete="off"></label>
    <label class="chk"><input type="checkbox" id="s-direct" ${S.direct ? "checked" : ""}> Direct routes only</label><label class="chk"><input type="checkbox" id="s-sim" ${S.simulate ? "checked" : ""}> Simulate before sending</label>
    <p class="hint">Every swap still shows a review step and needs your approval in the wallet.</p></div></section>
    <section class="panel card grow"><header><h2>Local data</h2></header><div class="stack">
    <div class="rowb"><span>Watchlist (${D.watch.list().length})</span><button class="btn sm" data-c="watch">Clear</button></div><div class="rowb"><span>Alerts (${D.alerts.list().length})</span><button class="btn sm" data-c="alerts">Clear</button></div>
    <div class="rowb"><span>Recent searches and viewed coins</span><button class="btn sm" data-c="recent">Clear</button></div><div class="rowb"><span>Swap log from this app</span><button class="btn sm" data-c="txlog">Clear</button></div>
    <div class="rowb"><span>Browser notifications for alerts</span><button class="btn sm" data-c="notify">${"Notification" in window ? esc(Notification.permission === "granted" ? "Enabled" : "Enable") : "Unsupported"}</button></div>
    <div class="rowb"><span>Everything above and these settings</span><button class="btn sm danger" data-c="all">Reset all</button></div></div></section></div>
    <section class="panel card"><header><h2>Endpoints</h2></header><dl class="kv2"><div><dt>Sapling proxy</dt><dd><code>${esc(CFG.PROXY || CFG.API)}</code></dd></div><div><dt>Solana RPC relay</dt><dd><code>${esc(CFG.RPC)}</code></dd></div><div><dt>Swap API</dt><dd><code>${esc(CFG.JUP)}</code></dd></div><div><dt>Wallet</dt><dd>${W.pub ? esc(W.name + " · " + short(W.pub, 6, 6)) : "Not connected"}</dd></div></dl><p class="hint">Change these in <code>config.js</code>. This app never holds keys: Jupiter builds each transaction and your wallet signs it.</p></section>`;
  const save = () => { const cap = Number($("#s-cap", root).value); D.settings.set({ slip: Number($("#s-slip", root).value), prio: $("#s-prio", root).value, prioCap: cap > 0 && cap <= 0.1 ? cap : 0.005, direct: $("#s-direct", root).checked, simulate: $("#s-sim", root).checked }); D.toast("Saved", { ttl: 1200 }); };
  ["#s-slip", "#s-prio", "#s-cap", "#s-direct", "#s-sim"].forEach(i => $(i, root).addEventListener("change", save));
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-c]"); if (!b) return; const k = b.dataset.c;
    if (k === "notify") { try { const p = await Notification.requestPermission(); b.textContent = p === "granted" ? "Enabled" : "Enable"; } catch {} return; }
    if (!confirm(k === "all" ? "Reset watchlist, alerts, history and settings?" : "Clear this data?")) return;
    if (k === "watch") D.store.del("watch"); else if (k === "alerts") D.store.del("alerts"); else if (k === "txlog") D.store.del("txlog"); else if (k === "recent") { D.store.del("recentViews"); D.store.del("recentSearches"); }
    else if (k === "all") ["watch", "alerts", "txlog", "recentViews", "recentSearches", "settings", "tf"].forEach(x => D.store.del(x));
    D.emit("watch"); D.emit("alerts"); D.emit("rerender"); D.toast("Cleared", { ttl: 1500 });
  });
  return () => off.forEach(f => f());
};
})();
