// Shared UI helpers + discovery views: Explore, Markets, Trending, New Listings.
(() => {
"use strict";
const D = window.DEX, M = D.market, { $, esc, short, usd, price, num, chg, ago } = D;
const V = window.Views = window.Views || {};
const U = D.ui = {};

U.head = (t, sub, act = "") => `<div class="phead"><div><h1>${t}</h1>${sub ? `<p>${sub}</p>` : ""}</div><div class="pact">${act}</div></div>`;
U.spin = (t = "Loading…") => `<div class="loading" role="status"><span class="spin"></span><span>${t}</span></div>`;
U.skel = (n = 8) => `${U.spin()}<div class="skel-table" aria-hidden="true">${"<i></i>".repeat(Math.min(n, 5))}</div>`;
U.empty = (t, x, a = "") => `<div class="empty"><b>${t}</b><p>${x}</p>${a}</div>`;
U.err = (m, retry = true) => `<div class="empty err"><b>Couldn't load this</b><p>${esc(m)}</p>${retry ? `<button class="btn" data-a="retry">Try again</button>` : ""}</div>`;
U.star = m => `<button class="star ${D.watch.has(m) ? "on" : ""}" data-star="${esc(m)}" aria-label="Toggle watchlist" aria-pressed="${D.watch.has(m)}">★</button>`;
U.coinCell = c => `<div class="coin">${D.avatar(c)}<div><b>${esc(c.name)}</b><small>$${esc(c.symbol)}${c.venue ? `<span class="tag">${esc(c.venue === "launchlab" ? "LaunchLab" : c.venue)}</span>` : ""}</small></div></div>`;
U.stage = c => `<span class="stage s-${esc(String(c.stage || "x").replace(/[^a-z]/gi, ""))}">${esc(D.stageLabel(c.stage))}</span>`;
U.dash = '<span class="muted">–</span>';
U.banner = () => {
  const b = [];
  if (!M.live && M.loadedAt) b.push(`<div class="note warn"><b>Live data is temporarily unavailable.</b> Showing a saved snapshot from 11 Dec 2026. Prices and balances may be out of date.</div>`);
  if (M.live && M.enrichFailed) b.push(`<div class="note warn">Liquidity, pool and 24h change data is unavailable right now. Those columns show a dash.</div>`);
  return b.join("");
};
U.sortBy = (l, k, dir) => [...l].sort((a, b) => { const x = a[k], y = b[k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return typeof x === "string" ? dir * x.localeCompare(y) : dir * (x - y); });
U.matches = (c, q) => { q = q.trim().toLowerCase(); return !q || [c.name, c.symbol, c.mint].some(x => String(x || "").toLowerCase().includes(q)); };
const dim = v => v != null ? v : null;
U.COL = {
  star: { h: "", cls: "c-star", f: c => U.star(c.mint) },
  coin: { h: "Coin", sort: "name", cls: "c-coin", f: U.coinCell },
  price: { h: "Price", sort: "priceUsd", cls: "r", f: c => c.priceUsd != null ? price(c.priceUsd) : U.dash },
  chg: { h: "24h", sort: "chg24", cls: "r", f: c => c.chg24 != null ? chg(c.chg24) : U.dash },
  mc: { h: "Market cap", sort: "mc", cls: "r", f: c => usd(c.mc) },
  vol: { h: "24h volume", sort: "vol", cls: "r hm", f: c => usd(c.vol) },
  liq: { h: "Liquidity", sort: "liq", cls: "r hm", f: c => c.liq != null ? usd(c.liq) : U.dash },
  holders: { h: "Holders", sort: "holders", cls: "r hm", f: c => c.holders != null ? num(c.holders, 0) : U.dash },
  age: { h: "Age", sort: "ts", cls: "r hm", f: c => c.ts ? ago(c.ts) : U.dash },
  stage: { h: "Stage", sort: "stage", cls: "hm", f: U.stage },
  fee: { h: "Holder fee", sort: "fee", cls: "r hm", f: c => c.fee ? c.fee + "%" : U.dash },
  tx: { h: "24h trades", sort: "tx24", cls: "r hm", f: c => c.tx24 ? `<span class="up">${c.buys24 || 0}</span> / <span class="down">${c.sells24 || 0}</span>` : U.dash }
};
U.table = (cols, rows, o = {}) => `<div class="tw"><table class="dt"><thead><tr>${cols.map(c => `<th class="${c.cls || ""}" ${c.sort ? `data-sort="${c.sort}" tabindex="0" aria-sort="${o.sort === c.sort ? (o.dir > 0 ? "ascending" : "descending") : "none"}"` : ""}>${c.h}</th>`).join("")}</tr></thead>
  <tbody>${rows.map(r => `<tr tabindex="0" data-href="#/token/${esc(r.mint)}">${cols.map(c => `<td class="${c.cls || ""}">${c.f(r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const withTx = c => (c.tx24 = (c.buys24 || 0) + (c.sells24 || 0), c);
const all = () => M.coins.map(withTx);
const trend = c => c.vol > 0 && c.mc >= 1000 ? c.vol / c.mc : 0;
const mini = (l, f, empty = "Nothing here yet.") => l.length ? `<ul class="mini-list">${l.map(c => `<li><a href="#/token/${esc(c.mint)}">${D.avatar(c)}<span class="mn"><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span><span class="mv">${f(c)}</span></a></li>`).join("")}</ul>` : `<p class="muted pad">${empty}</p>`;
const skelCards = n => Array.from({ length: n }, () => `<section class="panel card"><div class="skel-lines"><i></i><i></i><i></i><i></i></div></section>`).join("");

V.explore = root => {
  const off = [];
  root.innerHTML = U.head("Explore", "Coins launched on Sapling, priced in USD with Jupiter and DexScreener data where available.") + `<div id="bn"></div><div class="stat-strip" id="strip"></div><div class="cards" id="cards"></div><section class="panel card" id="rv" hidden></section>`;
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    if (!M.coins.length) { $("#cards", root).innerHTML = skelCards(6); return; }
    const l = all(), st = M.stats || {}, tot = l.reduce((s, c) => s + c.mc, 0);
    $("#strip", root).innerHTML = [["ZEC price", M.zecUsd ? "$" + M.zecUsd.toFixed(2) : "–"], ["24h volume", usd(st.volume24hUsd ?? l.reduce((s, c) => s + c.vol, 0))], ["Coins launched", num(st.coinsLaunched ?? l.length, 0)], ["Combined market cap", usd(tot)]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
    const en = M.enriched, wait = en ? "No 24h change data yet." : "Loading 24h data…", ch = l.filter(c => c.chg24 != null);
    const sec = (t, href, body) => `<section class="panel card"><header><h2>${t}</h2><a href="${href}">View all</a></header>${body}</section>`;
    const price = c => `${c.priceUsd != null ? D.price(c.priceUsd) : usd(c.mc)}${c.chg24 != null ? " " + chg(c.chg24) : ""}`;
    const fmtMc = c => usd(c.mc), grads = l.filter(c => c.stage === "graduating");
    $("#cards", root).innerHTML = [
      sec("Trending", "#/trending", mini(U.sortBy(l.filter(trend), "vol", -1).sort((a, b) => trend(b) - trend(a)).slice(0, 5), c => `${usd(c.vol)} vol`)),
      sec("Top gainers", "#/trending/gainers", mini(U.sortBy(ch.filter(c => c.chg24 > 0), "chg24", -1).slice(0, 5), c => chg(c.chg24), wait)),
      sec("Top losers", "#/trending/losers", mini(U.sortBy(ch.filter(c => c.chg24 < 0), "chg24", 1).slice(0, 5), c => chg(c.chg24), wait)),
      sec("Highest volume", "#/markets?sort=vol", mini(U.sortBy(l, "vol", -1).slice(0, 5), c => usd(c.vol))),
      sec("Highest market cap", "#/markets", mini(U.sortBy(l, "mc", -1).slice(0, 5), fmtMc)),
      sec("New launches", "#/new", mini(U.sortBy(l.filter(c => c.ts), "ts", -1).slice(0, 5), c => ago(c.ts) + " ago")),
      sec("Approaching graduation", "#/new/graduating", mini(U.sortBy(grads, "mc", -1).slice(0, 5), c => { const p = D.progress(c); return p != null ? Math.round(p) + "%" : usd(c.mc); }, "No coins in this stage right now.")),
      sec("Recently graduated", "#/new/graduated", mini(U.sortBy(l.filter(D.isGraduated && (c => D.isGraduated(c) && c.ts)), "ts", -1).slice(0, 5), c => ago(c.ts) + " old")),
      sec("Most active", "#/trending/active", mini(U.sortBy(l.filter(c => c.tx24 > 0), "tx24", -1).slice(0, 5), c => num(c.tx24, 0) + " trades", wait))
    ].join("");
    const rec = D.recent.views().map(D.coin).filter(Boolean).slice(0, 6), rv = $("#rv", root);
    rv.hidden = !rec.length; if (rec.length) rv.innerHTML = `<header><h2>Recently viewed</h2></header>${mini(rec, c => usd(c.mc))}`;
  }
  off.push(D.on("market", draw)); draw();
  return () => off.forEach(f => f());
};

V.markets = (root, ctx) => {
  const off = [], q = ctx.q, F = { q: "", stage: q.get("stage") || "all", mc: 0, vol: 0, liq: 0, hold: 0, age: 0, fee: false, watch: false };
  let sort = ["mc", "vol", "liq", "chg24", "ts", "holders"].includes(q.get("sort")) ? q.get("sort") : "mc", dir = -1, shown = 50; const sel = new Set();
  const opts = (a, f) => a.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  root.innerHTML = U.head("Markets", "Sort and filter every Sapling coin.", `<button class="btn sm primary" id="cmp" hidden>Compare (<span id="cn">0</span>)</button>`) + `<div id="bn"></div>
    <details class="panel filters" id="flt"><summary>Filters</summary><div class="fgrid">
      <label class="fld2 wide-f"><span>Search</span><input id="fq" type="search" placeholder="Name, ticker or mint address" autocomplete="off"></label>
      <label class="fld2"><span>Stage</span><select id="fs"><option value="all">All stages</option><option value="new">New</option><option value="graduating">About to graduate</option><option value="orchard">Orchard</option><option value="bloom">Bloom</option></select></label>
      <label class="fld2"><span>Min market cap</span><select id="fmc">${opts([[0, "Any"], [1e3, "$1K"], [1e4, "$10K"], [1e5, "$100K"], [1e6, "$1M"]])}</select></label>
      <label class="fld2"><span>Min 24h volume</span><select id="fvol">${opts([[0, "Any"], [100, "$100"], [1e3, "$1K"], [1e4, "$10K"]])}</select></label>
      <label class="fld2"><span>Min liquidity</span><select id="fliq">${opts([[0, "Any"], [1e3, "$1K"], [1e4, "$10K"], [5e4, "$50K"]])}</select></label>
      <label class="fld2"><span>Min holders</span><select id="fh">${opts([[0, "Any"], [10, "10"], [50, "50"], [100, "100"], [500, "500"]])}</select></label>
      <label class="fld2"><span>Launched within</span><select id="fa">${opts([[0, "Any time"], [3600, "1 hour"], [86400, "24 hours"], [604800, "7 days"], [2592000, "30 days"]])}</select></label>
      <label class="chk"><input type="checkbox" id="ffee"> Holder fee only</label><label class="chk"><input type="checkbox" id="fw"> Watchlist only</label></div></details>
    <div id="mt"></div>`;
  $("#fs", root).value = F.stage; if (matchMedia("(min-width: 900px)").matches) $("#flt", root).open = true;
  const cols = [U.COL.star, { h: "", cls: "c-cmp hm", f: c => `<input type="checkbox" data-cmp="${esc(c.mint)}" aria-label="Select ${esc(c.name)} to compare" ${sel.has(c.mint) ? "checked" : ""}>` }, U.COL.coin, U.COL.price, U.COL.chg, U.COL.mc, U.COL.vol, U.COL.liq, U.COL.holders, U.COL.age, U.COL.stage];
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    if (!M.coins.length) { $("#mt", root).innerHTML = U.skel(10); return; }
    const w = new Set(D.watch.list()), now = Date.now();
    let l = all().filter(c => U.matches(c, F.q) && (F.stage === "all" || c.stage === F.stage) && c.mc >= F.mc && c.vol >= F.vol && (c.liq || 0) >= F.liq && (c.holders || 0) >= F.hold && (!F.age || (c.ts && now - c.ts <= F.age * 1000)) && (!F.fee || c.fee) && (!F.watch || w.has(c.mint)));
    l = U.sortBy(l, sort, dir);
    $("#mt", root).innerHTML = l.length ? `<p class="count">${l.length} coin${l.length === 1 ? "" : "s"}</p>${U.table(cols, l.slice(0, shown), { sort, dir })}${l.length > shown ? `<button class="btn wide-m" data-a="more">Show more (${l.length - shown})</button>` : ""}`
      : U.empty("No coins match these filters", "Loosen a filter or clear the search.", `<button class="btn" data-a="reset">Clear filters</button>`);
  }
  const set = (id, k, num) => $(id, root).addEventListener("input", e => { F[k] = num ? Number(e.target.value) : e.target.value; shown = 50; draw(); });
  set("#fq", "q"); set("#fs", "stage"); set("#fmc", "mc", 1); set("#fvol", "vol", 1); set("#fliq", "liq", 1); set("#fh", "hold", 1); set("#fa", "age", 1);
  $("#ffee", root).onchange = e => { F.fee = e.target.checked; draw(); }; $("#fw", root).onchange = e => { F.watch = e.target.checked; draw(); };
  const sortTh = th => { const k = th.dataset.sort; if (sort === k) dir = -dir; else { sort = k; dir = k === "name" ? 1 : -1; } draw(); };
  root.addEventListener("click", e => {
    const th = e.target.closest("th[data-sort]"); if (th) return sortTh(th);
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "more") { shown += 50; draw(); } else if (a === "reset") { Object.assign(F, { q: "", stage: "all", mc: 0, vol: 0, liq: 0, hold: 0, age: 0, fee: false, watch: false }); root.querySelectorAll(".filters select").forEach(s => s.value = s.options[0].value); $("#fq", root).value = ""; $("#ffee", root).checked = $("#fw", root).checked = false; draw(); }
    if (e.target.id === "cmp" || e.target.closest("#cmp")) location.hash = "#/compare/" + [...sel].join(",");
  });
  root.addEventListener("keydown", e => { const th = e.target.closest?.("th[data-sort]"); if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sortTh(th); } });
  root.addEventListener("change", e => { const m = e.target.dataset?.cmp; if (!m) return; if (e.target.checked) { if (sel.size >= 4) { e.target.checked = false; return D.toast("Compare up to 4 coins at a time.", { ttl: 2500 }); } sel.add(m); } else sel.delete(m);
    $("#cn", root).textContent = sel.size; $("#cmp", root).hidden = sel.size < 2; });
  off.push(D.on("market", draw), D.on("watch", draw)); draw();
  return () => off.forEach(f => f());
};

V.trending = (root, ctx) => {
  const off = [], tabs = [["trending", "Trending"], ["gainers", "Top gainers"], ["losers", "Top losers"], ["active", "Most active"]];
  let tab = tabs.some(t => t[0] === ctx.parts[1]) ? ctx.parts[1] : "trending";
  root.innerHTML = U.head("Trending", "Trending ranks coins by 24h volume relative to market cap. Gainers, losers and activity use 24h market data.") + `<div id="bn"></div><div class="seg wide" role="tablist" id="tt">${tabs.map(([k, l]) => `<button role="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join("")}</div><div id="tl"></div>`;
  const colsFor = { trending: [U.COL.star, U.COL.coin, U.COL.price, U.COL.chg, U.COL.mc, U.COL.vol, U.COL.liq, { h: "Vol / cap", cls: "r hm", f: c => (trend(c) * 100).toFixed(1) + "%" }], gainers: null, losers: null, active: null };
  const std = [U.COL.star, U.COL.coin, U.COL.price, U.COL.chg, U.COL.mc, U.COL.vol, U.COL.liq, U.COL.tx];
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    if (!M.coins.length) { $("#tl", root).innerHTML = U.skel(10); return; }
    const l = all(), needsDs = tab !== "trending";
    if (needsDs && !M.enriched) { $("#tl", root).innerHTML = U.skel(8); return; }
    let rows = tab === "trending" ? U.sortBy(l.filter(trend), "mc", 1).sort((a, b) => trend(b) - trend(a)) : tab === "gainers" ? U.sortBy(l.filter(c => c.chg24 > 0), "chg24", -1) : tab === "losers" ? U.sortBy(l.filter(c => c.chg24 < 0), "chg24", 1) : U.sortBy(l.filter(c => c.tx24 > 0), "tx24", -1);
    rows = rows.slice(0, 50);
    $("#tl", root).innerHTML = rows.length ? U.table(colsFor.trending && tab === "trending" ? colsFor.trending : std, rows) : U.empty("No data for this view", needsDs ? "DexScreener has no 24h data for these coins right now." : "No coins have traded in the last 24 hours.");
  }
  root.addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) { tab = b.dataset.t; history.replaceState(null, "", "#/trending" + (tab === "trending" ? "" : "/" + tab)); root.querySelectorAll("#tt button").forEach(x => x.setAttribute("aria-selected", x === b)); draw(); } });
  off.push(D.on("market", draw)); draw();
  return () => off.forEach(f => f());
};

V.new = (root, ctx) => {
  const off = [], tabs = [["all", "New launches"], ["graduating", "Approaching graduation"], ["graduated", "Recently graduated"]];
  let tab = tabs.some(t => t[0] === ctx.parts[1]) ? ctx.parts[1] : "all";
  root.innerHTML = U.head("New listings", "Newest coins first. Stage names come straight from Sapling; Orchard and Bloom count as graduated.") + `<div id="bn"></div><div class="seg wide" role="tablist" id="tt">${tabs.map(([k, l]) => `<button role="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join("")}</div><div id="tl"></div>`;
  const cols = [U.COL.star, U.COL.coin, U.COL.age, U.COL.stage, U.COL.price, U.COL.mc, U.COL.vol, U.COL.holders, U.COL.fee];
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    if (!M.coins.length) { $("#tl", root).innerHTML = U.skel(10); return; }
    let l = all().filter(c => c.ts); l = tab === "graduating" ? l.filter(c => c.stage === "graduating") : tab === "graduated" ? l.filter(D.isGraduated) : l;
    l = U.sortBy(l, "ts", -1).slice(0, 60);
    $("#tl", root).innerHTML = l.length ? U.table(cols, l) : U.empty("Nothing here right now", tab === "graduating" ? "No coins are close to graduating." : "No coins match this stage.");
  }
  root.addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) { tab = b.dataset.t; history.replaceState(null, "", "#/new" + (tab === "all" ? "" : "/" + tab)); root.querySelectorAll("#tt button").forEach(x => x.setAttribute("aria-selected", x === b)); draw(); } });
  off.push(D.on("market", draw)); draw();
  return () => off.forEach(f => f());
};
})();
