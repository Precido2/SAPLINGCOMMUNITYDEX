// Wallet-dependent and personal views, lazy-loaded: Portfolio, Watchlist, Transactions.
(() => {
"use strict";
const D = window.DEX, M = D.market, W = D.wallet, { $, esc, short, usd, price, num, chg, ago } = D, U = D.ui;
const V = window.Views = window.Views || {};
const PAL = ["#2f9e66", "#d8a73f", "#4aa3a0", "#7b8fd1", "#c8704f", "#9a7bd1", "#6fbf73", "#6b7a72"];
const connectCta = (t, x) => U.head(t) + U.empty("Connect a wallet", x, `<button class="btn primary" data-a="wallet">Connect wallet</button>`);
const rpcHint = e => e.message || "Wallet data is temporarily unavailable. Try again shortly.";

V.portfolio = root => {
  const off = []; let seq = 0, data = null;
  async function load() {
    if (!W.pub) { root.innerHTML = connectCta("Portfolio", "Phantom or Solflare. Balances are read from the chain and your keys never leave the wallet."); return; }
    root.innerHTML = U.head("Portfolio", `<code>${esc(short(W.pub, 6, 6))}</code>`) + `<div class="stat-strip">${"<div><span>&nbsp;</span><b>&nbsp;</b></div>".repeat(4)}</div>` + U.skel(6);
    const my = ++seq;
    try { data = await W.portfolio(); if (my !== seq) return; draw(); } catch (e) { if (my === seq) root.innerHTML = U.head("Portfolio") + U.err(rpcHint(e)); }
  }
  function draw() {
    const p = data, rows = [p.solRow, ...p.rows], priced = rows.filter(r => r.value != null && r.value > 0);
    const withChg = rows.filter(r => r.value && r.chg != null), now = withChg.reduce((s, r) => s + r.value, 0), prev = withChg.reduce((s, r) => s + r.value / (1 + r.chg / 100), 0), pc = prev ? (now / prev - 1) * 100 : null;
    let off2 = 0; const top = priced.slice(0, 7), other = priced.slice(7).reduce((s, r) => s + r.value, 0), segs = [...top.map(r => [r.symbol || short(r.mint), r.value]), ...(other > 0 ? [["Other", other]] : [])];
    const donut = p.total > 0 ? `<svg viewBox="0 0 42 42" class="donut" role="img" aria-label="Portfolio allocation"><circle cx="21" cy="21" r="15.915" fill="none" stroke="#1b255c" stroke-width="6"/>${segs.map(([, v], i) => { const s = v / p.total * 100, o = off2; off2 += s; return `<circle cx="21" cy="21" r="15.915" fill="none" stroke="${PAL[i % PAL.length]}" stroke-width="6" stroke-dasharray="${s} ${100 - s}" stroke-dashoffset="${25 - o}"/>`; }).join("")}</svg><ul class="legend-l">${segs.map(([n, v], i) => `<li><i style="background:${PAL[i % PAL.length]}"></i>${esc(n)}<b>${(v / p.total * 100).toFixed(1)}%</b></li>`).join("")}</ul>` : `<p class="muted pad">Nothing priced to chart yet.</p>`;
    root.innerHTML = U.head("Portfolio", `<code>${esc(short(W.pub, 6, 6))}</code> · ${esc(W.name)}`, `<button class="btn sm" data-a="retry">Refresh</button>`)
      + `<div class="stat-strip"><div><span>Total value</span><b>${usd(p.total)}</b></div><div><span>SOL balance</span><b>${p.sol.toFixed(4)}</b><small>${p.solUsd ? usd(p.sol * p.solUsd) : ""}</small></div><div><span>Tokens held</span><b>${p.rows.length}</b></div><div><span>24h change</span><b>${pc != null ? chg(pc) : "–"}</b><small>${withChg.length ? "priced tokens with 24h data" : "no 24h data"}</small></div></div>
      <div class="split-2"><section class="panel card grow"><header><h2>Holdings</h2></header>${U.table([
        { h: "Token", f: r => `<div class="coin">${D.avatar(r)}<div><b>${esc(r.name)}</b><small>${r.symbol ? "$" + esc(r.symbol) : esc(short(r.mint))}</small></div></div>` },
        { h: "Balance", cls: "r", f: r => num(r.amount, r.amount < 1 ? 6 : 4) }, { h: "Price", cls: "r hm", f: r => r.priceUsd != null ? price(r.priceUsd) : U.dash }, { h: "24h", cls: "r hm", f: r => r.chg != null ? chg(r.chg) : U.dash },
        { h: "Value", cls: "r", f: r => r.value != null ? usd(r.value) : U.dash }, { h: "Share", cls: "r hm", f: r => r.value && p.total ? (r.value / p.total * 100).toFixed(1) + "%" : U.dash },
        { h: "", f: r => r.native ? "" : r.sap ? `<a class="btn sm" href="#/token/${esc(r.mint)}">Trade</a>` : `<a class="btn sm" href="https://dexscreener.com/solana/${esc(r.mint)}" target="_blank" rel="noopener noreferrer">View</a>` }
      ], rows.map(r => ({ ...r, mint: r.mint })), {}).replace(/<tr tabindex="0" data-href="[^"]*">/g, '<tr>')}
        ${p.unpriced ? `<p class="hint pad">${p.unpriced} token${p.unpriced === 1 ? " has" : "s have"} no price source and ${p.unpriced === 1 ? "is" : "are"} left out of the total.</p>` : ""}${p.truncated ? `<p class="hint pad">Showing the first 200 token accounts.</p>` : ""}</section>
      <section class="panel card"><header><h2>Allocation</h2></header><div class="alloc">${donut}</div></section></div>
      <p class="hint">Profit and loss isn't shown: cost basis and historical balances aren't available from the data sources this app uses, and it won't estimate them.</p>
      <div class="split-2"><section class="panel card grow"><header><h2>Watchlist</h2><a href="#/watchlist">Open</a></header><div id="pw"></div></section><section class="panel card grow"><header><h2>Recent transactions</h2><a href="#/transactions">Open</a></header><div id="pt">${U.skel(3)}</div></section></div>`;
    const wl = D.watch.list().map(D.coin).filter(Boolean).slice(0, 6);
    $("#pw", root).innerHTML = wl.length ? `<ul class="mini-list">${wl.map(c => `<li><a href="#/token/${esc(c.mint)}">${D.avatar(c)}<span class="mn"><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span><span class="mv">${usd(c.mc)}${c.chg24 != null ? " " + chg(c.chg24) : ""}</span></a></li>`).join("")}</ul>` : `<p class="muted pad">Star coins to track them here.</p>`;
    W.signatures().then(s => { const el = $("#pt", root); if (!el) return; el.innerHTML = s.length ? `<ul class="mini-list">${s.slice(0, 6).map(x => `<li><a href="${esc(D.ex.tx(x.signature))}" target="_blank" rel="noopener noreferrer"><span class="mn"><b>${esc(short(x.signature, 6, 6))}</b><small>${x.blockTime ? ago(x.blockTime * 1000) + " ago" : ""}</small></span><span class="mv ${x.err ? "down" : "up"}">${x.err ? "Failed" : "Success"}</span></a></li>`).join("")}</ul>` : `<p class="muted pad">No transactions yet.</p>`; }).catch(e => { const el = $("#pt", root); if (el) el.innerHTML = `<p class="muted pad">${esc(rpcHint(e))}</p>`; });
  }
  root.addEventListener("click", e => { if (e.target.closest('[data-a="retry"]')) { e.stopPropagation(); load(); } });
  let lastPub = W.pub;
  off.push(D.on("wallet", () => { if (W.pub !== lastPub) { lastPub = W.pub; load(); } }));
  load(); return () => { seq++; off.forEach(f => f()); };
};

V.watchlist = root => {
  const off = []; let extra = new Map(), asked = "";
  root.innerHTML = U.head("Watchlist", "Coins you've starred. Stored in this browser only.") + `<div id="bn"></div><div id="wl"></div><section class="panel card" id="al"></section>`;
  function row(m) {
    const c = D.coin(m); if (c) return { ...c, tx24: (c.buys24 || 0) + (c.sells24 || 0) };
    const s = extra.get(m); return s ? { mint: m, name: s.name || short(m), symbol: s.symbol || "", mc: s.best?.marketCap || 0, vol: s.best?.volume?.h24 || 0, liq: s.liq, chg24: s.chg24, priceUsd: s.priceUsd, imageUrl: s.info?.imageUrl, ts: 0 } : { mint: m, name: short(m), symbol: "", mc: 0, vol: 0 };
  }
  function draw() {
    $("#bn", root).innerHTML = U.banner();
    const list = D.watch.list(), miss = list.filter(m => !D.coin(m));
    if (miss.length && M.coins.length && asked !== miss.join()) { asked = miss.join(); D.pools(miss).then(r => { extra = r; draw(); }); }
    $("#wl", root).innerHTML = !list.length ? U.empty("Your watchlist is empty", "Tap the star on any coin to track its price, 24h change, market cap and volume here.", `<a class="btn primary" href="#/markets">Browse markets</a>`)
      : !M.coins.length ? U.skel(5) : U.table([U.COL.star, U.COL.coin, U.COL.price, U.COL.chg, U.COL.mc, U.COL.vol, U.COL.liq], list.map(row));
    const al = D.alerts.list(), opts = list.map(row).map(c => `<option value="${esc(c.mint)}">$${esc(c.symbol || short(c.mint))}</option>`).join("");
    $("#al", root).innerHTML = `<header><h2>Alerts</h2></header><p class="hint">Alerts watch market cap and only fire while this page is open in your browser.</p>
      ${list.length ? `<div class="alert-form"><select id="am" aria-label="Coin">${opts}</select><select id="adir" aria-label="Direction"><option value="above">Rises above</option><option value="below">Falls below</option></select><label class="mini"><i>$</i><input id="aval" inputmode="decimal" placeholder="50000" autocomplete="off" aria-label="Market cap in USD"></label><button class="btn sm primary" data-a="alert-add">Add alert</button></div>` : ""}
      ${al.length ? `<ul class="alist">${al.map(a => `<li><a href="#/token/${esc(a.mint)}">$${esc(a.symbol || short(a.mint))}</a> market cap ${a.dir} <b>${usd(a.value)}</b><button class="link" data-rm="${esc(a.id)}">Remove</button></li>`).join("")}</ul>` : `<p class="muted">No alerts set.</p>`}`;
  }
  root.addEventListener("click", e => {
    if (e.target.closest('[data-a="alert-add"]')) { const v = Number($("#aval", root).value.replace(/[,$\s]/g, "")), m = $("#am", root).value; if (!(v > 0)) return D.toast("Enter a market cap in USD.", { type: "error", ttl: 2500 }); const c = row(m); D.alerts.add({ mint: m, symbol: c.symbol, dir: $("#adir", root).value, value: v }); try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); } catch {} D.toast("Alert added", { type: "success", ttl: 2000 }); }
    const rm = e.target.closest("[data-rm]"); if (rm) D.alerts.remove(rm.dataset.rm);
  });
  off.push(D.on("market", draw), D.on("watch", draw), D.on("alerts", draw)); draw();
  return () => off.forEach(f => f());
};

V.transactions = root => {
  const off = []; let tab = "chain", sigs = [], more = true, loading = false, err = null; const detail = new Map();
  root.innerHTML = U.head("Transactions", "Wallet activity from the chain, and swaps submitted from this app.") + `<div class="seg wide" role="tablist" id="tt"><button role="tab" data-t="chain" aria-selected="true">Wallet activity</button><button role="tab" data-t="app" aria-selected="false">Swaps from this app</button><button role="tab" data-t="zec" aria-selected="false">ZEC orders</button></div><div id="tb"></div>`;
  async function loadSigs(more_) {
    if (!W.pub || loading) return; loading = true; err = null; draw();
    try { const r = await W.signatures(more_ ? sigs[sigs.length - 1]?.signature : undefined); sigs = more_ ? sigs.concat(r) : r; more = r.length >= 20; } catch (e) { err = rpcHint(e); }
    loading = false; draw();
  }
  const dHtml = s => { const d = detail.get(s); if (!d) return ""; if (d === "load") return `<div class="skel-lines"><i></i><i></i></div>`; if (d.error) return `<p class="err">${esc(d.error)}</p>`;
    return `<dl class="kv2"><div><dt>Network fee</dt><dd>${d.fee.toFixed(6)} SOL</dd></div><div><dt>SOL change</dt><dd class="${d.sol > 0 ? "up" : d.sol < 0 ? "down" : ""}">${d.sol != null ? d.sol.toFixed(6) : "–"} SOL</dd></div>${d.tokens.map(t => { const c = D.coin(t.mint); return `<div><dt>${esc(c ? "$" + c.symbol : short(t.mint))}</dt><dd class="${t.d > 0 ? "up" : "down"}">${t.d > 0 ? "+" : ""}${num(t.d, 6)}</dd></div>`; }).join("")}</dl>`; };
  function draw() {
    const b = $("#tb", root);
    if (tab === "zec") { const l = (window.Zec?.orders() || []).filter(o => !W.pub || o.recipient === W.pub); b.innerHTML = l.length ? `<div class="zlist">${l.map(window.Zec.orderHtml).join("")}</div>` : U.empty("No ZEC orders yet", "Orders you start with Pay with ZEC show up here with their full progress, even after you close the window.", `<a class="btn primary" href="#/trade">Open the terminal</a>`); return; }
    if (tab === "app") { const l = D.store.get("txlog", []); b.innerHTML = l.length ? `<div class="tw"><table class="dt"><thead><tr><th>Time</th><th>Swap</th><th>Status</th><th>Transaction</th></tr></thead><tbody>${l.map(x => `<tr><td title="${esc(new Date(x.ts).toLocaleString())}">${ago(x.ts)} ago</td><td>${x.side === "buy" ? "Bought" : "Sold"} $${esc(x.symbol || "")}<small class="muted block">${esc(x.pay)} → ${esc(x.recv)}</small></td><td><span class="st st-${esc(x.status)}">${esc(x.status)}</span></td><td><a href="${esc(D.ex.tx(x.sig))}" target="_blank" rel="noopener noreferrer">${esc(short(x.sig, 6, 6))}</a></td></tr>`).join("")}</tbody></table></div><button class="btn sm" data-a="clearlog">Clear this list</button>` : U.empty("No swaps yet", "Swaps you submit from this app are listed here. Receive amounts are the quoted ones until you check the explorer.", `<a class="btn primary" href="#/trade">Open terminal</a>`); return; }
    if (!W.pub) { b.innerHTML = U.empty("Connect a wallet", "Wallet activity is read from the chain.", `<button class="btn primary" data-a="wallet">Connect wallet</button>`); return; }
    if (err) { b.innerHTML = U.err(err); return; }
    if (!sigs.length) { b.innerHTML = loading ? U.skel(8) : U.empty("No transactions found", "This wallet has no activity on this RPC."); return; }
    b.innerHTML = `<div class="tw"><table class="dt"><thead><tr><th>Time</th><th>Status</th><th>Transaction</th><th></th></tr></thead><tbody>${sigs.map(x => `<tr><td title="${x.blockTime ? esc(new Date(x.blockTime * 1000).toLocaleString()) : ""}">${x.blockTime ? ago(x.blockTime * 1000) + " ago" : "–"}</td><td><span class="st ${x.err ? "st-failed" : "st-confirmed"}">${x.err ? "Failed" : "Success"}</span></td><td><a href="${esc(D.ex.tx(x.signature))}" target="_blank" rel="noopener noreferrer">${esc(short(x.signature, 8, 8))}</a>${x.memo ? `<small class="muted block">${esc(String(x.memo).slice(0, 80))}</small>` : ""}</td><td class="r"><button class="btn sm" data-d="${esc(x.signature)}">${detail.has(x.signature) ? "Hide" : "Details"}</button></td></tr>${detail.has(x.signature) ? `<tr class="drow"><td colspan="4">${dHtml(x.signature)}</td></tr>` : ""}`).join("")}</tbody></table></div>${more ? `<button class="btn wide-m" data-a="more" ${loading ? "disabled" : ""}>${loading ? "Loading…" : "Load more"}</button>` : ""}`;
  }
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-t]"); if (t) { tab = t.dataset.t; root.querySelectorAll("#tt button").forEach(x => x.setAttribute("aria-selected", x === t)); if (tab === "chain" && !sigs.length) loadSigs(); else draw(); return; }
    const d = e.target.closest("[data-d]"); if (d) { const s = d.dataset.d; if (detail.has(s)) { detail.delete(s); draw(); } else { detail.set(s, "load"); draw(); try { detail.set(s, await W.txDetail(s)); } catch (x) { detail.set(s, { error: rpcHint(x) }); } draw(); } return; }
    const a = e.target.closest("[data-a]")?.dataset.a; if (a === "more") loadSigs(true); else if (a === "clearlog") { D.store.del("txlog"); draw(); }
  });
  off.push(D.on("wallet", () => { sigs = []; detail.clear(); if (tab === "chain") W.pub ? loadSigs() : draw(); }), D.on("txlog", () => tab === "app" && draw()), D.on("zecorders", () => tab === "zec" && draw()));
  if (W.pub) loadSigs(); else draw();
  return () => off.forEach(f => f());
};
})();
