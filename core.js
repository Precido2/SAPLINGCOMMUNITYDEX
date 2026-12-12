// Shared helpers: formatting, storage, HTTP with timeouts and caching, market data, watchlist and alerts.
(() => {
"use strict";
const CFG = window.DEX_CONFIG;
const D = window.DEX = { cfg: CFG };
const SOL = D.SOL = "So11111111111111111111111111111111111111112";

// ---------- DOM + text safety ----------
D.$ = (s, r = document) => r.querySelector(s);
D.$$ = (s, r = document) => [...r.querySelectorAll(s)];
D.esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
D.safeUrl = u => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : ""; } catch { return ""; } };
D.isMint = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || ""));
D.short = (a, h = 4, t = 4) => a ? (a.length > h + t + 1 ? a.slice(0, h) + "…" + a.slice(-t) : a) : "–";
const esc = D.esc;

// ---------- number formatting ----------
const fin = n => n != null && n !== "" && isFinite(n);
const SUB = "₀₁₂₃₄₅₆₇₈₉";
// Small numbers use subscript-zero notation: 0.0₅1234 means five zeros after the point.
D.sm = n => {
  n = Number(n); if (!fin(n)) return "–"; if (n === 0) return "0";
  const a = Math.abs(n);
  if (a >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: a >= 100 ? 2 : 4 });
  if (a >= 0.01) return n.toFixed(4);
  const z = Math.floor(-Math.log10(a));
  if (z < 3) return n.toPrecision(4);
  const digits = a.toFixed(z + 4).slice(2 + z).replace(/0+$/, "") || "0";
  return (n < 0 ? "-" : "") + "0.0" + String(z).split("").map(d => SUB[d]).join("") + digits;
};
D.price = n => fin(n) ? "$" + D.sm(n) : "–";
D.usd = n => !fin(n) ? "–" : n >= 1e9 ? "$" + (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? "$" + (n / 1e3).toFixed(1) + "K" : n === 0 ? "$0" : "$" + Number(n).toFixed(n < 10 ? 2 : 0);
D.num = (n, d = 2) => fin(n) ? Number(n).toLocaleString(undefined, { maximumFractionDigits: d }) : "–";
D.compact = n => !fin(n) ? "–" : Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 2 }).format(n);
D.pct = n => !fin(n) ? "–" : (n > 0 ? "+" : "") + Number(n).toFixed(2) + "%";
D.chgCls = n => fin(n) ? (n > 0 ? "up" : n < 0 ? "down" : "") : "";
D.chg = n => `<span class="chg ${D.chgCls(n)}">${D.pct(n)}</span>`;
D.ago = ms => { if (!ms) return "–"; const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? Math.floor(s) + "s" : s < 3600 ? Math.floor(s / 60) + "m" : s < 86400 ? Math.floor(s / 3600) + "h" : Math.floor(s / 86400) + "d"; };
D.date = ms => ms ? new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "–";
D.clock = ms => ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "–";

// ---------- storage (every access guarded: private mode and quota errors must not break the app) ----------
D.store = {
  get(k, d) { try { const v = localStorage.getItem("dex." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("dex." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("dex." + k); } catch {} }
};
const SETTINGS_DEFAULT = { slip: 0, prio: "auto", prioCap: 0.005, direct: false, simulate: true };
D.settings = { get: () => ({ ...SETTINGS_DEFAULT, ...D.store.get("settings", {}) }), set(p) { D.store.set("settings", { ...D.settings.get(), ...p }); } };

// ---------- tiny event bus ----------
const L = {};
D.on = (e, f) => { (L[e] ||= new Set()).add(f); return () => L[e].delete(f); };
D.emit = (e, a) => (L[e] || []).forEach(f => { try { f(a); } catch (x) { console.error(x); } });
D.visible = () => document.visibilityState === "visible";

// ---------- toasts ----------
D.toast = (msg, o = {}) => {
  const host = D.$("#toasts"); if (!host) return;
  const el = document.createElement("div");
  el.className = "toast " + (o.type || "info"); el.setAttribute("role", o.type === "error" ? "alert" : "status");
  const link = o.href && D.safeUrl(o.href) ? ` <a href="${esc(D.safeUrl(o.href))}" target="_blank" rel="noopener noreferrer">${esc(o.linkText || "View")}</a>` : "";
  el.innerHTML = `<span>${esc(msg)}${link}</span><button class="x" aria-label="Dismiss">×</button>`;
  el.querySelector(".x").onclick = () => el.remove();
  host.append(el); while (host.children.length > 4) host.firstChild.remove();
  setTimeout(() => el.remove(), o.ttl || (o.type === "error" ? 9000 : 5500));
};
D.copy = async (t, label = "Copied") => {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement("textarea"); a.value = t; a.style.position = "fixed"; a.style.opacity = "0"; document.body.append(a); a.select(); try { document.execCommand("copy"); } catch {} a.remove(); }
  D.toast(label, { ttl: 1800 });
};

// ---------- HTTP: timeouts, one retry on 429/5xx/network errors, in-flight de-duplication, TTL cache ----------
D.fetchJson = async (url, o = {}) => {
  const { timeout = 10000, retries = 1, ...init } = o; let err;
  for (let i = 0; i <= retries; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(url, { ...init, signal: ac.signal });
      if (!r.ok) {
        let body = ""; try { body = (await r.text()).slice(0, 140); } catch {}
        const e = new Error(`HTTP ${r.status}${body ? ": " + body : ""}`); e.status = r.status;
        if ((r.status === 429 || r.status >= 500) && i < retries) { err = e; await new Promise(z => setTimeout(z, 700 * (i + 1) + Math.random() * 300)); continue; }
        throw e;
      }
      return await r.json();
    } catch (e) {
      if (e.name === "AbortError") { e = Object.assign(new Error("Request timed out"), { timeout: true }); }
      err = e; if (e.status && e.status < 500 && e.status !== 429) throw e;
      if (i < retries) await new Promise(z => setTimeout(z, 600)); else throw e;
    } finally { clearTimeout(t); }
  }
  throw err;
};
const cache = new Map(), inflight = new Map();
D.cached = (key, ttl, fn) => {
  const h = cache.get(key); if (h && Date.now() - h.t < ttl) return Promise.resolve(h.v);
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().then(v => { cache.set(key, { v, t: Date.now() }); if (cache.size > 400) cache.delete(cache.keys().next().value); return v; }).finally(() => inflight.delete(key));
  inflight.set(key, p); return p;
};
const base = () => String(CFG.PROXY || CFG.API || "").replace(/\/$/, "");
D.sap = (p, ttl = 8000) => base() ? D.cached("s" + p, ttl, () => D.fetchJson(base() + p)) : Promise.reject(new Error("API not configured"));
let rpcIx = 0;
D.rpc = async (method, params = []) => {
  const urls = [CFG.RPC, CFG.RPC_FALLBACK].filter(Boolean); let j, last;
  for (let k = 0; k < urls.length; k++) {
    const i = (rpcIx + k) % urls.length;
    try { j = await D.fetchJson(urls[i], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), timeout: 12000 }); rpcIx = i; last = null; break; }
    catch (e) { last = e; if (e.status === 429) break; }
  }
  if (!j) {
    console.warn("[rpc]", method, last?.message);
    const x = new Error(last?.timeout ? "The network is slow right now. Try again in a moment." : last?.status === 429 ? "Too many requests. Wait a few seconds and try again." : "Wallet data is temporarily unavailable. Try again shortly.");
    x.status = last?.status; throw x;
  }
  if (j.error) { console.warn("[rpc]", method, j.error); const e = new Error("The network couldn't complete that request. Try again shortly."); e.rpc = j.error; throw e; }
  return j.result;
};

// ---------- DexScreener (pools, liquidity, 24h change). Worker route first, direct as fallback. ----------
let dsDirect = false;
D.ds = async path => {
  if (!dsDirect && base()) {
    try { return await D.fetchJson(base() + "/ds" + path, { timeout: 10000, retries: 0 }); }
    catch (e) { if (e.status === 404 || e.status === 403) dsDirect = true; else if (!e.status) { /* worker unreachable: try direct for this call only */ } else throw e; }
  }
  return D.fetchJson(CFG.DS_DIRECT + path, { timeout: 10000, retries: 0 });
};
const summarize = pairs => {
  const ps = pairs.filter(p => p.chainId === "solana").sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0)), b = ps[0];
  if (!b) return null;
  const tx = k => ps.reduce((s, p) => s + (p.txns?.h24?.[k] || 0), 0);
  return { pools: ps, best: b, liq: ps.reduce((s, p) => s + (p.liquidity?.usd || 0), 0), chg24: fin(b.priceChange?.h24) ? Number(b.priceChange.h24) : null,
    priceUsd: fin(b.priceUsd) ? Number(b.priceUsd) : null, buys24: tx("buys"), sells24: tx("sells"), fdv: fin(b.fdv) ? Number(b.fdv) : null, info: b.info || null, name: b.baseToken?.name, symbol: b.baseToken?.symbol };
};
// Returns Map(mint -> summary). Summaries are cached per mint for 3 minutes, so a changing coin order can't cause refetches,
// requests go out 30 mints at a time and 2 at a time, and a 429 pauses DexScreener lookups for a minute (stale data is served meanwhile).
const POOL_TTL = 180000, poolCache = new Map(); let dsPausedUntil = 0;
D.pools = async mints => {
  const out = new Map(), now = Date.now(); mints = [...new Set(mints.filter(D.isMint))].sort();
  const need = []; for (const m of mints) { const h = poolCache.get(m); if (h && now - h.t < POOL_TTL) { if (h.s) out.set(m, h.s); } else need.push(m); }
  const stale = () => need.forEach(m => { const h = poolCache.get(m); if (h?.s && !out.has(m)) out.set(m, h.s); });
  if (!need.length) return out;
  if (now < dsPausedUntil) { stale(); out.failed = 1; return out; }
  const chunks = []; for (let i = 0; i < need.length; i += 30) chunks.push(need.slice(i, i + 30));
  let ix = 0;
  const run = async () => { while (ix < chunks.length && Date.now() >= dsPausedUntil) { const ch = chunks[ix++];
    try { const arr = await D.ds("/tokens/v1/solana/" + ch.join(","));
      const g = new Map(); (Array.isArray(arr) ? arr : []).forEach(p => { const m = p.baseToken?.address; if (m) (g.get(m) || g.set(m, []).get(m)).push(p); });
      const t = Date.now(); ch.forEach(m => poolCache.set(m, { s: g.has(m) ? summarize(g.get(m)) : null, t })); g.forEach((v, m) => { const s = poolCache.get(m)?.s; if (s) out.set(m, s); });
    } catch (e) { out.failed = (out.failed || 0) + 1; if (e.status === 429) { dsPausedUntil = Date.now() + 60000; } }
    if (ix < chunks.length) await new Promise(r => setTimeout(r, 250)); } };
  await Promise.all([run(), run()]);
  stale(); return out;
};

// ---------- SOL price and Jupiter prices ----------
D.jupPrices = async mints => {
  const out = new Map(), ids = [...new Set(mints.filter(D.isMint))];
  for (let i = 0; i < ids.length; i += 50) {
    const ch = ids.slice(i, i + 50);
    try { const j = await D.cached("jp:" + ch.join(","), 30000, () => D.fetchJson(CFG.JUP_PRICE + "?ids=" + ch.join(","), { timeout: 8000 }));
      Object.entries(j || {}).forEach(([m, v]) => { if (v && fin(v.usdPrice)) out.set(m, { usd: Number(v.usdPrice), chg: fin(v.priceChange24h) ? Number(v.priceChange24h) : null }); });
    } catch {}
  }
  return out;
};
D.solUsd = () => D.cached("solusd", 30000, async () => {
  const j = await D.jupPrices([SOL]); if (j.get(SOL)) return j.get(SOL).usd;
  const p = await D.pools([SOL]); return p.get(SOL)?.priceUsd ?? null;
}).catch(() => null);

// ---------- candles ----------
const TF = D.TF = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1D": 86400, "1W": 604800 };
const IV = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d", "1W": "1w" };
const nativeOK = {};
const clean = arr => {
  const m = new Map();
  (Array.isArray(arr) ? arr : []).forEach(x => {
    let t = Number(x.time); if (t > 1e11) t = Math.floor(t / 1000);
    const o = Number(x.open), h = Number(x.high), l = Number(x.low), c = Number(x.close);
    if (![t, o, h, l, c].every(isFinite) || t <= 0) return;
    const v = Number(x.volume ?? x.v); m.set(t, { time: t, open: o, high: h, low: l, close: c, volume: isFinite(v) ? v : undefined });
  });
  return [...m.values()].sort((a, b) => a.time - b.time);
};
const aggregate = (bars, sec) => {
  const off = sec === 604800 ? 345600 : 0, out = []; let cur = null;
  for (const b of bars) {
    const k = Math.floor((b.time + off) / sec) * sec - off;
    if (!cur || cur.time !== k) { cur = { time: k, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }; out.push(cur); }
    else { cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low); cur.close = b.close; if (b.volume != null) cur.volume = (cur.volume || 0) + b.volume; }
  }
  return out;
};
const spacingOK = (bars, sec) => { let min = Infinity; for (let i = 1; i < bars.length; i++) min = Math.min(min, bars[i].time - bars[i - 1].time); return min === Infinity || min >= sec * 0.9; };
// Returns { bars, agg }: agg is true when the timeframe was built from 1m candles because Sapling's API doesn't serve it natively.
D.candles = async (mint, tf) => {
  const iv = IV[tf] || "1m", raw = i => D.sap(`/api/coins/${encodeURIComponent(mint)}/candles?interval=${i}`, 8000);
  if (tf !== "1m" && nativeOK[iv] !== false) {
    try { const b = clean(await raw(iv)); if (b.length && spacingOK(b, TF[tf])) { nativeOK[iv] = true; return { bars: b, agg: false }; } if (b.length) nativeOK[iv] = false; }
    catch (e) { if (e.status === 400 || e.status === 404 || e.status === 422) nativeOK[iv] = false; }
  }
  const b = clean(await raw("1m"));
  return { bars: tf === "1m" ? b : aggregate(b, TF[tf]), agg: tf !== "1m" };
};
D.change24 = bars => { if (!bars.length) return null; const last = bars[bars.length - 1], from = last.time - 86400; const f = bars.find(b => b.time >= from) || bars[0]; return f.open ? (last.close / f.open - 1) * 100 : null; };

// ---------- market data ----------
const M = D.market = { coins: [], by: new Map(), zecUsd: 0, stats: null, live: false, loadedAt: 0, error: null, enriched: false, enrichFailed: false };
const norm = c => {
  const old = M.by.get(c.mint) || {};
  return { ...c, mc: Number(c.marketCapUsd) || 0,
    vol: Number(c.volumeUsd ?? c.volume24hUsd) || (c.volume24hZec ? Number(c.volume24hZec) / 1e8 * M.zecUsd : 0),
    ts: c.launchedAt ? Date.parse(c.launchedAt) : 0, holders: fin(c.holderCount) ? Number(c.holderCount) : null,
    fee: c.holderRewards && c.taxBps ? c.taxBps / 100 : 0,
    liq: old.liq ?? null, chg24: old.chg24 ?? null, priceUsd: old.priceUsd ?? null, buys24: old.buys24 ?? null, sells24: old.sells24 ?? null, ds: old.ds ?? null };
};
let loading = null;
D.loadMarket = () => loading ||= (async () => {
  try {
    const st = await D.sap("/api/stats", 15000); M.zecUsd = Number(st.zecUsd) || 0; M.stats = st;
    const sets = await Promise.all(["orchard", "graduating", "new"].map(t => D.sap(`/api/coins?tab=${t}&limit=100`, 20000).catch(() => [])));
    const seen = new Map(); sets.flat().forEach(c => c && c.mint && D.isMint(c.mint) && seen.set(c.mint, c));
    if (!seen.size) throw new Error("Sapling returned no coins");
    M.coins = [...seen.values()].map(norm); M.live = true; M.error = null;
  } catch (e) {
    if (!M.coins.length || M.live) { // keep the last live data on transient failures; fall back to the snapshot only when there is nothing else
      if (!M.coins.length && window.DEX_SAMPLE) { M.zecUsd = DEX_SAMPLE.zecUsd; M.coins = DEX_SAMPLE.coins.map(norm); M.stats = { zecUsd: M.zecUsd, coinsLaunched: M.coins.length }; }
    }
    M.live = false; M.error = e.message || "unreachable";
  } finally { loading = null; }
  M.by = new Map(M.coins.map(c => [c.mint, c])); M.loadedAt = Date.now();
  D.emit("market"); D.enrich(); D.alerts.check();
})();
let enriching = false;
D.enrich = async () => {
  if (enriching || !M.coins.length) return; enriching = true;
  try {
    const res = await D.pools(M.coins.map(c => c.mint));
    res.forEach((s, m) => { const c = M.by.get(m); if (c) Object.assign(c, { liq: s.liq, chg24: s.chg24, priceUsd: s.priceUsd, buys24: s.buys24, sells24: s.sells24, ds: s }); });
    M.enriched = true; M.enrichFailed = !!res.failed && !res.size;
    D.emit("market");
  } finally { enriching = false; }
};
let pollT = 0;
D.startPolling = () => { clearInterval(pollT); pollT = setInterval(() => { if (D.visible()) D.loadMarket(); }, CFG.POLL_MS || 30000); document.addEventListener("visibilitychange", () => { if (D.visible() && Date.now() - M.loadedAt > (CFG.POLL_MS || 30000)) D.loadMarket(); }); };
D.coin = mint => M.by.get(mint) || null;
D.stageLabel = s => ({ orchard: "Orchard", graduating: "About to graduate", new: "New", bloom: "Bloom" }[s] || (s ? s[0].toUpperCase() + s.slice(1) : "–"));
D.isGraduated = c => (CFG.GRADUATED_STAGES || []).includes(c.stage);
D.progress = c => { let p = c.graduationProgress ?? c.bondingProgress ?? c.progress; if (!fin(p)) return null; p = Number(p); return Math.max(0, Math.min(100, p <= 1 ? p * 100 : p)); };

// ---------- explorer + images ----------
D.ex = { tx: s => `${CFG.EXPLORER}/tx/${encodeURIComponent(s)}`, acct: a => `${CFG.EXPLORER}/account/${encodeURIComponent(a)}`, token: a => `${CFG.EXPLORER}/token/${encodeURIComponent(a)}` };
D.avatar = (c, cls = "") => {
  const u = D.safeUrl(c.imageUrl || c.ds?.info?.imageUrl || c.img || ""), ch = esc((c.symbol || c.name || "?").replace(/^\$/, "").slice(0, 1).toUpperCase());
  return u ? `<img class="av ${cls}" src="${esc(u)}" alt="" width="32" height="32" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="${ch}">` : `<span class="av ph ${cls}" aria-hidden="true">${ch}</span>`;
};
document.addEventListener("error", e => { const i = e.target; if (i && i.tagName === "IMG" && i.dataset.fb) { const s = document.createElement("span"); s.className = i.className + " ph"; s.setAttribute("aria-hidden", "true"); s.textContent = i.dataset.fb; i.replaceWith(s); } }, true);

// ---------- watchlist, recents, alerts ----------
const uniq = a => [...new Set(a)];
D.watch = {
  list: () => D.store.get("watch", []).filter(D.isMint),
  has: m => D.watch.list().includes(m),
  toggle(m) { if (!D.isMint(m)) return false; let l = D.watch.list(); const on = !l.includes(m); l = on ? [m, ...l].slice(0, 200) : l.filter(x => x !== m); D.store.set("watch", l); D.emit("watch", { m, on }); return on; }
};
D.recent = {
  views: () => D.store.get("recentViews", []).filter(D.isMint),
  addView(m) { if (D.isMint(m)) D.store.set("recentViews", uniq([m, ...D.recent.views()]).slice(0, 12)); },
  searches: () => D.store.get("recentSearches", []).filter(s => typeof s === "string"),
  addSearch(q) { q = String(q || "").trim().slice(0, 60); if (q.length > 1) D.store.set("recentSearches", uniq([q, ...D.recent.searches()]).slice(0, 8)); },
  clearSearches: () => D.store.del("recentSearches")
};
// Alerts watch market cap (USD) and only fire while this page is open: there is no backend to run them in the background.
D.alerts = {
  list: () => D.store.get("alerts", []).filter(a => a && D.isMint(a.mint)),
  add(a) { const l = D.alerts.list(); l.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), mint: a.mint, symbol: String(a.symbol || "").slice(0, 20), dir: a.dir === "below" ? "below" : "above", value: Number(a.value), created: Date.now() }); D.store.set("alerts", l.slice(-100)); D.emit("alerts"); },
  remove(id) { D.store.set("alerts", D.alerts.list().filter(a => a.id !== id)); D.emit("alerts"); },
  check() {
    const l = D.alerts.list(); if (!l.length || !M.live) return;
    const keep = [];
    l.forEach(a => { const c = M.by.get(a.mint); if (!c || !c.mc) { keep.push(a); return; }
      const hit = a.dir === "above" ? c.mc >= a.value : c.mc <= a.value;
      if (!hit) { keep.push(a); return; }
      const msg = `$${a.symbol || D.short(a.mint)} market cap is ${a.dir} ${D.usd(a.value)} (now ${D.usd(c.mc)})`;
      D.toast(msg, { type: "success", ttl: 12000, href: "#/token/" + a.mint, linkText: "Open" });
      try { if ("Notification" in window && Notification.permission === "granted") new Notification("Price alert", { body: msg }); } catch {}
    });
    if (keep.length !== l.length) { D.store.set("alerts", keep); D.emit("alerts"); }
  }
};
})();
