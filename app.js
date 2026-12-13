// App shell: hash router, navigation, global search, delegated interactions.
(() => {
"use strict";
const D = window.DEX, M = D.market, W = D.wallet, { $, esc, short, usd, num } = D, U = D.ui;
const ico = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const NAV = [
  ["trade", "Trade", ico('<path d="M3 17l5-5 4 4 8-9"/><path d="M15 7h5v5"/>')],
  ["explore", "Explore", ico('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>')],
  ["rips", "Rips", ico('<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M5 8h14M12 11.5l1.1 2.3 2.5.3-1.8 1.7.5 2.4-2.3-1.2-2.3 1.2.5-2.4-1.8-1.7 2.5-.3z"/>')],
  ["markets", "Markets", ico('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>')],
  ["trending", "Trending", ico('<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1.5 2 2 2 0-3-1-5 1-8z"/>')],
  ["new", "New listings", ico('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>')],
  ["portfolio", "Portfolio", ico('<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>')],
  ["watchlist", "Watchlist", ico('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>')],
  ["analytics", "Analytics", ico('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>')],
  ["liquidity", "Liquidity", ico('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>')],
  ["transactions", "Transactions", ico('<path d="M7 7h13M7 12h13M7 17h13M3 7h.01M3 12h.01M3 17h.01"/>')],
  ["settings", "Settings", ico('<path d="M4 6h8M16 6h4M4 12h4M12 12h8M4 18h10M18 18h2"/><circle cx="14" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>')]
];
const LAZY = { rips: "rips.js", portfolio: "account.js", watchlist: "account.js", transactions: "account.js", analytics: "extra.js", liquidity: "extra.js", compare: "extra.js", settings: "extra.js" };
const lazyP = {};
D.lazy = f => lazyP[f] ||= new Promise((res, rej) => { const s = document.createElement("script"); s.src = f; s.onload = res; s.onerror = () => { delete lazyP[f]; rej(new Error("Couldn't load " + f)); }; document.head.append(s); });

// ---------- nav ----------
$("#nav").innerHTML = NAV.map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}">${i}<span>${l}</span></a>`).join("");
$("#bnav").innerHTML = [["trade", "Trade"], ["markets", "Markets"], ["watchlist", "Watchlist"], ["portfolio", "Portfolio"]].map(([k, l]) => `<a href="#/${k}" data-nav="${k}">${NAV.find(n => n[0] === k)[2]}<span>${l}</span></a>`).join("") + `<button data-a="menu" aria-label="More">${ico('<path d="M4 7h16M4 12h16M4 17h16"/>')}<span>More</span></button>`;
// Menu: on laptops/desktops the hamburger collapses and reopens the sidebar (remembered); below 1100px it opens a drawer with a backdrop.
const mq = matchMedia("(min-width: 1100px)"), side = $("#side"); let collapsed = !!D.store.get("sideOff", false);
const menuBtns = () => document.querySelectorAll('[data-a="menu"]');
function syncMenu() {
  const desk = mq.matches, open = desk ? !collapsed : document.body.classList.contains("drawer");
  document.body.classList.toggle("side-off", desk && collapsed); if (desk) document.body.classList.remove("drawer");
  side.inert = !open; $("#scrim").hidden = desk || !open;
  menuBtns().forEach(b => { b.setAttribute("aria-expanded", String(open)); b.setAttribute("aria-controls", "side"); if (b.classList.contains("menu-btn")) { b.setAttribute("aria-label", open ? "Close menu" : "Open menu"); b.title = open ? "Close menu" : "Open menu"; } });
}
function toggleMenu() {
  if (mq.matches) { collapsed = !collapsed; D.store.set("sideOff", collapsed); syncMenu(); return; }
  const open = !document.body.classList.contains("drawer"); document.body.classList.toggle("drawer", open); syncMenu();
  if (open) side.querySelector("a[aria-current], #nav a")?.focus({ preventScroll: true }); else document.querySelector(".menu-btn")?.focus({ preventScroll: true });
}
const closeDrawer = () => { if (document.body.classList.contains("drawer")) { document.body.classList.remove("drawer"); syncMenu(); } };
mq.addEventListener?.("change", () => { document.body.classList.remove("drawer"); syncMenu(); });

syncMenu();

// ---------- router ----------
// Views are kept alive when you leave them (DOM detached, state and timers intact) so switching tabs doesn't reload
// data, rebuild charts or lose filters and scroll position. Token/trade views share one trade panel, so only one of
// those is ever kept. Cached views expire after a few minutes and are dropped on retry.
const main = $("#main"); let tok = 0, current = "", active = null;
const KEEP = new Set(["trade", "markets", "watchlist", "portfolio", "explore", "trending", "new", "analytics", "liquidity", "transactions", "settings"]);
const cache = new Map(), scrolls = new Map(), TTL = 5 * 60e3, MAXC = 5;
const kill = e => { try { e.cleanup?.(); } catch (x) { console.error(x); } };
const dropAll = () => { cache.forEach(kill); cache.clear(); if (active) { kill(active); active = null; } };
function leave() {
  if (!active) return; const a = active; active = null; scrolls.set(a.key, window.scrollY);
  if (a.keep) { a.ts = Date.now(); cache.delete(a.key); cache.set(a.key, a); while (cache.size > MAXC) { const k = cache.keys().next().value; kill(cache.get(k)); cache.delete(k); } }
  else kill(a);
}
const parse = () => {
  let h = location.hash.slice(1); if (D.isMint(h)) { location.replace("#/token/" + h); return null; } // old deep links: #<mint>
  const [path, qs] = h.split("?"); return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs || "") };
};
function chrome(name) {
  const navKey = name === "token" || name === "compare" ? "markets" : name;
  document.querySelectorAll("[data-nav]").forEach(a => a.toggleAttribute("aria-current", a.dataset.nav === navKey));
  document.title = (NAV.find(n => n[0] === name)?.[1] || "Sapling Community DEX") + " · Sapling Community DEX"; closeDrawer();
}
async function route() {
  const r = parse(); if (!r) return; if (!r.parts.length) r.parts = ["trade"];
  const name = r.parts[0], V = window.Views, key = location.hash || "#/trade";
  leave();
  const hit = cache.get(key);
  if (hit) { cache.delete(key); if (Date.now() - hit.ts < TTL) { ++tok; active = hit; current = name; main.replaceChildren(hit.el); chrome(name); window.scrollTo(0, scrolls.get(key) || 0); main.focus({ preventScroll: true }); return; } kill(hit); }
  if (name === "trade" || name === "token") for (const [k, e] of cache) if (e.name === "trade" || e.name === "token") { kill(e); cache.delete(k); } // they share the one trade panel
  const lazy = !V[name] && LAZY[name];
  const el = document.createElement("div"); el.className = "view v-" + name; if (lazy) el.innerHTML = U.spin(); main.replaceChildren(el);
  chrome(name); if (current !== name || name !== "trade") window.scrollTo(0, 0); current = name;
  if (!NAV.some(n => n[0] === name) && !["token", "compare"].includes(name)) { el.innerHTML = U.empty("Page not found", "That address doesn't match anything here.", `<a class="btn primary" href="#/trade">Open the terminal</a>`); return; }
  const my = ++tok;
  try {
    if (lazy) { await D.lazy(LAZY[name]); if (my !== tok) return; }
    el.innerHTML = "";
    const cleanup = V[name](el, r) || null;
    active = { key, name, el, cleanup, ts: Date.now(), keep: KEEP.has(name) && typeof cleanup === "function" && !(name === "trade" && !r.parts[1]) };
  } catch (e) { console.error(e); if (my === tok) el.innerHTML = U.err(e.message || "Something went wrong rendering this page."); }
  main.focus({ preventScroll: true });
}
window.addEventListener("hashchange", route); D.on("rerender", () => { dropAll(); route(); });

// ---------- global interactions ----------
document.addEventListener("click", e => {
  const s = e.target.closest("[data-star]");
  if (s) { e.stopPropagation(); const m = s.dataset.star, on = D.watch.toggle(m); document.querySelectorAll(`[data-star="${CSS.escape(m)}"]`).forEach(b => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); D.toast(on ? "Added to watchlist" : "Removed from watchlist", { ttl: 1600 }); return; }
  const a = e.target.closest("[data-a]")?.dataset.a;
  if (a === "menu") return toggleMenu(); if (a === "menu-close") return closeDrawer();
  if (a === "wallet") return W.openMenu();
  if (a === "retry") return D.emit("rerender");
  const tr = e.target.closest("tr[data-href]"); if (tr && !e.target.closest("a,button,input,select,label")) location.hash = tr.dataset.href;
  if (!e.target.closest(".search")) closeSearch();
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter") { const tr = e.target.closest?.("tr[data-href]"); if (tr && e.target === tr) location.hash = tr.dataset.href; }
  if (e.key === "Escape") { closeDrawer(); closeSearch(); }
  if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) { e.preventDefault(); $("#gs").focus(); }
});
D.on("search:open", () => { closeDrawer(); $("#gs").focus(); $("#gs").select(); });

// ---------- global search ----------
const gs = $("#gs"), gr = $("#gsr"); let items = [], hi = -1;
const dest = m => (current === "trade" ? "#/trade/" : "#/token/") + m;
function closeSearch() { gr.hidden = true; hi = -1; gs.setAttribute("aria-expanded", "false"); }
function drawSearch() {
  const q = gs.value.trim(), row = c => ({ href: dest(c.mint), html: `${D.avatar(c)}<span class="mn"><b>${esc(c.name)}</b><small>$${esc(c.symbol)} · ${usd(c.mc)}</small></span>`, q: c.symbol || c.name });
  items = []; let head = "";
  if (!q) { const rs = D.recent.searches(), rv = D.recent.views().map(D.coin).filter(Boolean).slice(0, 5);
    if (rs.length) head += `<div class="sh">Recent searches<button class="link" data-clr="1">Clear</button></div>` + rs.map(s => `<button class="srow" data-q="${esc(s)}"><span class="mn"><b>${esc(s)}</b></span></button>`).join("");
    if (rv.length) { head += `<div class="sh">Recently viewed</div>`; rv.forEach(c => items.push(row(c))); }
    if (!rs.length && !rv.length) head = `<p class="muted pad">Search by name, ticker or mint address.</p>`;
  } else {
    M.coins.filter(c => U.matches(c, q)).sort((a, b) => b.mc - a.mc).slice(0, 8).forEach(c => items.push(row(c)));
    if (D.isMint(q) && !D.coin(q)) items.push({ href: dest(q), html: `<span class="mn"><b>Open mint address</b><small>${esc(short(q, 8, 8))} · not in Sapling's list</small></span>`, q });
    if (!items.length) head = `<p class="muted pad">${M.coins.length ? "No coins match." : "Loading coins…"}</p>`;
  }
  gr.innerHTML = head + items.map((x, i) => `<a class="srow ${i === hi ? "on" : ""}" href="${esc(x.href)}" data-i="${i}" role="option">${x.html}</a>`).join("");
  gr.hidden = false; gs.setAttribute("aria-expanded", "true");
}
gs.addEventListener("input", drawSearch); gs.addEventListener("focus", drawSearch);
gs.addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (gr.hidden) drawSearch(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + items.length) % (items.length || 1); drawSearch(); }
  else if (e.key === "Enter") { const x = items[hi >= 0 ? hi : 0]; if (x) { D.recent.addSearch(x.q || gs.value); location.hash = x.href; gs.value = ""; closeSearch(); gs.blur(); } }
});
gr.addEventListener("click", e => {
  const q = e.target.closest("[data-q]"); if (q) { gs.value = q.dataset.q; drawSearch(); gs.focus(); return; }
  if (e.target.closest("[data-clr]")) { D.recent.clearSearches(); drawSearch(); return; }
  const a = e.target.closest("a[data-i]"); if (a) { const x = items[+a.dataset.i]; D.recent.addSearch(x?.q || gs.value); gs.value = ""; closeSearch(); }
});

// ---------- ticker + boot ----------
function ticker() {
  const st = M.stats || {}, t = $("#ticker");
  t.innerHTML = M.coins.length ? `<span>ZEC <b>${M.zecUsd ? "$" + M.zecUsd.toFixed(2) : "–"}</b></span><span>24h vol <b>${usd(st.volume24hUsd ?? M.coins.reduce((s, c) => s + c.vol, 0))}</b></span><span>Coins <b>${num(st.coinsLaunched ?? M.coins.length, 0)}</b></span>${M.live ? `<span class="live" title="Live data from Sapling">Live</span>` : `<span class="snap" title="Saved snapshot">Snapshot</span>`}` : "";
}
D.on("market", ticker);
window.addEventListener("online", () => { D.toast("Back online", { ttl: 1800 }); D.loadMarket(); });
window.addEventListener("offline", () => D.toast("You're offline. Data will refresh when the connection returns.", { type: "error" }));
D.loadMarket(); D.startPolling(); route();
})();
