// Sapling Rips: a DEMO-ONLY collectible pack-opening game.
// Everything here is simulated. This file never touches the wallet, Jupiter swaps, RPC or any transaction code:
// it only reads the already-loaded coin list (names, tickers, mints, logos) and keeps its own demo state in localStorage.
(() => {
"use strict";
const D = window.DEX, M = D.market, { $, $$, esc, short } = D, U = D.ui;
const V = window.Views = window.Views || {};
const AS = "rips/", FRAME = k => AS + "frames/" + k + ".webp"; // artwork lives in /rips: packs, rarity frames, card back, effects, videos
const TAU = Math.PI * 2, KEY = "rips", START = 1e6; // balances and allocations are integers in micro-SOL (1e-6) so sums stay exact
const reduced = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- random ----------
const rnd = () => { try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } catch { return Math.random(); } };
const rint = n => Math.floor(rnd() * n);
const pickW = (l, f) => { const t = l.reduce((s, x) => s + f(x), 0); let r = rnd() * t; for (const x of l) { r -= f(x); if (r < 0) return x; } return l[l.length - 1]; };
const hex = n => Array.from({ length: n }, () => "0123456789ABCDEF"[rint(16)]).join("");
const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const sample = (l, n) => { const a = l.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const sol = u => String(Number((u / 1e6) >= 1 ? (u / 1e6).toFixed(3) : (u / 1e6).toFixed(4)));
const rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };

// ---------- $RIPS economy (simulated) ----------
// Per pack: SOL is paid -> swapped into $RIPS -> deposited in the Pool House -> the Pool House buys each card's coin with $RIPS.
// Selling runs it backwards: coin -> $RIPS -> SOL. Prices are real reads (SOL and coins via Jupiter, plus the coin list the app already loaded).
// $RIPS uses DEX_CONFIG.RIPS_MINT once the coin exists, and a simulated price (DEX_CONFIG.RIPS_SIM_USD) before launch. Nothing is swapped on-chain.
const CF = window.DEX_CONFIG || {};
const RIPS_MINT = D.isMint(CF.RIPS_MINT) ? CF.RIPS_MINT : null;
const PX = { sol: null, rips: null, live: false, stale: false, at: 0 }, LIVE = new Map();
const ripsPx = () => PX.rips > 0 ? PX.rips : (Number(CF.RIPS_SIM_USD) > 0 ? Number(CF.RIPS_SIM_USD) : 0.0004);
const curPx = m => { const v = LIVE.get(m) ?? D.market.by.get(m)?.priceUsd; return v > 0 && isFinite(v) ? Number(v) : null; };
const usd2 = v => !isFinite(v) ? "–" : v >= 1 ? "$" + v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : D.price(v);
const amt = n => !isFinite(n) ? "–" : n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e4 ? Math.round(n).toLocaleString() : n >= 1 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n > 0 ? String(+n.toPrecision(3)) : "0";
// Reads SOL, $RIPS (when it has a mint) and any given coin mints from Jupiter's price endpoint (cached 30s). Falls back to the last known SOL price.
async function refreshPx(mints = []) {
  const ids = [D.SOL, ...(RIPS_MINT ? [RIPS_MINT] : []), ...mints]; let j = new Map();
  try { j = await D.jupPrices(ids); } catch {}
  let sp = j.get(D.SOL)?.usd; if (!(sp > 0)) sp = await D.solUsd().catch(() => null);
  if (sp > 0) { PX.sol = sp; PX.stale = false; } else if (!(PX.sol > 0) && S.lastSol > 0) { PX.sol = S.lastSol; PX.stale = true; }
  const r = RIPS_MINT ? j.get(RIPS_MINT)?.usd : null;
  if (r > 0) { PX.rips = r; PX.live = true; } else { PX.rips = null; PX.live = false; }
  mints.forEach(m => { const v = j.get(m)?.usd; if (v > 0) LIVE.set(m, v); });
  PX.at = Date.now(); return PX;
}

// ---------- definitions ----------
const RARITY = [
  { k: "common", n: "Common", c: "#b4bcc9", c2: "#6d7686", w: 1 },
  { k: "uncommon", n: "Uncommon", c: "#3fe08f", c2: "#0f7a4a", w: 1.3 },
  { k: "rare", n: "Rare", c: "#52b0ff", c2: "#1b4fa8", w: 1.8 },
  { k: "epic", n: "Epic", c: "#b878ff", c2: "#5b21b6", w: 2.6 },
  { k: "legendary", n: "Legendary", c: "#ffd466", c2: "#b8720a", w: 4 }
];
const RI = Object.fromEntries(RARITY.map((r, i) => [r.k, i]));
// Odds are per card and each row sums to 100. Prices are simulated.
const PACKS = [
  { id: "seed", name: "Seed Pack", price: 0.02, cards: 4, a: "#3bd98a", b: "#0d4a31", ink: "#eafff3", burst: 1.7, desc: "Entry-level pack. Mostly common and uncommon finds, with a small shot at something shiny.", odds: { common: 76.4, uncommon: 19, rare: 3.5, epic: 0.95, legendary: 0.15 } },
  { id: "grove", name: "Grove Pack", price: 0.05, cards: 5, a: "#4a9dff", b: "#0b2a6b", ink: "#e6f2ff", burst: 1.5, desc: "Mid-tier pack with a real chance at rare and epic cards.", odds: { common: 56, uncommon: 30, rare: 11, epic: 2.6, legendary: 0.4 } },
  { id: "orchard", name: "Golden Orchard Pack", price: 0.1, cards: 6, a: "#ffd466", b: "#7a4a08", ink: "#fff8e1", burst: 1.15, desc: "Premium pack. Six cards with the best odds of the three, in gold foil packaging.", odds: { common: 32, uncommon: 36, rare: 22, epic: 8.5, legendary: 1.5 } }
];
PACKS.forEach(p => { p.img = AS + "packs/" + p.id + ".webp"; p.charge = AS + "video/charge-" + p.id + ".mp4"; p.open = AS + "video/open-" + p.id + ".mp4"; });
const FINISH = { common: [["Classic", 1]], uncommon: [["Classic", 70], ["Holographic", 30]], rare: [["Holographic", 80], ["Classic", 20]], epic: [["Holographic", 70], ["Gold Foil", 30]], legendary: [["Gold Foil", 1]] };
const TRAITS = { momentum: ["Rising", "Stable", "Volatile"], volume: ["Low", "Medium", "High"], cls: ["Micro", "Small", "Mid"], eco: [["Sapling", 60], ["Solana", 40]], edition: [["Community", 60], ["Limited", 30], ["Genesis", 10]] };
const DEMO_COINS = [["Mossy Moon", "MOSS"], ["Dewdrop", "DEW"], ["Bramble Bear", "BRMBL"], ["Fern Finance", "FERN"], ["Acorn Club", "ACORN"], ["Pollen Punk", "POLLN"], ["Canopy Cat", "CANPY"], ["Root Rocket", "ROOT"], ["Sprout Sloth", "SLOTH"], ["Petal Pup", "PETAL"], ["Moonbeam Maple", "MAPLE"], ["Lichen Lords", "LICHN"], ["Seedling Ape", "SEEDY"], ["Willow Whale", "WILLO"]].map(([name, symbol]) => ({ mint: null, name, symbol, img: "", demo: true }));

// ---------- demo state (localStorage via D.store) ----------
const def = () => ({ bal: START, spent: 0, packs: [], cards: [], sales: [], muted: false, lastSol: 0, pool: { sol: 0, rips: 0, spent: 0, back: 0, usd: 0, swaps: 0 }, battles: [], bstat: { w: 0, l: 0, streak: 0, best: 0, net: 0 }, house: { in: 0, out: 0, rips: 0 } });
const isCard = c => c && typeof c.id === "string" && c.rarity in RI && Number.isFinite(c.alloc) && typeof c.pull === "string" && c.traits;
function load() {
  const s = D.store.get(KEY, null), d = def(); if (!s || typeof s !== "object") return d;
  return { bal: Number.isFinite(s.bal) ? Math.max(0, Math.round(s.bal)) : d.bal, spent: Number.isFinite(s.spent) ? Math.max(0, Math.round(s.spent)) : 0,
    packs: Array.isArray(s.packs) ? s.packs.filter(p => p && typeof p.id === "string" && Array.isArray(p.ids)) : [], cards: Array.isArray(s.cards) ? s.cards.filter(isCard) : [], sales: Array.isArray(s.sales) ? s.sales.filter(x => x && typeof x.id === "string" && Number.isFinite(x.proceeds)) : [], muted: !!s.muted, lastSol: Number.isFinite(s.lastSol) && s.lastSol > 0 ? s.lastSol : 0,
    pool: ["sol", "rips", "spent", "back", "usd", "swaps"].reduce((o, k) => (o[k] = Number.isFinite(s.pool?.[k]) && s.pool[k] >= 0 ? s.pool[k] : 0, o), {}),
    battles: Array.isArray(s.battles) ? s.battles.filter(b => b && typeof b.id === "string").slice(0, 60) : [],
    bstat: ["w", "l", "streak", "best", "net"].reduce((o, k) => (o[k] = Number.isFinite(s.bstat?.[k]) ? s.bstat[k] : 0, o), {}),
    house: ["in", "out", "rips"].reduce((o, k) => (o[k] = Number.isFinite(s.house?.[k]) ? s.house[k] : 0, o), {}) };
}
let S = load();
const setMuted = v => { S.muted = !!v; save(); if (D.sfx) D.sfx.enabled = !S.muted; };
if (D.sfx && S.muted) D.sfx.enabled = false;
const save = () => D.store.set(KEY, S);
const subs = new Set(); const changed = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });

// ---------- pool, generation, accounting ----------
function pool() {
  const live = (M.coins || []).filter(c => D.isMint(c.mint) && c.symbol).map(c => ({ mint: c.mint, name: String(c.name || c.symbol).slice(0, 28), symbol: String(c.symbol).replace(/^\$/, "").slice(0, 10),
    img: D.safeUrl(c.imageUrl || c.ds?.info?.imageUrl || c.img || ""), px: c.priceUsd > 0 ? Number(c.priceUsd) : null, demo: false }));
  const coins = live.length >= 16 ? live : live.concat(DEMO_COINS);
  return { coins, live: live.length };
}
function traitsFor(rarity) {
  return { momentum: TRAITS.momentum[rint(3)], volume: TRAITS.volume[rint(3)], cls: TRAITS.cls[rint(3)], eco: pickW(TRAITS.eco, x => x[1])[0],
    finish: pickW(FINISH[rarity], x => x[1])[0], edition: pickW(TRAITS.edition, x => x[1])[0] };
}
// Splits the pack price across the cards by rarity weight with a little jitter. The parts always sum to exactly the price.
function allocate(priceU, rars) {
  const w = rars.map(r => RARITY[RI[r]].w * (0.75 + rnd() * 0.5)), t = w.reduce((a, b) => a + b, 0), parts = w.map(x => Math.floor(priceU * x / t));
  parts[parts.indexOf(Math.max(...parts))] += priceU - parts.reduce((a, b) => a + b, 0); return parts;
}
function draw(pack) {
  const { coins } = pool(), picks = sample(coins, pack.cards);
  const rars = picks.map(() => pickW(RARITY, r => pack.odds[r.k]).k).sort((a, b) => RI[a] - RI[b]); // best pull comes last
  return { picks, rars };
}
// Builds the pull. Each card's share of the pack price is valued in USD at the SOL price, converted to $RIPS at the $RIPS price, then to coin units at the coin's price.
function generate(pack, d, ctx) {
  const priceU = Math.round(pack.price * 1e6), { picks, rars } = d, amts = allocate(priceU, rars), pullId = "P" + hex(10), ts = Date.now();
  const cards = picks.map((t, i) => { const usd = amts[i] / 1e6 * ctx.sol, px = ctx.coin.get(t.mint) || t.px || null;
    return { id: "SR-" + hex(8), pull: pullId, i, pack: pack.id, ts, mint: t.mint, name: t.name, symbol: t.symbol, img: t.img, demo: t.demo, px, usd, rips: usd / ctx.rips, qty: px > 0 ? usd / px : null,
      rarity: rars[i], alloc: amts[i], traits: traitsFor(rars[i]), seed: rint(1e9) }; });
  const usd = priceU / 1e6 * ctx.sol;
  return { priceU, cards, pull: { id: pullId, packId: pack.id, price: priceU, ts, ids: cards.map(c => c.id), best: rars[rars.length - 1], total: amts.reduce((a, b) => a + b, 0),
    usd, rips: usd / ctx.rips, solPx: ctx.sol, ripsPx: ctx.rips, ripsLive: !!ctx.live, sig: "SIM-" + hex(16) } };
}
const cardMap = () => new Map(S.cards.map(c => [c.id, c]));
const pullCards = p => S.cards.filter(c => c.pull === p.id).sort((a, b) => a.i - b.i);
const packOf = id => PACKS.find(p => p.id === id) || PACKS[0];
const stats = () => {
  const uniq = new Set(S.cards.map(c => c.mint || "d:" + c.symbol)), held = S.cards.filter(c => !c.sold);
  return { packs: S.packs.length, spent: S.spent, tokens: uniq.size, cards: S.cards.length, leg: S.cards.filter(c => c.rarity === "legendary").length,
    held: held.length, sold: S.cards.length - held.length, value: held.reduce((s, c) => s + c.alloc, 0), returned: S.sales.reduce((s, x) => s + x.proceeds, 0) };
};
// Sell value: each held coin is sold for $RIPS and the $RIPS swapped back to SOL, at the latest prices (coin units x coin price / SOL price).
// Cards with no coin price (sample coins, older saves) are valued at their allocation. The value is capped at 0 to 5x the allocation so a bad quote can't inflate a demo.
function sellQuote() {
  const rows = new Map(); let capped = false; const sp = PX.sol > 0 ? PX.sol : S.lastSol > 0 ? S.lastSol : 0, rp = ripsPx();
  for (const c of S.cards) { if (c.sold) continue;
    const cur = c.mint ? curPx(c.mint) : null; let v, ok;
    if (c.qty > 0 && cur && sp > 0) { v = Math.round(c.qty * cur / sp * 1e6); ok = true; }
    else { ok = c.px > 0 && !!cur; v = Math.round(c.alloc * (ok ? cur / c.px : 1)); }
    if (v > c.alloc * 5) { v = c.alloc * 5; capped = true; }
    const k = c.mint || "d:" + c.symbol, r = rows.get(k) || { key: k, name: c.name, symbol: c.symbol, mint: c.mint, n: 0, cost: 0, value: 0, rips: 0, priced: 0, ids: [] };
    r.n++; r.cost += c.alloc; r.value += v; r.rips += sp > 0 ? v / 1e6 * sp / rp : 0; r.priced += ok ? 1 : 0; r.ids.push([c.id, v]); rows.set(k, r); }
  const list = [...rows.values()].sort((a, b) => b.value - a.value);
  return { list, positions: list.length, cards: list.reduce((s, r) => s + r.n, 0), cost: list.reduce((s, r) => s + r.cost, 0), total: list.reduce((s, r) => s + r.value, 0), rips: list.reduce((s, r) => s + r.rips, 0), capped, pricedAny: list.some(r => r.priced), sp, rp };
}
function sellAll() {
  const q = sellQuote(); if (!q.cards) return null; const ts = Date.now(), sid = "SL" + hex(10), byId = new Map(S.cards.map(c => [c.id, c]));
  q.list.forEach(r => r.ids.forEach(([id, v]) => { const c = byId.get(id); if (c && !c.sold) c.sold = { ts, value: v, sale: sid }; }));
  S.bal += q.total; S.sales.unshift({ id: sid, ts, positions: q.positions, cards: q.cards, cost: q.cost, proceeds: q.total, rips: q.rips, solPx: q.sp, ripsPx: q.rp, items: q.list.map(r => ({ symbol: r.symbol, name: r.name, mint: r.mint, n: r.n, cost: r.cost, value: r.value, rips: r.rips, priced: r.priced > 0 })) });
  S.pool.back += q.rips; S.pool.swaps += q.cards + 1; // every coin sold for $RIPS, then one $RIPS -> SOL swap
  save(); return q;
}
const pct = v => String(v < 1 ? +v.toFixed(2) : +v.toFixed(1));
// Expected figures per pack. The pack price is always fully split across the cards, so the simulated EV at pull time is exactly 1.00x.
// Average allocation per card by rarity = price * rarityWeight / (cards * average weight); the +-25% jitter averages out.
function packStats(p) {
  const n = p.cards, priceU = Math.round(p.price * 1e6), avgW = RARITY.reduce((a, R) => a + p.odds[R.k] / 100 * R.w, 0);
  return { n, priceU, rows: RARITY.map(R => ({ R, pr: p.odds[R.k] / 100, per: n * p.odds[R.k] / 100, alloc: Math.round(priceU * R.w / (n * avgW)) })) };
}
const better = (a, b) => RI[b.rarity] - RI[a.rarity] || b.alloc - a.alloc || b.ts - a.ts;

// ---------- sound (WebAudio synth, no assets) ----------
// v2 engine: soft-clipped master bus, dark stereo reverb with pre-delay, ping-pong echo, FM bells, formant choir, brass stabs, risers and sub impacts.
const Snd = (() => {
  let ctx = null, master = null, rev = null, echo = null, nb = null; const N = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568], PENT = [0, 2, 4, 7, 9];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12), r1 = () => Math.random();
  const ir = (c, sec, pw, pre) => { const n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate), p = Math.floor(c.sampleRate * pre);
    for (let ch = 0; ch < 2; ch++) { const a = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const k = i / n; lp += ((r1() * 2 - 1) * Math.pow(1 - k, pw) - lp) * (.92 - .8 * k); a[i] = i < p ? 0 : lp * 2.2; } } return b; };
  const ac = () => { if (S.muted) return null;
    try { if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = .85;
        const sh = ctx.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; cv[i] = Math.tanh(x * 1.7) / Math.tanh(1.7); } sh.curve = cv;
        const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -16; cp.knee.value = 14; cp.ratio.value = 5; cp.attack.value = .004; cp.release.value = .22; master.connect(sh); sh.connect(cp); cp.connect(ctx.destination);
        rev = ctx.createConvolver(); rev.buffer = ir(ctx, 2.8, 2.2, .022); const rg = ctx.createGain(); rg.gain.value = .62; rev.connect(rg); rg.connect(master);
        echo = ctx.createGain(); const dl = ctx.createDelay(1), fb = ctx.createGain(), lf = ctx.createBiquadFilter(); dl.delayTime.value = .21; fb.gain.value = .36; lf.type = "lowpass"; lf.frequency.value = 3400; echo.connect(dl); dl.connect(lf); lf.connect(fb); fb.connect(dl); lf.connect(master); lf.connect(rev); }
      if (ctx.state === "suspended") ctx.resume(); return ctx; } catch { return null; } };
  const out = (node, send = .15, ec = 0) => { node.connect(master); if (send) { const g = ctx.createGain(); g.gain.value = send; node.connect(g); g.connect(rev); } if (ec) { const g = ctx.createGain(); g.gain.value = ec; node.connect(g); g.connect(echo); } };
  const pan = (c, v) => { if (!v || !c.createStereoPanner) return null; const p = c.createStereoPanner(); p.pan.value = v; return p; };
  const route = (c, g, o) => { const p = pan(c, o.pan); if (p) { g.connect(p); out(p, o.send, o.echo); } else out(g, o.send, o.echo); };
  // o: at, type, v (peak), a (attack), to (end freq), lp/lpTo (low-pass sweep), send (reverb), echo, pan, detune, vib [rate Hz, depth cents]
  const tone = (f, d, o = {}) => { const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0), os = c.createOscillator(), g = c.createGain(); let n = os;
    os.type = o.type || "sine"; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + d); if (o.detune && os.detune) os.detune.value = o.detune;
    if (o.vib && os.detune) { const lf = c.createOscillator(), lg = c.createGain(); lf.frequency.value = o.vib[0]; lg.gain.value = o.vib[1]; lf.connect(lg); lg.connect(os.detune); lf.start(t); lf.stop(t + d + .05); }
    if (o.lp) { const lf = c.createBiquadFilter(); lf.type = "lowpass"; lf.frequency.setValueAtTime(o.lp, t); if (o.lpTo) lf.frequency.exponentialRampToValueAtTime(o.lpTo, t + d); n.connect(lf); n = lf; }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v || .12, t + (o.a || .01)); g.gain.exponentialRampToValueAtTime(0.0001, t + d); n.connect(g); route(c, g, o); os.start(t); os.stop(t + d + .05); };
  // o: at, type (filter), f, to, q, v, a, swell (fade in instead of out), send, echo, pan
  const noise = (d, o = {}) => { const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0);
    if (!nb) { const n = c.sampleRate * 2; nb = c.createBuffer(1, n, c.sampleRate); const a = nb.getChannelData(0); for (let i = 0; i < n; i++) a[i] = r1() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = nb; f.type = o.type || "highpass"; f.Q.value = o.q || 1; f.frequency.setValueAtTime(o.f || 1800, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + d);
    const v = o.v || .2; g.gain.setValueAtTime(0.0001, t);
    if (o.swell) { g.gain.exponentialRampToValueAtTime(v, t + d * .9); g.gain.exponentialRampToValueAtTime(0.0001, t + d); } else { g.gain.exponentialRampToValueAtTime(v, t + (o.a || .002)); g.gain.exponentialRampToValueAtTime(0.0001, t + d); }
    s.connect(f); f.connect(g); route(c, g, o); s.start(t, r1() * 1.4); s.stop(t + d + .05); };
  // FM bell: inharmonic modulator that decays faster than the carrier gives a struck-metal shimmer
  const bell = (f, d, o = {}) => { const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0), car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * (o.ratio || 3.5); mg.gain.setValueAtTime(f * (o.idx || 2.2), t); mg.gain.exponentialRampToValueAtTime(f * .02, t + d * .75); mod.connect(mg); mg.connect(car.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v || .08, t + .004); g.gain.exponentialRampToValueAtTime(0.0001, t + d); car.connect(g); route(c, g, { send: .5, echo: .25, ...o });
    car.start(t); mod.start(t); car.stop(t + d + .05); mod.stop(t + d + .05); };
  // Formant choir: detuned saws through three vowel filters with vibrato and a slow swell
  const choir = (freqs, d, v, o = {}) => { const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0), F = o.vowel === "o" ? [[500, 1], [900, .5], [2600, .12]] : [[800, 1], [1150, .55], [2900, .2]];
    freqs.forEach((f, i) => { const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + (o.a || .35)); g.gain.setValueAtTime(v, t + d * .65); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      const lf = c.createOscillator(), lg = c.createGain(); lf.frequency.value = 5.2 + r1(); lg.gain.value = 9; lf.connect(lg); lf.start(t); lf.stop(t + d + .05); // one shared vibrato per voice
      F.forEach(([fq, gn]) => { const bp = c.createBiquadFilter(), gg = c.createGain(); bp.type = "bandpass"; bp.frequency.value = fq; bp.Q.value = 7; gg.gain.value = gn; bp.connect(gg); gg.connect(g);
        [-9, 8].forEach(dt2 => { const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.value = f; os.detune.value = dt2 + i * 2; lg.connect(os.detune); os.connect(bp); os.start(t); os.stop(t + d + .05); }); });
      route(c, g, { send: o.send ?? .8, pan: (i - (freqs.length - 1) / 2) * .22 }); }); };
  const sparkle = (n, t0, span, v = .035, oct = 2) => { for (let i = 0; i < n; i++) bell(N[PENT[i % 5] % 6] * oct * (i % 3 ? 1 : 2), .6, { at: t0 + r1() * span, v: v * (.6 + r1() * .8), pan: r1() * 1.6 - .8, ratio: 2.76, idx: 1.1 }); };
  const pad = (freqs, d, v, o = {}) => freqs.forEach((f, i) => { tone(f, d, { type: "sine", v, a: o.a || .2, lp: o.lp || 3000, send: o.send ?? .6, at: o.at || 0, detune: (i % 2 ? 1 : -1) * 7 }); tone(f * 1.002, d, { type: "triangle", v: v * .6, a: o.a || .2, lp: o.lp || 3000, send: o.send ?? .6, at: o.at || 0 }); });
  const impact = (v = .55, at = 0) => { tone(62, 1.5, { at, to: 22, v, a: .004, send: .2 }); tone(130, .6, { at, to: 44, type: "triangle", v: v * .55 }); noise(.07, { at, f: 4200, v: v * .9, send: .2 }); noise(.95, { at, type: "lowpass", f: 3400, to: 140, v: v * .75, send: .4 }); };
  const riser = (d, v = .12, at = 0) => { noise(d, { at, type: "bandpass", f: 260, to: 9000, q: .8, v, swell: true, send: .45 }); tone(80, d, { at, to: 960, type: "sawtooth", v: v * .5, a: d * .85, lp: 400, lpTo: 6200, send: .3 }); tone(160, d, { at, to: 1920, type: "square", v: v * .18, a: d * .9, lp: 500, lpTo: 7000, send: .25 }); };
  const arp = (notes, step, o = {}) => notes.forEach((f, i) => { bell(f, o.d || 1, { at: (o.at || 0) + i * step, v: o.v || .07, pan: ((i % 5) - 2) * .25, send: .7, echo: .35 }); });
  const safe = f => (...a) => { try { return f(...a); } catch (e) { console.warn("sound", e); } };
  const api = {
    unlock: ac,
    whoosh: () => { noise(.6, { type: "bandpass", f: 200, to: 4200, q: .9, v: .2, swell: true, send: .4 }); tone(150, .5, { to: 760, v: .05, send: .3 }); noise(.3, { at: .45, type: "bandpass", f: 3600, to: 900, v: .07, send: .4 }); },
    // charge: riser with accelerating heartbeat, crackle that thickens as the foil strains, rising bell hints
    charge: () => {
      riser(1.15, .1); [0, .3, .54, .74, .9, 1.03].forEach((t, i) => { tone(60, .24, { at: t, to: 32, v: .46 + i * .04, send: .1 }); noise(.09, { at: t, type: "lowpass", f: 420, v: .22 }); });
      for (let i = 0; i < 26; i++) noise(.02 + r1() * .03, { at: .12 + Math.pow(i / 26, .6) * 1, type: "bandpass", f: 3000 + r1() * 7000, q: 2.4, v: .07 + r1() * .12, pan: r1() * 1.4 - .7 });
      [0, 2, 4].forEach((k, i) => bell(N[k] * 2, .5, { at: .5 + i * .18, v: .02 + i * .008, send: .8 }));
    },
    // pack tear: sharp snap, crinkling foil grains, a stereo sweep and a low thump
    rip: () => { noise(.05, { f: 5200, v: .55 }); for (let i = 0; i < 24; i++) noise(.02 + r1() * .04, { at: .01 + i * .026 + r1() * .014, type: "bandpass", f: 2200 + r1() * 7000, q: 1.2, v: .1 + r1() * .2, pan: -.8 + i * .07 });
      noise(.65, { type: "bandpass", f: 1400, to: 9000, q: .8, v: .15, swell: true, send: .3 }); tone(150, .35, { to: 44, type: "sawtooth", v: .13, lp: 600, send: .1 }); },
    // pack burst: sub drop, crack, air blast, choir chord, bell shower with echo tail
    burst: () => {
      impact(.62); noise(.9, { type: "bandpass", f: 350, to: 13000, q: .7, v: .3, send: .55 });
      choir([130.81, 196, 261.63, 329.63, 392], 2.6, .018, { at: .05, a: .25 }); pad([261.63, 329.63, 392, 523.25, 783.99], 2.1, .04, { a: .3, at: .06 });
      arp([N[0], N[1], N[2], N[3], N[4], N[5]], .055, { at: .08, v: .06, d: 1.3 }); sparkle(14, .15, 1.3, .04, 2);
    },
    flip: () => { noise(.14, { type: "bandpass", f: 1500, to: 4800, v: .1, swell: true }); tone(980, .06, { type: "triangle", v: .05 }); bell(1760, .22, { v: .018, send: .4 }); },
    // card foil tear: line unzips with rising pitch, then a pop and flap flutter
    tear: () => { for (let i = 0; i < 18; i++) noise(.022 + r1() * .025, { at: i * .02 + r1() * .008, type: "bandpass", f: 1800 + i * 260 + r1() * 900, q: 1.6, v: .15 + r1() * .15, pan: -.7 + i * .08 });
      noise(.34, { type: "bandpass", f: 900, to: 5200, q: .9, v: .12, swell: true }); noise(.04, { at: .33, f: 5200, v: .4 }); noise(.3, { at: .36, type: "bandpass", f: 700, to: 300, v: .1, send: .2 }); tone(120, .2, { at: .33, to: 55, v: .15 }); },
    reveal(ri) {
      if (ri === 0) { bell(N[0], .5, { v: .07 }); return; }
      if (ri === 1) { bell(N[0], .5, { v: .08 }); bell(N[1], .7, { at: .08, v: .08 }); sparkle(3, .1, .3, .03); return; }
      if (ri === 2) { noise(.32, { type: "highpass", f: 3000, to: 9000, v: .12, swell: true, send: .4 }); arp([N[0], N[1], N[2], N[3]], .075, { at: .2, v: .08, d: 1 }); pad([392, 523.25, 659.25], 1.3, .035, { at: .25 }); sparkle(7, .35, .6, .035); return; }
      if (ri === 3) { noise(.05, { f: 6000, v: .5 }); noise(.07, { at: .13, f: 5000, v: .4 }); impact(.45); choir([196, 233.08, 293.66, 392], 1.9, .016, { at: .08, a: .18 });
        [0, 3, 7, 12].forEach((s, i) => tone(hz(55 + s), .8, { at: .1, type: "sawtooth", v: .035, lp: 3800, lpTo: 900, send: .6, detune: i * 4 })); arp([N[1], N[2], N[3], N[4], N[3]], .07, { at: .22, v: .06 }); sparkle(11, .3, .9, .04); return; }
      riser(.5, .16); impact(.75, .5); choir([130.81, 196, 261.63, 329.63, 392, 523.25], 3.4, .02, { at: .5, a: .4 }); pad([130.81, 196, 261.63, 329.63, 392, 523.25], 3, .055, { at: .52, a: .1, lp: 2400 });
      [0, 4, 7, 12, 16].forEach((s, i) => tone(hz(48 + s), 2.4, { at: .52 + i * .015, type: "sawtooth", v: .035, a: .06, lp: 2000, lpTo: 800, send: .5 }));
      arp([N[3], N[4], N[5], N[3] * 2, N[4] * 2, N[5] * 2], .1, { at: .9, v: .075, d: 2 }); sparkle(30, .8, 2.4, .045, 2); noise(1.4, { at: .5, type: "highpass", f: 5000, v: .06, send: .7 });
    },
    // battle sounds
    tick: () => { tone(1500, .05, { type: "triangle", v: .05 }); },
    count: n => { if (n > 0) { tone(440, .22, { type: "square", v: .05, lp: 2000, send: .3 }); bell(880, .3, { v: .05 }); } else { impact(.5); tone(880, .5, { type: "square", v: .06, lp: 3000, send: .4 }); arp([N[0], N[2], N[3]], .05, { v: .07 }); } },
    vs: () => { impact(.55); noise(.5, { type: "bandpass", f: 700, to: 7000, q: .8, v: .18, swell: true }); choir([98, 146.83], 1.6, .018, { vowel: "o", a: .2 }); },
    tally: (k = 0) => { bell(N[PENT[k % 5] % 6] * (1 + Math.floor(k / 5) * .5), .25, { v: .035, send: .3 }); },
    win: () => { impact(.6); choir([196, 261.63, 329.63, 392, 523.25], 3, .02, { at: .05, a: .25 }); arp([N[0], N[1], N[2], N[3], N[4], N[5], N[3] * 2], .09, { at: .15, v: .08, d: 1.6 }); sparkle(24, .4, 2.2, .04, 2); },
    lose: () => { tone(220, 1.1, { to: 110, type: "sawtooth", v: .06, lp: 900, lpTo: 220, send: .5 }); [0, -3, -7].forEach((s, i) => bell(hz(64 + s), 1.4, { at: .1 + i * .22, v: .05, ratio: 2.1, idx: 1.4 })); noise(.8, { type: "lowpass", f: 900, to: 90, v: .12, send: .4 }); },
    coins: (n = 10, at = 0) => { for (let i = 0; i < n; i++) bell(2300 + r1() * 1900, .35, { at: at + i * .055 + r1() * .03, v: .035, ratio: 2.76, idx: 1.2, pan: r1() * 1.6 - .8, echo: .3 }); }
  };
  Object.keys(api).forEach(k => { api[k] = safe(api[k]); });
  return api;
})();

// ---------- artwork ----------
const GEM = ["<circle cx='8' cy='8' r='5'/>", "<path d='M8 2c4 1 6 4 5 8-4 1-7-1-8-5z'/>", "<path d='M8 1l6 7-6 7-6-7z'/>", "<path d='M8 1.5l5.5 3.2v6.6L8 14.5l-5.5-3.2V4.7z'/>", "<path d='M8 1l2 4.6 5 .5-3.8 3.3 1.2 4.9L8 11.7 3.6 14.3l1.2-4.9L1 6.1l5-.5z'/>"];
const gem = ri => `<svg class="rp-gem" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor">${GEM[ri]}</svg>`;
const SPROUT = `<path d="M16 26V14m0 0c0-4 3-7 8-7 0 5-3 8-8 8m0-1c0-3-2-5-6-5 0 4 2 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;
let uid = 0;
function artBg(c) {
  const R = RARITY[RI[c.rarity]], id = "ab" + (++uid), v = c.seed % 6, h = Math.floor(c.seed / 6), a = R.c, b = R.c2;
  const rr = n => (Math.imul(h ^ (n * 97 + 13), 2654435761) >>> 0) / 4294967296;
  let d = "";
  if (v === 0) for (let i = 0; i < 18; i++) { const t = i / 18 * TAU; d += `<path d="M100,75L${(100 + Math.cos(t) * 170).toFixed(1)},${(75 + Math.sin(t) * 170).toFixed(1)}" stroke="${a}" stroke-opacity=".17" stroke-width="${(3 + rr(i) * 5).toFixed(1)}"/>`; }
  else if (v === 1) for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) { const cx = x * 26 + (y % 2) * 13 - 6, cy = y * 22 - 4; d += `<path d="M${cx},${cy - 13}l11,6.5v13l-11,6.5-11-6.5v-13z" fill="none" stroke="${a}" stroke-opacity="${(.08 + rr(x * 9 + y) * .18).toFixed(2)}"/>`; }
  else if (v === 2) for (let i = 0; i < 14; i++) d += `<path d="M0,0c10,-4 20,0 24,10c-10,4 -20,0 -24,-10z" transform="translate(${(rr(i) * 200).toFixed(0)},${(rr(i + 30) * 150).toFixed(0)}) rotate(${(rr(i + 60) * 360).toFixed(0)}) scale(${(.7 + rr(i + 90) * 1.3).toFixed(2)})" fill="${a}" fill-opacity="${(.1 + rr(i + 5) * .16).toFixed(2)}"/>`;
  else if (v === 3) { for (let i = 0; i < 5; i++) d += `<ellipse cx="100" cy="75" rx="${40 + i * 24}" ry="${18 + i * 12}" transform="rotate(${-25 + i * 9} 100 75)" fill="none" stroke="${a}" stroke-opacity=".22"/>`; for (let i = 0; i < 9; i++) d += `<circle cx="${(rr(i) * 200).toFixed(0)}" cy="${(rr(i + 20) * 150).toFixed(0)}" r="${(1.5 + rr(i + 40) * 2.5).toFixed(1)}" fill="${a}" fill-opacity=".5"/>`; }
  else if (v === 4) for (let i = 0; i < 9; i++) { let p = `M0,${i * 18}`; for (let x = 0; x <= 200; x += 20) p += `L${x},${(i * 18 + Math.sin(x / 32 + i + rr(i) * 6) * 9).toFixed(1)}`; d += `<path d="${p}" fill="none" stroke="${a}" stroke-opacity="${(.1 + rr(i + 50) * .2).toFixed(2)}" stroke-width="2"/>`; }
  else { const pts = Array.from({ length: 16 }, (_, i) => [rr(i) * 200, rr(i + 70) * 150]); pts.forEach((p, i) => { const q = pts[(i + 1 + Math.floor(rr(i + 3) * 3)) % 16]; d += `<path d="M${p[0].toFixed(0)},${p[1].toFixed(0)}L${q[0].toFixed(0)},${q[1].toFixed(0)}" stroke="${a}" stroke-opacity=".28"/><circle cx="${p[0].toFixed(0)}" cy="${p[1].toFixed(0)}" r="${(1.2 + rr(i + 9) * 2).toFixed(1)}" fill="${a}" fill-opacity=".7"/>`; }); }
  if (c.rarity === "legendary") for (let i = 0; i < 22; i++) d += `<circle cx="${(rr(i + 200) * 200).toFixed(0)}" cy="${(rr(i + 240) * 150).toFixed(0)}" r="${(.6 + rr(i + 280) * 1.6).toFixed(1)}" fill="#fff4c4" fill-opacity=".8"/>`;
  return `<svg class="rc-bg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><radialGradient id="${id}" cx=".5" cy=".42" r=".85"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="#040d09"/></radialGradient></defs><rect width="200" height="150" fill="url(#${id})"/>${d}</svg>`;
}
// Original fallback mascot: a seedling critter whose look comes from the coin's name, so it stays consistent per token.
function mascot(seed) {
  const h = hash(seed), hue = h % 360, acc = (h >> 8) % 4, mo = (h >> 12) % 3, body = `hsl(${hue} 62% 50%)`, dark = `hsl(${hue} 60% 28%)`, light = `hsl(${(hue + 30) % 360} 80% 74%)`;
  const mouth = mo === 0 ? `<path d="M42 66q8 7 16 0" fill="none" stroke="${dark}" stroke-width="2.6" stroke-linecap="round"/>` : mo === 1 ? `<ellipse cx="50" cy="68" rx="4.5" ry="5" fill="${dark}"/>` : `<path d="M42 65q8 4 16 0" fill="none" stroke="${dark}" stroke-width="2.6" stroke-linecap="round"/><path d="M50 65v4" stroke="${dark}" stroke-width="2.2"/>`;
  const extra = acc === 0 ? "" : acc === 1 ? `<path d="M30 30l7-12 7 8 6-11 6 11 7-8 7 12z" fill="#ffd466" stroke="#b8720a" stroke-width="1.5"/>` : acc === 2 ? `<rect x="31" y="44" width="38" height="11" rx="5" fill="#0a0f0c"/><path d="M31 49h38" stroke="#3a4a42" stroke-width="1.5"/>` : `<path d="M20 44q30-12 60 0" fill="none" stroke="#ff6b6b" stroke-width="5" stroke-linecap="round"/>`;
  const eyes = acc === 2 ? "" : `<circle cx="39" cy="50" r="7" fill="#fff"/><circle cx="61" cy="50" r="7" fill="#fff"/><circle cx="40.5" cy="51" r="3.4" fill="#10201a"/><circle cx="62.5" cy="51" r="3.4" fill="#10201a"/>`;
  return `<svg class="rc-mascot" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="300" height="300" aria-hidden="true"><rect width="100" height="100" fill="${dark}"/><circle cx="50" cy="56" r="36" fill="${body}"/><ellipse cx="38" cy="40" rx="14" ry="9" fill="${light}" opacity=".35"/><path d="M50 22c-1-9 5-16 15-17 0 9-5 15-15 17z" fill="#3bb97a"/><path d="M50 22c1-6-3-11-10-12 0 6 3 10 10 12z" fill="#2f9e66"/>${eyes}${extra}<circle cx="30" cy="62" r="5" fill="#ff8aa0" opacity=".45"/><circle cx="70" cy="62" r="5" fill="#ff8aa0" opacity=".45"/>${mouth}</svg>`;
}
const logo = c => c.img ? `<span class="rc-logo"><img class="rp-img" src="${esc(c.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-s="${esc(c.symbol + c.name)}"></span>` : `<span class="rc-logo">${mascot(c.symbol + c.name)}</span>`;
document.addEventListener("error", e => {
  const i = e.target; if (!i || i.tagName !== "IMG") return; const c = i.classList;
  if (c.contains("rp-img")) i.replaceWith(Object.assign(document.createElement("span"), { innerHTML: mascot(i.dataset.s || "?") }).firstChild);
  else if (c.contains("rc-frame")) { i.closest(".rc-art")?.classList.add("noframe"); i.remove(); }
  else if (c.contains("pk-img")) i.replaceWith(Object.assign(document.createElement("span"), { innerHTML: packArt(packOf(i.dataset.pk)) }).firstChild);
}, true);

function cardHTML(c) {
  const ri = RI[c.rarity], R = RARITY[ri], t = c.traits, fin = t.finish.toLowerCase().replace(/\s/g, "");
  return `<div class="rc r-${c.rarity} f-${fin}${c.sold ? " sold" : ""}" data-card="${esc(c.id)}" style="--rc:${R.c};--rc2:${R.c2}"><div class="rc-in">
    <div class="rc-top"><span class="rc-rar">${gem(ri)}${R.n}</span><span class="rc-amt" title="Simulated value at pull time">${c.usd > 0 ? usd2(c.usd) : sol(c.alloc) + " SOL"}</span></div>
    <div class="rc-art">${artBg(c)}<i class="rc-rays"></i><i class="rc-tex"></i><i class="rc-spark"></i>${logo(c)}<img class="rc-frame" src="${FRAME(c.rarity)}" alt="" draggable="false"><i class="rc-vig"></i></div>
    <div class="rc-id"><div class="rc-name">${esc(c.name)}</div><div class="rc-tick">$${esc(c.symbol)}</div></div>
    <div class="rc-traits"><span>${t.finish}</span><span>${t.edition}</span><span>${t.momentum}</span></div>
    <div class="rc-foot"><span class="rc-serial">No. ${esc(c.id.slice(3))}</span><span>${c.rips > 0 ? amt(c.rips) + " RIPS" : "Sim. " + sol(c.alloc)}</span></div>
    <i class="rc-foil"></i><i class="rc-shine"></i>${c.sold ? `<span class="rc-sold">Sold</span>` : ""}</div></div>`;
}

// ---------- pack artwork ----------
function packArt(p) {
  const W = 220, H = 320, id = "pk" + (++uid); let top = "", bot = "", crT = "", crB = "";
  for (let x = 10; x <= 210; x += 5) top += ` L${x},${((x - 10) / 5) % 2 ? 15 : 6}`;
  for (let x = 210; x >= 10; x -= 5) bot += ` L${x},${H - (((210 - x) / 5) % 2 ? 15 : 6)}`;
  const body = `M10,12${top} Q219,${H / 2} 210,${H - 12}${bot} Q1,${H / 2} 10,12 Z`; // pillow silhouette: sides bow outwards
  const M = { seed: { base: [p.a, "#1d7a4e", "#0b3a26"], tex: .5 }, grove: { base: ["#7ff3dc", "#1aa6a0", "#073c48"], tex: .1 }, orchard: { base: ["#fff0b0", "#e8b53c", "#7a4a08"], tex: .05 } }[p.id];
  const fil = `<filter id="${id}n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${p.id === "seed" ? .9 : .5}" numOctaves="2" seed="${p.id.length}"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0"/></filter>`;
  let deco = "", mid = "";
  if (p.id === "seed") { // matte recycled paper, stitched seams, leaf print, paper label
    for (let i = 0; i < 14; i++) deco += `<path d="M0,0c9,-4 18,0 22,9c-9,4 -18,0 -22,-9z" transform="translate(${(i * 53) % 200 + 12},${(i * 37) % 220 + 44}) rotate(${i * 47}) scale(${.8 + (i % 3) * .3})" fill="#eaffd8" fill-opacity=".11"/>`;
    deco += `<path d="M24,30V${H - 30}M${W - 24},30V${H - 30}" stroke="#eaffd8" stroke-opacity=".5" stroke-dasharray="5 4" stroke-width="1.6" fill="none"/>`;
    mid = `<rect x="52" y="198" width="116" height="44" rx="5" fill="#f4ecd2" fill-opacity=".92"/><rect x="56" y="202" width="108" height="36" rx="3" fill="none" stroke="#2b5a3d" stroke-width="1" stroke-dasharray="3 2"/>`;
  } else if (p.id === "grove") { // brushed metallic teal with a holographic stripe
    for (let i = 0; i < 46; i++) deco += `<path d="M0,${i * 7}H${W}" stroke="#fff" stroke-opacity="${i % 3 ? .04 : .09}"/>`;
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) deco += `<path d="M${i * 40 + (r % 2) * 20},${74 + r * 50}l12,-26 12,26zM${i * 40 + (r % 2) * 20 + 2},${90 + r * 50}l10,-20 10,20z" fill="#fff" fill-opacity=".07"/>`;
    deco += `<defs><linearGradient id="${id}h" x1="0" x2="1"><stop offset="0" stop-color="#ff7ad9"/><stop offset=".3" stop-color="#7affd8"/><stop offset=".6" stop-color="#7ab8ff"/><stop offset="1" stop-color="#ffe27a"/></linearGradient></defs><rect x="0" y="186" width="${W}" height="9" fill="url(#${id}h)" fill-opacity=".75"/><rect x="0" y="262" width="${W}" height="5" fill="url(#${id}h)" fill-opacity=".55"/>`;
    mid = `<rect x="48" y="198" width="124" height="44" rx="10" fill="#031a22" fill-opacity=".72" stroke="#7ff3dc" stroke-opacity=".6"/>`;
  } else { // gold foil: radial burst, embossed frame, jewels
    for (let i = 0; i < 18; i++) { const t = i / 18 * TAU; deco += `<path d="M110,150L${(110 + Math.cos(t) * 220).toFixed(0)},${(150 + Math.sin(t) * 220).toFixed(0)}" stroke="#fff" stroke-opacity=".13" stroke-width="7"/>`; }
    for (let i = 1; i < 5; i++) deco += `<circle cx="110" cy="150" r="${i * 30}" fill="none" stroke="#7a4a08" stroke-opacity=".35" stroke-width="1.4"/>`;
    deco += `<rect x="22" y="30" width="${W - 44}" height="${H - 60}" rx="14" fill="none" stroke="#fff6c8" stroke-opacity=".75" stroke-width="2"/><rect x="28" y="36" width="${W - 56}" height="${H - 72}" rx="10" fill="none" stroke="#7a4a08" stroke-opacity=".6"/>`;
    for (let i = 0; i < 10; i++) deco += `<path d="M0,-7L2,-2 7,0 2,2 0,7-2,2-7,0-2,-2z" transform="translate(${(i * 71) % 180 + 20},${(i * 47) % 230 + 42}) scale(${.6 + (i % 3) * .4})" fill="#fffbe0" fill-opacity=".85"/>`;
    mid = `<rect x="46" y="198" width="128" height="46" rx="8" fill="#1a0f02" fill-opacity=".82" stroke="#fff0b0" stroke-width="1.5"/>`;
  }
  const dark = p.id === "orchard" ? "#2a1802" : p.ink, ink = p.id === "seed" ? "#173b28" : p.id === "orchard" ? "#fff0b0" : p.ink;
  const gems = RARITY.map((R, i) => `<g transform="translate(${64 + i * 23},262)"><circle r="8" fill="#000" fill-opacity=".45"/><circle r="6" fill="${R.c}" stroke="#fff" stroke-opacity=".7"/><circle cx="-1.8" cy="-2" r="1.8" fill="#fff" fill-opacity=".8"/></g>`).join("");
  return `<svg class="pk-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs>${fil}
  <linearGradient id="${id}" x1="0" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${M.base[0]}"/><stop offset=".5" stop-color="${M.base[1]}"/><stop offset="1" stop-color="${M.base[2]}"/></linearGradient>
  <linearGradient id="${id}e" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".5"/><stop offset=".16" stop-color="#000" stop-opacity="0"/><stop offset=".84" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
  <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".3" stop-color="#fff" stop-opacity=".08"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <clipPath id="${id}c"><path d="${body}"/></clipPath></defs>
  <path d="${body}" fill="url(#${id})"/><g clip-path="url(#${id}c)">${deco}
  <rect width="${W}" height="${H}" filter="url(#${id}n)" opacity="${M.tex}"/>
  ${Array.from({ length: 40 }, (_, i) => `<path d="M${12 + i * 5},14v28M${12 + i * 5},${H - 42}v28" stroke="#000" stroke-opacity=".2" stroke-width="1.3"/>`).join("")}
  <rect y="0" width="${W}" height="46" fill="#fff" fill-opacity=".14"/><rect y="${H - 46}" width="${W}" height="46" fill="#000" fill-opacity=".22"/>
  <rect width="${W}" height="${H}" fill="url(#${id}e)"/><path d="M-10,-10H${W * .8}L${W * .2},${H + 10}H-10Z" fill="url(#${id}s)"/>
  <path class="pk-sheen" d="M-50,0L-10,0L70,320L30,320Z" fill="#fff" fill-opacity=".24"/></g>
  <path d="${body}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.4"/>
  <g transform="translate(110,128)"><circle r="45" fill="#04100a" fill-opacity=".6" stroke="${ink}" stroke-opacity=".85" stroke-width="2.4"/><circle r="39" fill="none" stroke="${ink}" stroke-opacity=".35"/><g transform="translate(-26,-26) scale(1.6)" style="color:${ink}">${SPROUT}</g></g>
  <text x="110" y="184" text-anchor="middle" font-family="Fraunces,Georgia,serif" font-weight="800" font-size="${p.name.length > 12 ? 20 : 26}" fill="${ink}" stroke="#000" stroke-opacity=".35" stroke-width=".6">${esc(p.name.toUpperCase().replace(" PACK", ""))}</text>${mid}
  <text x="110" y="217" text-anchor="middle" font-family="Fraunces,Georgia,serif" font-weight="800" font-size="19" fill="${p.id === "seed" ? "#173b28" : "#fff"}">SAPLING RIPS</text>
  <text x="110" y="234" text-anchor="middle" font-family="Geist,system-ui,sans-serif" font-weight="600" font-size="10.5" fill="${p.id === "seed" ? "#2b5a3d" : "#fff"}" fill-opacity=".9">${p.cards} CARDS · DEMO PACK</text>${gems}
  <rect x="76" y="280" width="68" height="20" rx="10" fill="#04100a" fill-opacity=".7"/><text x="110" y="294" text-anchor="middle" font-family="Geist,system-ui,sans-serif" font-weight="700" font-size="12" fill="#fff">${p.price} SOL</text></svg>`;
}
const ZZ = Array.from({ length: 27 }, (_, k) => [100 - k * 100 / 26, 27 + (k % 2 ? 2.4 : -2.4) + Math.sin(k * 12.9898) * 1.2]), zf = q => `${q[0].toFixed(1)}% ${q[1].toFixed(1)}%`;
const tornPoly = { top: `polygon(0 0,100% 0,${ZZ.map(zf).join(",")})`, bot: `polygon(${ZZ.slice().reverse().map(zf).join(",")},100% 100%,0 100%)` };
const tornPath = "M" + ZZ.map(q => `${q[0].toFixed(1)},${(q[1] * 1.4).toFixed(1)}`).join(" L"); // the same jagged line as an SVG path in a 100x140 box
const CRACKS = ["M110,54 L96,80 L118,104 L92,132 L112,160 L100,190", "M110,54 L128,76 L112,98 L140,122 L124,150", "M16,54 L52,60 L70,50 L108,58 L150,50 L204,56", "M96,80 L60,92 L44,120", "M140,122 L176,134 L190,162"];
const packImg = (p, cls = "") => `<img class="pk-img ${cls}" src="${p.img}" alt="" draggable="false" data-pk="${p.id}">`;
const packPhoto = p => `<div class="pk-photo" style="--pimg:url(${p.img})">${packImg(p)}<svg class="pk-cracks" viewBox="0 0 220 320" preserveAspectRatio="none" aria-hidden="true">${CRACKS.map((d, i) => `<path d="${d}" pathLength="1" style="--i:${i}"/>`).join("")}</svg></div>`;
// Videos are fetched ahead for the selected pack so the opening starts instantly; reused when the overlay opens.
const VC = new Map();
function vid(url, cls) { let v = VC.get(url); if (v) VC.delete(url); else { v = document.createElement("video"); v.src = url; }
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "auto"; v.disablePictureInPicture = true; v.tabIndex = -1; v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true"); v.className = cls; return v; }
function warm(p) { if (reduced() || navigator.connection?.saveData) return; [p.charge, p.open].forEach(u => { if (VC.has(u)) return; const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = u; v.load(); VC.set(u, v); }); }

// ---------- particles for the opening ----------
function makeFx(cv) {
  const g = cv.getContext("2d"); let ps = [], raf = 0, W = 0, H = 0;
  const size = () => { const r = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0); };
  size(); addEventListener("resize", size);
  const tick = () => {
    g.clearRect(0, 0, W, H); ps = ps.filter(p => --p.l > 0 && p.y < H + 40);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= p.f; p.r2 += p.vr; g.globalAlpha = Math.max(0, Math.min(1, p.l / p.m * 1.6)); g.fillStyle = p.c;
      if (p.t === "c") { g.globalCompositeOperation = "source-over"; g.save(); g.translate(p.x, p.y); g.rotate(p.r2); g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore(); }
      else { g.globalCompositeOperation = "lighter"; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1; raf = ps.length ? requestAnimationFrame(tick) : 0; if (!ps.length) g.clearRect(0, 0, W, H);
  };
  const go = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const k = () => reduced() ? .25 : 1;
  return {
    burst(x, y, c, n, o = {}) { n = Math.ceil(n * k()); for (let i = 0; i < n; i++) { const a = rnd() * TAU, s = (o.sp || 6) * (.3 + rnd() * .9), l = 40 + rnd() * 40; ps.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (o.up || 0), g: o.g ?? .12, f: .985, l, m: l, r: 1.4 + rnd() * 3, r2: 0, vr: 0, c, t: "d" }); } go(); },
    confetti(cols, n = 170) { n = Math.ceil(n * k()); for (let i = 0; i < n; i++) { const l = 170 + rnd() * 80; ps.push({ x: rnd() * W, y: -20 - rnd() * 120, vx: (rnd() - .5) * 3, vy: 2 + rnd() * 4, g: .04, f: .995, l, m: l, r: 4 + rnd() * 5, r2: rnd() * TAU, vr: (rnd() - .5) * .3, c: cols[i % cols.length], t: "c" }); } go(); },
    destroy() { cancelAnimationFrame(raf); removeEventListener("resize", size); ps = []; }
  };
}

// ---------- modals ----------
const modals = [];
function openModal(html, cls = "") {
  const last = document.activeElement, back = document.createElement("div"); back.className = "rp-mb";
  back.innerHTML = `<div class="rp-modal ${cls}" role="dialog" aria-modal="true">${html}</div>`; document.body.append(back);
  const m = { el: back, last }; modals.push(m);
  back.addEventListener("click", e => { if (e.target === back || e.target.closest("[data-m=close]")) closeModal(m); });
  setTimeout(() => (back.querySelector("[data-m=close]") || back.querySelector("button"))?.focus({ preventScroll: true }), 30); return m;
}
function closeModal(m) { const i = modals.indexOf(m); if (i < 0) return; modals.splice(i, 1); m.el.remove(); try { m.last?.focus?.({ preventScroll: true }); } catch {} }
const closeModals = () => [...modals].forEach(closeModal);
function confirmBox(title, text, ok) {
  return new Promise(res => { const m = openModal(`<h2>${title}</h2><p class="muted">${text}</p><div class="rp-row"><button class="btn" data-m="close">Cancel</button><button class="btn danger" data-m="ok">${ok}</button></div>`, "sm");
    m.el.addEventListener("click", e => { if (e.target.closest("[data-m=ok]")) { closeModal(m); res(true); } else if (e.target === m.el || e.target.closest("[data-m=close]")) res(false); }); });
}

// ---------- card details + sharing ----------
const dt = ts => new Date(ts).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
function fundRows(c) {
  const pl = S.packs.find(x => x.id === c.pull), row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  if (!(c.rips > 0)) return row("Simulated allocation", `${sol(c.alloc)} SOL`) + row("Simulated value", `${sol(c.alloc)} SOL <small>at pull time, doesn't track the market</small>`);
  const cur = c.mint ? curPx(c.mint) : null, now = c.qty > 0 && cur ? c.qty * cur : null;
  return row("Funded by", `${sol(c.alloc)} SOL <small>≈ ${usd2(c.usd)}${pl?.solPx ? " at SOL " + usd2(pl.solPx) : ""}</small>`)
    + row("Swapped to $RIPS", `${amt(c.rips)} RIPS <small>@ ${D.price(pl?.ripsPx || ripsPx())}${pl?.ripsLive ? "" : " (sim.)"}</small>`)
    + row("Pool House bought", c.qty > 0 ? `${amt(c.qty)} $${esc(c.symbol)} <small>@ ${D.price(c.px)} at pull</small>` : `<small>${c.demo ? "sample coin, nothing to price" : "no price available for this coin"}</small>`)
    + row("Value now", now != null ? `${usd2(now)} <small>${pctTxt(now, c.usd)} vs pull, live coin price</small>` : `${usd2(c.usd)} <small>at pull time</small>`);
}
function openCard(id) {
  const c = cardMap().get(id); if (!c) return; const R = RARITY[RI[c.rarity]], t = c.traits, pk = packOf(c.pack);
  const copies = S.cards.filter(x => x.id !== c.id && (c.mint ? x.mint === c.mint : x.symbol === c.symbol && !x.mint)).sort(better);
  const tile = (k, v) => `<div><span>${k}</span><b>${esc(v)}</b></div>`;
  const m = openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button>
    <div class="rp-m-card" style="--rc:${R.c}">${cardHTML(c)}</div>
    <div class="rp-m-info"><div><span class="rp-chip" style="--rc:${R.c}">${gem(RI[c.rarity])}${R.n}</span><h2>${esc(c.name)}</h2><p class="muted">$${esc(c.symbol)}${c.demo ? " · sample coin" : ""}</p></div>
    <dl class="rp-dl">${fundRows(c)}
    <div><dt>Status</dt><dd>${c.sold ? `Sold for ${sol(c.sold.value)} SOL <small>simulated, ${esc(dt(c.sold.ts))}</small>` : "Held"}</dd></div><div><dt>Pack</dt><dd>${esc(pk.name)}</dd></div><div><dt>Discovered</dt><dd>${dt(c.ts)}</dd></div><div><dt>Card ID</dt><dd><code>${esc(c.id)}</code></dd></div>
    <div><dt>Mint</dt><dd>${c.mint ? `<code>${esc(short(c.mint, 6, 6))}</code>` : "Sample coin, no mint"}</dd></div></dl>
    <div><h3>Collectible attributes</h3><div class="rp-tiles">${tile("Finish", t.finish)}${tile("Edition", t.edition)}${tile("Momentum", t.momentum)}${tile("Volume", t.volume)}${tile("Market class", t.cls)}${tile("Ecosystem", t.eco)}</div>
    <p class="hint">Randomly assigned for fun. They say nothing about this token's real price, volume, safety or future performance.</p></div>
    ${copies.length ? `<div><h3>Other copies (${copies.length})</h3><div class="rp-copies">${copies.slice(0, 12).map(x => `<button class="rp-chip" data-open="${esc(x.id)}" style="--rc:${RARITY[RI[x.rarity]].c}">${gem(RI[x.rarity])}${sol(x.alloc)}</button>`).join("")}</div></div>` : ""}
    <div class="rp-row">${c.mint ? `<button class="btn" data-m="mint">Copy mint</button><a class="btn" href="#/token/${esc(c.mint)}" data-m="close">View in DEX</a>` : ""}<button class="btn primary" data-m="share">Share card</button></div></div>`, "card");
  m.el.addEventListener("click", e => {
    const o = e.target.closest("[data-open]"); if (o) { closeModal(m); openCard(o.dataset.open); return; }
    if (e.target.closest("[data-m=mint]")) D.copy(c.mint, "Mint address copied");
    if (e.target.closest("[data-m=share]")) openShare(c);
    if (e.target.closest("a[data-m=close]")) closeOverlay();
  });
}
function openInside(p) {
  const { rows, n } = packStats(p), { coins, live } = pool(), pick = i => coins[(i * 3) % coins.length];
  const cards = RARITY.map((R, i) => { const t = pick(i + 1); return { id: "SR-PREVIEW", pull: "preview", i, pack: p.id, ts: Date.now(), mint: t.mint, name: t.name, symbol: t.symbol, img: t.img, demo: t.demo, rarity: R.k, alloc: rows[i].alloc,
    traits: { momentum: "Rising", volume: "Medium", cls: "Small", eco: "Sapling", finish: FINISH[R.k][0][0], edition: "Community" }, seed: hash(R.k + p.id) % 1e9 }; });
  const tok = t => `<span class="rp-tok"><span class="rp-tok-l">${t.img ? `<img class="rp-img" src="${esc(t.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-s="${esc(t.symbol + t.name)}">` : mascot(t.symbol + t.name)}</span>$${esc(t.symbol)}</span>`;
  const shown = coins.slice(0, 160);
  openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><div><span class="rp-chip" style="--rc:${p.a}">${esc(p.name)}</span><h2>What's inside</h2>
    <p class="muted">${n} cards per pack, ${p.price} SOL (demo). Each card is a random token from the list below with a random rarity. The tokens in these examples are just samples.</p></div>
    <div class="rp-in-row">${cards.map((c, i) => `<div class="rp-in-cell" style="--rc:${RARITY[i].c}"><div class="rp-in-card">${cardHTML(c)}</div><b>${RARITY[i].n}</b><span>${pct(p.odds[RARITY[i].k])}% per card</span><span>${+rows[i].per.toFixed(2)} per pack</span><span>~${sol(rows[i].alloc)} SOL each</span></div>`).join("")}</div>
    <div class="rp-ev"><b>Simulated EV: 1.00×</b><p>Your SOL is swapped into $RIPS, deposited in the Pool House, and the Pool House buys each coin with $RIPS. The full ${p.price} SOL is always split across the ${n} cards you pull, bigger shares going to rarer cards, so value at pull time equals the price. It is not a prediction: what a card is worth later depends on market moves, and rarity says nothing about a token's price, safety or performance.</p></div>
    <div><h3>Tokens that can appear (${coins.length}${live >= 16 ? "" : ", sample coins"})</h3><div class="rp-toks">${shown.map(tok).join("")}${coins.length > shown.length ? `<span class="rp-tok more">+${coins.length - shown.length} more</span>` : ""}</div><p class="hint">A token never shows up twice in the same pack, but can repeat across packs.</p></div>`, "inside");
}
const pctTxt = (v, c) => c > 0 ? `${v >= c ? "+" : ""}${((v / c - 1) * 100).toFixed(1)}%` : "";
async function openSell() {
  if (!S.cards.some(c => !c.sold)) return D.toast("There's nothing held to sell.", { ttl: 2000 });
  await refreshPx([...new Set(S.cards.filter(c => !c.sold && c.mint).map(c => c.mint))]); // latest SOL and coin prices before quoting
  const q = sellQuote(); if (!q.cards) return D.toast("There's nothing held to sell.", { ttl: 2000 });
  const rows = q.list.map(r => `<li><span class="rp-s-t"><b>$${esc(r.symbol)}</b><small>${esc(r.name)}${r.n > 1 ? " · " + r.n + " cards" : ""}</small></span><span class="rp-s-a">${sol(r.cost)}<small>allocated</small></span><span class="rp-s-v"><b>${sol(r.value)}</b><small>${r.rips > 0 ? amt(r.rips) + " RIPS · " : ""}${r.priced ? pctTxt(r.value, r.cost) + " vs pull" : "at allocation"}</small></span></li>`).join("");
  const m = openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><div><span class="rp-chip" style="--rc:#d8a73f">Demo sale</span><h2>Sell all positions?</h2>
    <p class="muted">${q.positions} token position${q.positions > 1 ? "s" : ""} (${q.cards} card${q.cards > 1 ? "s" : ""}). This is a simulation: no wallet, no swap, no real SOL. The Pool House sells each coin for $RIPS, then swaps the $RIPS back to SOL.</p></div>
    <ul class="rp-sell-list">${rows}</ul>
    ${q.rips > 0 ? `<div class="rp-route">Coins<i>→</i><b>${amt(q.rips)} RIPS</b><i>→</i><b>${sol(q.total)} SOL</b>${q.sp > 0 ? `<small>≈ ${usd2(q.total / 1e6 * q.sp)}</small>` : ""}</div>` : ""}
    <div class="rp-sell-total"><span>Estimated total returned (simulated)</span><b>${sol(q.total)} SOL</b></div>
    <p class="hint">Estimates value each coin at its latest price and convert through $RIPS to SOL at today's SOL and $RIPS prices. Cards with no coin price are valued at their allocation. They aren't quotes, fees and slippage aren't modeled, and the real market may differ.${q.capped ? " Changes above 5x are capped in the demo." : ""} Sold cards stay in your collection marked Sold.</p>
    <div class="rp-row"><button class="btn" data-m="close">Cancel</button><button class="btn primary" data-m="sellok">Confirm demo sale</button></div>`, "sell");
  let done = false;
  m.el.addEventListener("click", e => { if (!e.target.closest("[data-m=sellok]") || done) return; done = true; closeModal(m); const r = sellAll(); if (r) { D.toast(`Sold ${r.positions} position${r.positions > 1 ? "s" : ""} for ${sol(r.total)} demo SOL (simulated)`, { type: "success", ttl: 5000 }); changed(); } });
}
function openSaleDetail(x) {
  const rows = x.items.map(r => `<li><span class="rp-s-t"><b>$${esc(r.symbol)}</b><small>${esc(r.name)}${r.n > 1 ? " · " + r.n + " cards" : ""}</small></span><span class="rp-s-a">${sol(r.cost)}<small>allocated</small></span><span class="rp-s-v"><b>${sol(r.value)}</b><small>${r.rips > 0 ? amt(r.rips) + " RIPS · " : ""}${r.priced ? pctTxt(r.value, r.cost) : "at allocation"}</small></span></li>`).join("");
  openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><div><span class="rp-chip" style="--rc:#d8a73f">Demo sale</span><h2>Sale on ${esc(dt(x.ts))}</h2><p class="muted">${x.positions} positions, ${x.cards} cards. Simulated.</p></div><ul class="rp-sell-list">${rows}</ul>${x.rips > 0 ? `<div class="rp-route">Coins<i>→</i><b>${amt(x.rips)} RIPS</b><i>→</i><b>${sol(x.proceeds)} SOL</b></div>` : ""}<div class="rp-sell-total"><span>Returned (simulated)</span><b>${sol(x.proceeds)} SOL</b></div>`, "sell");
}
const shareText = c => `I just pulled a ${RARITY[RI[c.rarity]].n.toUpperCase()} $${c.symbol} card from Sapling Rips! Card ${c.id}. (Demo game: simulated SOL, nothing was bought.)`;
const loadImg = (src, cors) => new Promise(res => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; const t = setTimeout(() => res(null), 5000); i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); res(null); }; i.referrerPolicy = "no-referrer"; i.src = src; });
const svgImg = s => loadImg("data:image/svg+xml;charset=utf-8," + encodeURIComponent(s));
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
async function drawShare(c) {
  const W = 1080, H = 1350, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d"), R = RARITY[RI[c.rarity]];
  try { await Promise.all([document.fonts.load("800 60px Fraunces"), document.fonts.load("600 30px Geist")]); } catch {}
  const serif = "Fraunces, Georgia, serif", sans = "Geist, system-ui, sans-serif";
  let bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#04100b"); bg.addColorStop(.6, "#0a2a1e"); bg.addColorStop(1, rgba(R.c2, .9)); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  bg = g.createRadialGradient(W / 2, 660, 60, W / 2, 660, 700); bg.addColorStop(0, rgba(R.c, .38)); bg.addColorStop(1, "transparent"); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (c.rarity === "legendary" || c.rarity === "epic") for (let i = 0; i < 26; i++) { const a = i / 26 * TAU; g.fillStyle = rgba(R.c, .07); g.beginPath(); g.moveTo(W / 2, 660); g.arc(W / 2, 660, 1100, a, a + .08); g.closePath(); g.fill(); }
  g.textAlign = "center"; g.fillStyle = "#e9fff3"; g.font = `800 46px ${serif}`; g.fillText(`I pulled a ${R.n.toUpperCase()} $${c.symbol}`, W / 2, 105);
  const x = 190, y = 150, w = 700, h = 980; g.save(); g.shadowColor = rgba(R.c, .7); g.shadowBlur = 70; rrect(g, x, y, w, h, 44); const fr = g.createLinearGradient(x, y, x + w, y + h); fr.addColorStop(0, R.c); fr.addColorStop(.5, R.c2); fr.addColorStop(1, R.c); g.fillStyle = fr; g.fill(); g.restore();
  rrect(g, x + 12, y + 12, w - 24, h - 24, 34); g.fillStyle = "#07140f"; g.fill();
  g.textAlign = "left"; g.fillStyle = R.c; g.font = `700 28px ${sans}`; g.fillText(R.n.toUpperCase(), x + 40, y + 70); g.textAlign = "right"; g.fillStyle = "#e9fff3"; g.fillText(c.usd > 0 ? usd2(c.usd) : `${sol(c.alloc)} SOL`, x + w - 40, y + 70);
  const ax = x + 40, ay = y + 100, aw = w - 80, ah = 600; g.save(); rrect(g, ax, ay, aw, ah, 26); g.clip();
  const art = await svgImg(artBg(c).replace(/id="ab\d+"/, 'id="sg"').replace(/url\(#ab\d+\)/, "url(#sg)")); if (art) g.drawImage(art, ax, ay, aw, ah); else { g.fillStyle = R.c2; g.fillRect(ax, ay, aw, ah); } g.restore();
  const cx = ax + aw / 2, cy = ay + ah * .49, lr = Math.round(aw * .545 / 2); const frm = await loadImg(FRAME(c.rarity)); let li = c.img ? await loadImg(c.img, true) : null; if (!li) li = await svgImg(mascot(c.symbol + c.name));
  g.save(); g.beginPath(); g.arc(cx, cy, lr, 0, TAU); g.clip(); g.fillStyle = "#06130d"; g.fillRect(cx - lr, cy - lr, lr * 2, lr * 2); if (li) g.drawImage(li, cx - lr, cy - lr, lr * 2, lr * 2); g.restore();
  if (frm) { g.save(); rrect(g, ax, ay, aw, ah, 26); g.clip(); g.drawImage(frm, ax - aw * .03, ay - ah * .03, aw * 1.06, ah * 1.06); g.restore(); } else { g.beginPath(); g.arc(cx, cy, lr, 0, TAU); g.strokeStyle = R.c; g.lineWidth = 10; g.stroke(); }
  g.textAlign = "center"; g.fillStyle = "#fff"; g.font = `800 56px ${serif}`; let nm = c.name; while (g.measureText(nm).width > aw && nm.length > 4) nm = nm.slice(0, -2); g.fillText(nm === c.name ? nm : nm + "…", W / 2, ay + ah + 78);
  g.fillStyle = R.c; g.font = `600 34px ${sans}`; g.fillText("$" + c.symbol, W / 2, ay + ah + 124);
  const tr = [c.traits.finish, c.traits.edition, c.traits.momentum]; g.font = `600 24px ${sans}`; const tw = tr.map(t => g.measureText(t).width + 40), tot = tw.reduce((a, b) => a + b, 0) + 16 * 2; let px = W / 2 - tot / 2;
  tr.forEach((t, i) => { rrect(g, px, ay + ah + 150, tw[i], 44, 22); g.fillStyle = rgba(R.c, .16); g.fill(); g.fillStyle = "#e9fff3"; g.textAlign = "center"; g.fillText(t, px + tw[i] / 2, ay + ah + 180); px += tw[i] + 16; });
  g.fillStyle = "#9bb5a8"; g.font = `500 24px ui-monospace, Menlo, monospace`; g.fillText(c.id, W / 2, y + h - 36);
  g.fillStyle = "#e9fff3"; g.font = `800 58px ${serif}`; g.fillText("SAPLING RIPS", W / 2, 1230); g.fillStyle = "#9bb5a8"; g.font = `500 26px ${sans}`; g.fillText("Demo game · simulated SOL · nothing was bought", W / 2, 1282);
  return cv;
}
async function openShare(c) {
  const m = openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><h2>Share this pull</h2><div class="rp-share">${U.spin("Drawing your card…")}</div>
    <p class="hint">Made in your browser. No upload and no external service.</p><div class="rp-row"><button class="btn" data-s="text">Copy share text</button><button class="btn" data-s="copy" hidden>Copy image</button><button class="btn primary" data-s="dl" disabled>Download image</button></div>`, "share");
  const box = $(".rp-share", m.el); let cv = null;
  m.el.addEventListener("click", async e => {
    const b = e.target.closest("[data-s]")?.dataset.s; if (!b) return;
    if (b === "text") return D.copy(shareText(c), "Share text copied");
    if (!cv) return;
    try {
      const blob = await new Promise((res, rej) => { try { cv.toBlob(x => x ? res(x) : rej(new Error("no blob")), "image/png"); } catch (x) { rej(x); } });
      if (b === "dl") { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `sapling-rips-${c.id}.png`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
      if (b === "copy") { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); D.toast("Image copied", { ttl: 1800 }); }
    } catch { D.toast("Couldn't export the image. Try the download button or copy the share text.", { type: "error" }); }
  });
  try { cv = await drawShare(c); if (!modals.includes(m)) return; box.replaceChildren(cv); cv.setAttribute("aria-label", shareText(c)); cv.className = "rp-share-cv";
    $("[data-s=dl]", m.el).disabled = false; if (navigator.clipboard?.write && window.ClipboardItem) $("[data-s=copy]", m.el).hidden = false; }
  catch (e) { console.error(e); box.innerHTML = `<p class="err">Couldn't draw the share card. You can still copy the share text.</p>`; }
}

// ---------- pack opening overlay ----------
let ov = null, busy = false;
async function startRip(pack) {
  if (busy || ov) return; const priceU = Math.round(pack.price * 1e6);
  if (S.bal < priceU) return D.toast("Not enough demo SOL. Add some or reset the demo.", { type: "error" });
  busy = true; Snd.unlock(); // busy is set synchronously so a second click can never open a second pack
  const btn = $(".rp-rip"), label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = "Getting live prices…"; }
  let g;
  try {
    const d = draw(pack); await refreshPx(d.picks.map(t => t.mint).filter(Boolean));
    if (!(PX.sol > 0)) throw new Error("no SOL price");
    const coin = new Map(); d.picks.forEach(t => { const v = t.mint && LIVE.get(t.mint); if (v > 0) coin.set(t.mint, v); });
    g = generate(pack, d, { sol: PX.sol, rips: ripsPx(), live: PX.live, coin });
  } catch (e) { console.error(e); busy = false; if (btn) { btn.disabled = false; btn.textContent = label; } return D.toast("Couldn't get live prices for that pack. Nothing was spent.", { type: "error" }); }
  const P = S.pool; S.bal -= g.priceU; S.spent += g.priceU; S.packs.unshift(g.pull); S.cards.unshift(...g.cards);
  P.sol += g.priceU; P.rips += g.pull.rips; P.spent += g.pull.rips; P.usd += g.pull.usd; P.swaps += 1 + g.cards.length; // SOL -> $RIPS once, then one $RIPS -> coin swap per card
  S.lastSol = g.pull.solPx; save(); // the result is fixed and saved before any animation runs
  changed(); openPull(g.pull, "fresh");
}
function closeOverlay() { const o = ov; ov = null; busy = false; if (o) { warm(o.pack); o.dead = true; o.fx?.destroy(); o.el.remove(); document.body.classList.remove("rp-lock"); changed(); } }
const buyLine = c => c.qty > 0 ? `Pool House bought ${amt(c.qty)} $${c.symbol} with ${amt(c.rips)} RIPS` : c.rips > 0 ? `Pool House set aside ${amt(c.rips)} RIPS for $${c.symbol} (${c.demo ? "sample coin" : "no price"})` : "";
function procHTML(pull, pack, n) {
  const st = (k, t, d) => `<li data-k="${k}"><i class="pc-dot" aria-hidden="true"></i><span><b>${t}</b><small>${d}</small></span></li>`;
  return `<ol class="rp-proc" aria-label="Pack purchase process (simulated)">${st(0, "Pay " + pack.price + " SOL", `≈ ${usd2(pull.usd)} · SOL ${usd2(pull.solPx)}`)}${st(1, "Swap SOL → $RIPS", `${amt(pull.rips)} RIPS @ ${D.price(pull.ripsPx)}${pull.ripsLive ? "" : " (sim.)"}`)}${st(2, "Deposit into Pool House", `+${amt(pull.rips)} RIPS for the cards`)}${st(3, `Buy ${n} coins with $RIPS`, `${n} swaps, RIPS → coin`)}</ol>`;
}
function receiptHTML(pull, cards, pack) {
  if (!(pull.rips > 0)) return "";
  const rows = cards.slice().reverse().map(c => `<li><span class="rp-r-t"><b>$${esc(c.symbol)}</b><small>${RARITY[RI[c.rarity]].n}</small></span><span>${amt(c.rips)} RIPS</span><span>${c.qty > 0 ? amt(c.qty) + " $" + esc(c.symbol) : "no price"}</span><span>${c.px > 0 ? D.price(c.px) : "–"}</span></li>`).join("");
  return `<section class="rp-rcpt" aria-label="Simulated transaction receipt"><h3>Transaction receipt <small>simulated · ${esc(pull.sig || "")}</small></h3>
    <ol class="rp-rflow"><li><b>${sol(pull.price)} SOL</b><small>paid · ${usd2(pull.usd)} at ${usd2(pull.solPx)} per SOL</small></li><li><b>${amt(pull.rips)} RIPS</b><small>bought @ ${D.price(pull.ripsPx)}${pull.ripsLive ? "" : " (sim.)"}</small></li><li><b>Pool House</b><small>+${amt(pull.rips)} RIPS deposited</small></li><li><b>${cards.length} coins</b><small>bought with RIPS</small></li></ol>
    <ul class="rp-rrows"><li class="hd"><span>Coin</span><span>RIPS spent</span><span>Received</span><span>Coin price</span></li>${rows}</ul>
    <p class="hint">Prices were read live when you opened the pack. Fees, slippage and price impact aren't modeled, and nothing was swapped on-chain.</p></section>`;
}
function openPull(pull, mode) {
  closeOverlay(); busy = mode === "fresh";
  const pack = packOf(pull.packId), cards = pullCards(pull), fresh = mode === "fresh", n = cards.length, T = reduced() ? .25 : 1;
  const el = document.createElement("div"); el.className = "rp-ov"; el.dataset.phase = fresh ? "enter" : "reveal"; el.tabIndex = -1;
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", fresh ? "Opening " + pack.name : "Pack results"); el.style.setProperty("--pa", pack.a); el.style.setProperty("--pb", pack.b);
  el.innerHTML = `<canvas class="rp-fx" aria-hidden="true"></canvas><div class="rp-flash" aria-hidden="true"></div>
    <i class="rp-dust" aria-hidden="true"></i><div class="rp-top"><span class="rp-demo-tag">Simulated · SOL → $RIPS → coins · nothing is bought on-chain</span><span class="rp-ctl"><button class="btn sm" data-o="mute" aria-pressed="${!S.muted}">${S.muted ? "Sound off" : "Sound on"}</button><button class="btn sm rp-skip" data-o="skip">Skip</button><button class="btn sm" data-o="close" aria-label="Close" hidden>Close</button></span></div>
    ${fresh ? procHTML(pull, pack, n) : ""}<div class="rp-arena"><i class="rp-beam" aria-hidden="true"></i><div class="rp-vstage" aria-hidden="true"></div><div class="rp-packwrap">${fresh ? packPhoto(pack) : ""}</div><div class="rp-deck" style="--pimg:url(${pack.img});--zt:${tornPoly.top};--zb:${tornPoly.bot}">${fresh ? cards.map((c, i) => `<div class="rp-c" data-i="${i}" data-rar="${c.rarity}" style="--d:${Math.min(i, 3)};--i:${i};z-index:${40 - i};--rc:${RARITY[RI[c.rarity]].c}"><div class="rp-flip"><div class="rp-back"><svg viewBox="0 0 32 32" aria-hidden="true" style="color:${pack.a}">${SPROUT}</svg></div><div class="rp-face">${cardHTML(c)}</div></div><div class="rp-sleeve" aria-hidden="true"><i class="sl-bot"></i><i class="sl-top"></i><svg class="sl-line" viewBox="0 0 100 140" preserveAspectRatio="none"><path d="${tornPath}" pathLength="1"/></svg></div></div>`).join("") : ""}</div></div>
    <p class="rp-hint" aria-live="polite"></p><div class="rp-tray"></div><div class="rp-sum" hidden></div>`;
  document.body.append(el); document.body.classList.add("rp-lock");
  const fx = makeFx($(".rp-fx", el)), ctl = ov = { el, fx, dead: false, phase: el.dataset.phase, idx: 0, flipped: false, pull, pack, cards, next, skip, closeNow: closeOverlay };
  const phase = p => { ctl.phase = el.dataset.phase = p; };
  const hint = t => { $(".rp-hint", el).textContent = t; };
  const procLis = () => $$(".rp-proc li", el);
  const mark = (i, st) => procLis().forEach((x, k) => { if (k === i) x.dataset.s = st; x.classList.toggle("cur", k === i && st === "run"); });
  const finishProc = () => { procLis().forEach(x => { x.dataset.s = "done"; x.classList.remove("cur"); }); const pr = $(".rp-proc", el); if (pr) setTimeout(() => pr.classList.add("fade"), 1800 * T); };
  const flash = (c, a = .6) => { const f = $(".rp-flash", el); f.style.setProperty("--fc", c); f.style.setProperty("--fa", a); f.classList.remove("on"); void f.offsetWidth; f.classList.add("on"); };
  const shake = ms => { if (reduced()) return; el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), ms); };
  const center = node => { const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  function bolts(x, y, col, n) {
    const sv = document.createElementNS("http://www.w3.org/2000/svg", "svg"); sv.setAttribute("class", "rp-bolts"); sv.setAttribute("viewBox", `0 0 ${innerWidth} ${innerHeight}`); sv.style.setProperty("--rc", col); let h = "";
    for (let b = 0; b < n; b++) { let px = x + (rnd() - .5) * innerWidth * .7, py = 0, d = `M${px.toFixed(0)},0`; const steps = 7; for (let k = 1; k <= steps; k++) { px += (x - px) / (steps - k + 1) + (rnd() - .5) * 60; py = y * k / steps; d += ` L${px.toFixed(0)},${py.toFixed(0)}`; } h += `<path d="${d}"/>`; }
    sv.innerHTML = h; el.append(sv); setTimeout(() => sv.remove(), 520);
  }
  function cinema(ri, node, x, y, R) {
    const mk = (cls, css = "", html = "", ttl = 2000) => { const d = document.createElement("div"); d.className = cls; if (css) d.style.cssText = css; if (html) d.innerHTML = html; el.append(d); if (ttl) setTimeout(() => d.remove(), ttl); return d; }, col = `--rc:${R.c};`;
    const ch = node.getBoundingClientRect().height;
    mk("rp-pillar", `${col}left:${x}px;top:${y}px`, "", 1400);
    for (let i = 0; i < (ri === 2 ? 2 : 3); i++) mk("rp-shock", `${col}left:${x}px;top:${y}px;animation-delay:${i * .17}s`, "", 1800);
    mk("rp-emblem", `${col}left:${x}px;top:${Math.max(96, y - ch * .66)}px`, `<span class="rp-halo"></span><span class="rp-halo h2"></span><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${GEM[ri]}</svg><b>${R.n}</b>`, 2400);
    if (ri >= 3) { el.classList.add("cine"); mk("rp-lbx t", "", "", 2400); mk("rp-lbx b", "", "", 2400); setTimeout(() => el.classList.remove("cine"), 2300); fx.burst(x, y, R.c, 70, { sp: 12, g: .05 }); }
    if (ri === 4) { mk("rp-flare", `${col}top:${y}px`, "", 1500); mk("rp-glowfloor", `${col}`, "", 2400); }
  }
  function celebrate(c, node) {
    if (ctl.dead) return; const ri = RI[c.rarity], R = RARITY[ri], [x, y] = center(node); Snd.reveal(ri); el.dataset.hit = ri;
    fx.burst(x, y, R.c, [14, 28, 50, 90, 130][ri], { sp: [4, 5, 6.5, 8, 10][ri] });
    if (ri === 4) bolts(x, y, R.c, 6);
    { const FXI = ["", "burst-green", "ring-blue", "ring-purple", "burst-gold"][ri]; if (FXI) { const im = document.createElement("img"); im.className = "rp-fximg"; im.src = AS + "fx/" + FXI + ".webp"; im.alt = ""; const cw = node.getBoundingClientRect().width; im.style.cssText = `left:${x}px;top:${y}px;--s:${Math.round(cw * (ri === 4 ? 5.2 : 3.6))}px`; el.append(im); setTimeout(() => im.remove(), 1700); } }
    if (ri >= 2) flash(R.c, [0, 0, .28, .5, .9][ri]);
    if (ri >= 3) shake(ri === 4 ? 650 : 350);
    if (ri === 4) { fx.confetti(["#ffd466", "#fff4c4", "#ffb020", "#3bb97a", "#ffffff"]); $(".rp-arena", el).classList.add("legend"); }
    if (ri >= 2) cinema(ri, node, x, y, R);
  }
  function next() {
    if (ctl.dead || ctl.phase !== "reveal") return; const c = cards[ctl.idx]; if (!c) return; const node = $(`.rp-c[data-i="${ctl.idx}"]`, el);
    if (!ctl.flipped) {
      ctl.flipped = true; const gap = reduced() ? 0 : 560; ctl.lock = performance.now() + gap + 650; Snd.tear(); node.classList.add("torn");
      const r = node.getBoundingClientRect(), ty = r.top + r.height * .27;
      for (let k = 0; k <= 6; k++) setTimeout(() => { if (ctl.dead) return; fx.burst(r.left + r.width * (k / 6), ty, k % 2 ? "#fff4c4" : pack.a, 7, { sp: 3.5, up: 1.6, g: .09 }); }, k * 48);
      if (!reduced()) for (let k = 0; k < 10; k++) { const sh = document.createElement("i"); sh.className = "rp-shard"; const a = -Math.PI / 2 + (rnd() - .5) * 2.4, d = 70 + rnd() * 190;
        sh.style.cssText = `left:${6 + rnd() * 88}%;top:27%;--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d - 30).toFixed(0)}px;--r:${((rnd() - .5) * 760).toFixed(0)}deg;--s:${(9 + rnd() * 24).toFixed(0)}px;animation-delay:${(.3 + rnd() * .12).toFixed(2)}s;clip-path:polygon(${(rnd() * 30).toFixed(0)}% 0,100% ${(rnd() * 40).toFixed(0)}%,${(60 + rnd() * 40).toFixed(0)}% 100%,0 ${(50 + rnd() * 50).toFixed(0)}%)`;
        node.append(sh); setTimeout(() => sh.remove(), 1500); }
      setTimeout(() => { if (ctl.dead) return; node.classList.add("on"); Snd.flip(); setTimeout(() => celebrate(c, node), reduced() ? 0 : 340 * T); }, gap);
      hint((buyLine(c) ? buyLine(c) + "\n" : "") + (ctl.idx < n - 1 ? "Tap for the next card" : "Tap to see your full pull")); return;
    }
    if (performance.now() < (ctl.lock || 0)) return;
    ctl.flipped = false; delete el.dataset.hit; $(".rp-arena", el).classList.remove("legend"); node.classList.add("gone");
    $(".rp-tray", el).insertAdjacentHTML("beforeend", `<span class="rp-mini" style="--rc:${RARITY[RI[c.rarity]].c}">${cardHTML(c)}</span>`);
    ctl.idx++; $$(".rp-c", el).forEach(x => { x.style.setProperty("--d", Math.max(-1, Math.min(3, +x.dataset.i - ctl.idx))); x.style.zIndex = String(40 - Math.max(0, +x.dataset.i - ctl.idx)); x.classList.toggle("top", +x.dataset.i === ctl.idx); });
    if (ctl.idx >= n) { hint(""); setTimeout(summary, 380 * T); } else hint(`Tap the card to tear it open (${ctl.idx + 1} of ${n})`);
  }
  function summary() {
    if (ctl.dead || ctl.phase === "summary") return; phase("summary"); delete el.dataset.hit; hint(""); $(".rp-proc", el)?.remove();
    const best = cards.length ? cards[cards.length - 1] : null, price = Math.round(pack.price * 1e6), tot = cards.reduce((s, c) => s + c.alloc, 0);
    const sm = $(".rp-sum", el); sm.hidden = false; sm.dataset.best = RI[pull.best]; $("[data-o=skip]", el).hidden = true; $("[data-o=close]", el).hidden = false;
    sm.innerHTML = `<div class="rp-sum-in"><h2>${fresh ? esc(pack.name) + " opened" : "Pull from " + esc(dt(pull.ts))}</h2>
      <p class="muted">${cards.length} cards · best pull <b style="color:${RARITY[RI[pull.best]].c}">${RARITY[RI[pull.best]].n}</b> · ${sol(tot)} SOL${pull.usd > 0 ? " (" + usd2(pull.usd) + ")" : ""} spent · simulated, demo only</p>
      <div class="rp-sum-grid">${cards.slice().reverse().map((c, i) => `<button class="rp-cell${i === 0 ? " best" : ""}" data-open="${esc(c.id)}" style="--i:${i}" aria-label="${esc(c.name)}, ${RARITY[RI[c.rarity]].n}">${cardHTML(c)}</button>`).join("")}</div>
      ${receiptHTML(pull, cards, pack)}
      <div class="rp-row"><button class="btn primary" data-o="again" ${S.bal >= price ? "" : "disabled"}>Open another · ${pack.price} SOL</button><a class="btn" href="#/rips/collection" data-o="close">My collection</a>${best ? `<button class="btn" data-o="share">Share best pull</button>` : ""}<button class="btn" data-o="close">Done</button></div></div>`;
    $("[data-o=close]:not([hidden])", el)?.focus?.({ preventScroll: true });
    if (ctl.skipped && RI[pull.best] >= 2) fx.burst(innerWidth / 2, innerHeight * .35, RARITY[RI[pull.best]].c, 60, { sp: 7 });
  }
  function skip() { if (ctl.dead || ctl.phase === "summary") return; ctl.skipped = true; ctl.idx = n; summary(); }
  el.addEventListener("click", e => {
    const o = e.target.closest("[data-o]")?.dataset.o;
    if (o === "mute") { setMuted(!S.muted); e.target.closest("button").setAttribute("aria-pressed", String(!S.muted)); e.target.closest("button").textContent = S.muted ? "Sound off" : "Sound on"; changed(); return; }
    if (o === "skip") return skip();
    if (o === "close") return closeOverlay();
    if (o === "again") { const p = pack; closeOverlay(); return startRip(p); }
    if (o === "share") return openShare(cards[cards.length - 1]);
    const op = e.target.closest("[data-open]"); if (op) return openCard(op.dataset.open);
    const cd = e.target.closest(".rp-c"); if (cd && ctl.phase === "reveal" && +cd.dataset.i === ctl.idx) return next();
  });
  $(".rp-c", el)?.classList.add("top");
  if (!fresh) { summary(); return; }
  hint("");
  (async () => { // the visible purchase process: pay SOL, swap to $RIPS, deposit in the Pool House, then the coin buys finish at the burst
    for (let i = 0; i < 3; i++) { if (ctl.dead || ctl.phase === "reveal" || ctl.phase === "summary") return; mark(i, "run"); await sleep(520 * T); if (ctl.dead || ctl.phase === "reveal" || ctl.phase === "summary") return; mark(i, "done"); }
    if (!ctl.dead && ctl.phase !== "reveal" && ctl.phase !== "summary") mark(3, "run");
  })();
  let vc = null, vo = null;
  if (!reduced()) { vc = vid(pack.charge, "rp-vid rp-vc"); vo = vid(pack.open, "rp-vid rp-vo"); $(".rp-vstage", el).append(vc, vo); }
  const ready = v => v.readyState >= 2 ? 1 : new Promise(r => { v.addEventListener("canplay", r, { once: true }); v.addEventListener("error", r, { once: true }); });
  const vOK = v => !!v && v.readyState >= 2 && !v.error;
  (async () => {
    const step = async (p, ms) => { if (ctl.dead || ctl.phase === "summary") return false; phase(p); await sleep(ms); return !ctl.dead && ctl.phase === p; };
    Snd.whoosh(); phase("enter"); await Promise.all([sleep(560 * T), vc ? Promise.race([Promise.all([ready(vc), ready(vo)]), sleep(700)]) : 0]);
    if (ctl.dead || ctl.phase !== "enter") return;
    const useV = vOK(vc) && vOK(vo); el.dataset.vid = useV ? "1" : "0";
    if (useV) { try { vc.currentTime = 0; } catch {} vc.play().catch(() => {}); vc.classList.add("on"); }
    Snd.charge(); if (!await step("charge", (useV ? 1150 : 1050) * T)) return;
    Snd.rip(); const [px, py] = center($(".rp-packwrap", el));
    if (useV) { try { vo.currentTime = 0; } catch {} vo.play().catch(() => {}); vo.classList.add("on"); if (!await step("tear", pack.burst * 1000)) return; }
    else { if (!await step("tear", 520 * T)) return; }
    Snd.burst(); flash("#ffffff", .85); fx.burst(px, py, "#fff4c4", 60, { sp: 9 }); fx.burst(px, py, pack.a, 70, { sp: 7 });
    finishProc(); phase("reveal"); hint(`Tap the card to tear it open (1 of ${n})`); el.focus({ preventScroll: true });
  })();
}
document.addEventListener("keydown", e => {
  const top = modals[modals.length - 1];
  if (e.key === "Escape") { if (top) { closeModal(top); e.preventDefault(); } else if (ov) { e.preventDefault(); ov.phase === "summary" ? closeOverlay() : ov.skip(); } return; }
  if (ov && !top) {
    if ((e.key === " " || e.key === "Enter") && !e.target.closest?.("button,a")) { e.preventDefault(); ov.phase === "reveal" ? ov.next() : ov.phase !== "summary" ? ov.skip() : 0; }
    if (e.key.toLowerCase() === "m") { setMuted(!S.muted); const b = $("[data-o=mute]", ov.el); if (b) { b.setAttribute("aria-pressed", String(!S.muted)); b.textContent = S.muted ? "Sound off" : "Sound on"; } changed(); }
  }
});
// Holographic tilt follows the pointer. Registered once; it only sets CSS variables.
document.addEventListener("pointermove", e => {
  if (reduced() || e.pointerType === "pen") return; const rc = e.target.closest?.(".rc");
  if (!rc) { const hp = e.target.closest?.(".rp-hero"), ph = hp && hp.querySelector(".pk-photo.hero"); if (ph) { const r = hp.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; ph.style.setProperty("--rx", ((.5 - y) * 14).toFixed(1) + "deg"); ph.style.setProperty("--ry", ((x - .5) * 22).toFixed(1) + "deg"); } return; } const r = rc.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, s = rc.style;
  s.setProperty("--mx", (x * 100).toFixed(1) + "%"); s.setProperty("--my", (y * 100).toFixed(1) + "%"); s.setProperty("--rx", ((.5 - y) * 14).toFixed(1) + "deg"); s.setProperty("--ry", ((x - .5) * 16).toFixed(1) + "deg");
});
document.addEventListener("pointerout", e => { const hp = e.target.closest?.(".rp-hero"); if (hp && !hp.contains(e.relatedTarget)) { const ph = hp.querySelector(".pk-photo.hero"); ph?.style.removeProperty("--rx"); ph?.style.removeProperty("--ry"); } const rc = e.target.closest?.(".rc"); if (rc && !rc.contains(e.relatedTarget)) ["--rx", "--ry"].forEach(k => rc.style.removeProperty(k)); });

// ---------- shared surface for battles.js (lazy-loaded) ----------
const RipsCore = window.RipsCore = {
  get S() { return S; }, save, changed, Snd, PACKS, RARITY, RI, SPROUT, PX, ripsPx, refreshPx, pool, cardHTML, packImg, makeFx, openModal, closeModal, closeModals, confirmBox,
  sol, usd2, amt, gem, dt, sleep, reduced, hex, rnd, setMuted, packOf
};

// ---------- views ----------
const walletHTML = () => `<div class="rp-wal"><div class="rp-bal" title="Simulated balance. No real funds."><span>Demo balance</span><b>${sol(S.bal)} <small>SOL</small></b>${PX.sol > 0 ? `<small class="rp-usd">≈ ${usd2(S.bal / 1e6 * PX.sol)}</small>` : ""}</div>
  <div class="rp-bal" title="${PX.live ? "Live $RIPS price" : "Simulated $RIPS price until the coin launches"}"><span>$RIPS${PX.live ? "" : " (sim.)"}</span><b>${D.price(ripsPx())}</b></div>
  <button class="btn sm" data-r="top">+ 1 demo SOL</button><button class="btn sm" data-r="mute" aria-pressed="${!S.muted}">${S.muted ? "Sound off" : "Sound on"}</button><button class="btn sm danger" data-r="reset">Reset demo</button></div>`;
const TABS = [["packs", "Packs", "#/rips"], ["collection", "My collection", "#/rips/collection"], ["battles", "Battles", "#/rips/battles"], ["flywheel", "Flywheel", "#/rips/flywheel"], ["history", "Pack history", "#/rips/history"]];
const empty = (t, x, a = "") => `<div class="empty rp-empty"><div class="rp-empty-art">${packImg(PACKS[0])}</div><b>${t}</b><p>${x}</p>${a}</div>`;

V.rips = (root, r) => {
  const tab = ["collection", "battles", "flywheel", "history"].includes(r.parts[1]) ? r.parts[1] : "packs";
  let sel = PACKS[0], F = { rar: "all", q: "", sort: "new", group: true, st: "all" }, prevT = 0;
  root.innerHTML = `<div class="rp-demo-bar" role="note"><b>Demo mode</b><span>Simulated SOL and $RIPS only. Prices are live where available. No wallet, no real purchases, no transactions.</span></div>
    <header class="rp-head"><div><h1>SAPLING RIPS</h1><p>Rip packs. Discover tokens. Build your collection.</p></div><div id="rp-wal"></div></header>
    <nav class="rp-tabs" aria-label="Sapling Rips sections">${TABS.map(([k, l, h]) => `<a href="${h}" ${k === tab ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav><div id="rp-body"></div>
    <p class="rp-fine">Sapling Rips is a game with pretend money, including a simulated $RIPS price until the coin launches. Cards, rarities and attributes are collectibles only: they don't reflect, predict or promise anything about a token's price, safety or performance. Token names, tickers and logos come from Sapling's public coin list.</p>`;
  const body = $("#rp-body", root);
  const statStrip = items => `<div class="rp-stats">${items.map(([k, v, s]) => `<div><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ""}</div>`).join("")}</div>`;

  function fundHTML() {
    const p = sel, sp = PX.sol, rp = ripsPx(), usd = sp > 0 ? p.price * sp : null, rips = usd != null ? usd / rp : null, P = S.pool, n = p.cards;
    const st = (t, a, b) => `<li><b>${t}</b><span>${a}</span><small>${b}</small></li>`;
    return `<div class="rp-fund-h"><div><h2>How a pack is funded</h2><p class="muted">Every rip runs through <b>$RIPS</b>: your SOL buys it, the Pool House holds it, and it is what buys the coins on your cards. Simulated now, the same flow at launch.</p></div>
      <div class="rp-px"><span>SOL <b>${sp > 0 ? usd2(sp) : "loading…"}</b>${PX.stale ? "<em>last known</em>" : ""}</span><span>$RIPS <b>${D.price(rp)}</b><em>${PX.live ? "live" : "simulated price"}</em></span></div></div>
    <ol class="rp-fund-flow">${st("1 · Pay SOL", p.price + " SOL", usd != null ? "≈ " + usd2(usd) : "getting price…")}${st("2 · Swap to $RIPS", rips != null ? amt(rips) + " RIPS" : "…", "bought at the $RIPS price")}${st("3 · Pool House", rips != null ? "+" + amt(rips) + " RIPS" : "…", "deposited to fund the " + n + " cards")}${st("4 · Buy the coins", n + " coins", "bought with $RIPS at live prices")}</ol>
    ${statStrip([["$RIPS bought by packs", amt(P.rips), sol(P.sol) + " SOL in"], ["Spent on coins", amt(P.spent), "Pool House → coins"], ["Sold back to SOL", amt(P.back), "from Sell all"], ["Swaps simulated", P.swaps, "this browser"]])}`;
  }
  function paintFund() { const f = $("#rp-fund", root); if (f && tab === "packs") f.innerHTML = fundHTML(); }
  const heldMints = () => [...new Set(S.cards.filter(c => !c.sold && c.mint).map(c => c.mint))];
  function paintWallet() { $("#rp-wal", root).innerHTML = walletHTML(); }
  function packsView() {
    const p = sel, s = stats(), pl = pool(), n = p.cards, price = Math.round(p.price * 1e6), can = S.bal >= price;
    const chance = ks => { const q = ks.reduce((a, k) => a + p.odds[k], 0) / 100; return +((1 - Math.pow(1 - q, n)) * 100).toFixed(1); };
    const odds = RARITY.map((R, i) => `<li style="--rc:${R.c}"><span class="o-n">${gem(i)}${R.n}</span><span class="o-b"><i style="width:${Math.max(2, p.odds[R.k])}%"></i></span><span class="o-v">${pct(p.odds[R.k])}%</span></li>`).join("");
    const parts = Array.from({ length: 16 }, () => `<i style="--x:${rint(100)}%;--s:${3 + rint(7)}px;--d:${7 + rint(9)}s;--l:-${rint(14)}s"></i>`).join("");
    body.innerHTML = `${statStrip([["Packs ripped", s.packs, "in this browser"], ["Demo SOL spent", sol(s.spent), "simulated"], ["Tokens discovered", s.tokens, s.cards + " cards"], ["Legendary cards", s.leg, ""]])}
    <section class="rp-pick" style="--pa:${p.a};--pb:${p.b}"><div class="rp-hero"><div class="rp-parts" aria-hidden="true">${parts}</div><div class="rp-herowrap" id="rp-hero"><div class="pk-photo hero" style="--pimg:url(${p.img})">${packImg(p, "pk-hero")}</div><video class="rp-vid rp-hv" muted playsinline preload="none" aria-hidden="true" tabindex="-1" data-src="${p.open}"></video></div><button class="btn sm rp-prev" data-r="prev">Preview opening</button></div>
      <div class="rp-detail"><div><h2>${esc(p.name)}</h2><p class="muted">${esc(p.desc)}</p></div>
        <div class="rp-facts"><span><b>${p.price}</b> SOL (demo)</span><span><b>${n}</b> cards inside</span><span title="Simulated. The whole pack price is always split across the cards you pull, so value at pull time equals the price. What a card is worth later depends on price moves nobody can predict.">Simulated EV <b>1.00×</b></span></div>
        <div><h3>Chance for each card</h3><ul class="rp-odds">${odds}</ul><p class="hint">About ${sol(price / n)} SOL allocated per card on average. Per pack: ${chance(["rare", "epic", "legendary"])}% chance of a Rare or better, ${chance(["epic", "legendary"])}% Epic or better, ${chance(["legendary"])}% Legendary.</p></div>
        <div class="rp-cta"><button class="btn primary rp-rip" data-r="rip" ${can ? "" : "disabled"}>Rip pack · ${p.price} SOL</button><button class="btn" data-r="inside">See cards inside</button>${can ? "" : `<span class="warn">Not enough demo SOL. <button class="link" data-r="top">Add 1 demo SOL</button></span>`}</div>
        <p class="hint">${pl.live >= 16 ? `Tokens are drawn at random from ${pl.live} coins on Sapling's list.` : "Live coin data isn't available, so sample coins are mixed in."} Nothing is bought on-chain.</p></div></section>
    <div id="rp-fund" class="rp-fund">${fundHTML()}</div>
    <a class="fw-teaser" href="#/rips/flywheel"><span><b>Every rip turns the $RIPS flywheel</b><small>Pack trades make fees, holders get ZEC, and the House buys $RIPS back.</small></span><span class="btn sm">See how it works</span></a>
    <div class="rp-packs" role="radiogroup" aria-label="Choose a pack">${PACKS.map(x => `<button class="rp-pk" role="radio" aria-checked="${x.id === p.id}" data-pack="${x.id}" style="--pa:${x.a};--pb:${x.b}"><span class="rp-pk-art">${packImg(x)}</span><span><b>${esc(x.name)}</b><small>${x.price} SOL · ${x.cards} cards</small></span></button>`).join("")}</div>`;
  }
  const filtered = () => { const q = F.q.trim().toLowerCase(); return S.cards.filter(c => (F.rar === "all" || c.rarity === F.rar) && (F.st === "all" || (F.st === "sold") === !!c.sold) && (!q || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q))); };
  function groupList(list) {
    const m = new Map(); list.forEach(c => { const k = F.group ? (c.mint || "d:" + c.symbol) : c.id; (m.get(k) || m.set(k, []).get(k)).push(c); });
    const g = [...m.values()].map(a => (a.sort(better), { top: a[0], n: a.length, ts: Math.max(...a.map(x => x.ts)) }));
    const f = { new: (a, b) => b.ts - a.ts || a.top.i - b.top.i, rarity: (a, b) => better(a.top, b.top), alloc: (a, b) => b.top.alloc - a.top.alloc || better(a.top, b.top) }[F.sort];
    return g.sort(f);
  }
  function collectionView() {
    if (!S.cards.length) { body.innerHTML = empty("Your collection is empty", "Rip a pack and every token you discover lands here, with its own card.", `<a class="btn primary" href="#/rips">Open a pack</a>`); return; }
    const s = stats(), top = S.cards.slice().sort((a, b) => b.alloc - a.alloc || better(a, b))[0], q = sellQuote();
    const cnt = k => S.cards.filter(c => c.rarity === k).length, leg = S.cards.filter(c => c.rarity === "legendary" && !c.sold).sort(better);
    body.innerHTML = `<section class="rp-sellbar"><div><b>${q.positions ? `${q.positions} token position${q.positions > 1 ? "s" : ""} held` : "Nothing held right now"}</b><small>${q.positions ? `${q.cards} card${q.cards > 1 ? "s" : ""} · est. ${sol(q.total)} SOL if sold (simulated)` : "Every card is sold. Rip more packs to rebuild."}</small></div>
      <button class="btn primary rp-sell" data-r="sell" ${q.cards ? "" : "disabled"}>Sell all</button></section>
    ${statStrip([["Cards", s.cards, `${s.held} held · ${s.sold} sold`], ["Held value", sol(q.total) + " SOL", q.pricedAny ? "est. at current prices" : "simulated, at pull time"], ["Returned from sales", sol(s.returned) + " SOL", s.sold ? "simulated" : "none yet"], ["Most valuable card", `<button class="rp-link" data-open="${esc(top.id)}">$${esc(top.symbol)}</button>`, sol(top.alloc) + " SOL"]])}
    ${leg.length ? `<section class="rp-vault"><h2>Legendary vault</h2><div class="rp-vault-row">${leg.map(c => `<button class="rp-cell" data-open="${esc(c.id)}" aria-label="${esc(c.name)}, Legendary">${cardHTML(c)}</button>`).join("")}</div></section>` : ""}
    <div class="rp-bar"><div class="chips" role="group" aria-label="Filter by rarity"><button data-rar="all" aria-pressed="${F.rar === "all"}">All (${s.cards})</button>${RARITY.map(R => `<button data-rar="${R.k}" aria-pressed="${F.rar === R.k}" style="--cc:${R.c}"><span class="dot"></span>${R.n} (${cnt(R.k)})</button>`).join("")}</div>
      <div class="rp-tools"><input id="rp-q" type="search" placeholder="Search name or ticker" aria-label="Search your collection" value="${esc(F.q)}" autocomplete="off"><select id="rp-st" aria-label="Filter by status"><option value="all">Held and sold</option><option value="held">Held</option><option value="sold">Sold</option></select><select id="rp-sort" aria-label="Sort cards"><option value="new">Newest</option><option value="rarity">Rarity</option><option value="alloc">Allocation</option></select>
      <label class="chk"><input type="checkbox" id="rp-grp" ${F.group ? "checked" : ""}> Group duplicates</label></div></div><div id="rp-grid"></div>`;
    $("#rp-sort", root).value = F.sort; $("#rp-st", root).value = F.st; paintGrid();
  }
  function paintGrid() {
    const g = $("#rp-grid", root); if (!g) return; const gl = groupList(filtered());
    g.innerHTML = gl.length ? `<div class="rp-grid">${gl.map(x => `<button class="rp-cell" data-open="${esc(x.top.id)}" aria-label="${esc(x.top.name)}, ${RARITY[RI[x.top.rarity]].n}${x.n > 1 ? ", " + x.n + " copies" : ""}">${cardHTML(x.top)}${x.n > 1 ? `<span class="rp-dup">×${x.n}</span>` : ""}</button>`).join("")}</div>` : `<div class="empty"><b>No cards match</b><p>Try another rarity or search.</p><button class="btn" data-r="clear">Clear filters</button></div>`;
  }
  function historyView() {
    if (!S.packs.length && !S.sales.length) { body.innerHTML = empty("No activity yet", "Every pack you rip and every sale you make is logged here.", `<a class="btn primary" href="#/rips">Open a pack</a>`); return; }
    const s = stats();
    const sales = S.sales.length ? `<h2 class="rp-h2">Sales (simulated)</h2><ul class="rp-hist rp-sales">${S.sales.map(x => `<li><span class="rp-h-pk">Sold all</span><span class="rp-h-meta"><b>${x.positions}</b><small>positions</small></span><span class="rp-h-meta"><b>${x.cards}</b><small>cards</small></span><span class="rp-h-meta"><b>${sol(x.cost)} SOL</b><small>allocated</small></span><span class="rp-h-meta"><b class="up">${sol(x.proceeds)} SOL</b><small>returned (sim.)</small></span><span class="rp-h-meta"><b>${esc(dt(x.ts))}</b><small>sold</small></span><button class="btn sm" data-sale="${esc(x.id)}">Details</button></li>`).join("")}</ul>` : "";
    body.innerHTML = `${statStrip([["Packs opened", s.packs, ""], ["Demo SOL spent", sol(s.spent), "simulated"], ["Returned from sales", sol(s.returned), s.sold + " cards sold"], ["Cards discovered", s.cards, ""]])}${sales}${S.packs.length ? `<h2 class="rp-h2">Packs</h2>` : ""}<ul class="rp-hist">${S.packs.map(h => { const pk = packOf(h.packId), R = RARITY[RI[h.best]] || RARITY[0];
      return `<li style="--pa:${pk.a};--pb:${pk.b};--rc:${R.c}"><span class="rp-h-pk">${esc(pk.name)}</span><span class="rp-h-meta"><b>${sol(h.price)} SOL</b><small>cost</small></span><span class="rp-h-meta"><b>${h.ids.length}</b><small>cards</small></span>
      <span class="rp-h-meta"><b class="rp-h-best">${gem(RI[h.best] ?? 0)}${R.n}</b><small>best pull</small></span><span class="rp-h-meta"><b>${sol(h.total)} SOL</b><small>allocated</small></span><span class="rp-h-meta"><b>${esc(dt(h.ts))}</b><small>opened</small></span>
      <button class="btn sm" data-hist="${esc(h.id)}">View pull</button></li>`; }).join("")}</ul>`;
  }
  let bt = null;
  function battlesView() {
    if (window.RipsBattles) { bt ||= window.RipsBattles.mount(body); bt.paint(); return; }
    body.innerHTML = U.spin("Loading battles…");
    D.lazy("battles.js").then(() => { if (alive && tab === "battles") battlesView(); }).catch(() => { if (alive) body.innerHTML = empty("Couldn't load battles", "Check your connection and reload the page.", `<a class="btn primary" href="#/rips/battles">Try again</a>`); });
  }
  let fw = null;
  function flywheelView() {
    if (window.RipsFlywheel) { fw ||= window.RipsFlywheel.mount(body); fw.paint(); return; }
    body.innerHTML = U.spin("Loading the flywheel…");
    D.lazy("flywheel.js").then(() => { if (alive && tab === "flywheel") flywheelView(); }).catch(() => { if (alive) body.innerHTML = empty("Couldn't load the flywheel", "Check your connection and reload the page.", `<a class="btn primary" href="#/rips/flywheel">Try again</a>`); });
  }
  const paint = () => { paintWallet(); ({ packs: packsView, collection: collectionView, battles: battlesView, flywheel: flywheelView, history: historyView })[tab](); };
  const refresh = () => { if (ov) { paintWallet(); return; } paint(); }; // don't repaint the page while a pack is opening
  subs.add(refresh); paint(); if (tab === "packs") warm(sel);
  let alive = true;
  const syncPx = async () => { await refreshPx(tab === "collection" ? heldMints() : []); if (!alive || ov) return; if (tab === "collection") paint(); else { paintWallet(); paintFund(); fw?.update(); } };
  syncPx(); const tm = tab === "packs" ? setInterval(() => { if (!document.hidden) syncPx(); }, 30000) : 0;

  const onClick = e => {
    const t = e.target, r = t.closest("[data-r]")?.dataset.r;
    if (r === "rip") return startRip(sel);
    if (r === "top") { S.bal += START; save(); D.toast("Added 1 demo SOL", { ttl: 1500 }); return changed(); }
    if (r === "mute") { setMuted(!S.muted); return changed(); }
    if (r === "prev") { const h = $("#rp-hero", root), v = $(".rp-hv", root); if (!h || !v || h.classList.contains("playing")) return; if (!v.src) v.src = v.dataset.src; h.classList.add("playing"); v.classList.add("on");
      const stop = () => { h.classList.remove("playing"); v.classList.remove("on"); v.pause(); }; v.onended = stop; setTimeout(stop, 4200); try { v.currentTime = 0; } catch {} v.muted = true; v.play().catch(stop); return; }
    if (r === "clear") { F = { ...F, rar: "all", q: "", st: "all" }; return collectionView(); }
    if (r === "reset") return confirmBox("Reset the demo?", "This clears your whole collection and pack history and puts your demo balance back to 1 SOL. It only affects this browser.", "Reset demo").then(ok => { if (!ok) return; S = def(); save(); closeOverlay(); D.toast("Demo reset", { ttl: 1800 }); changed(); });
    if (r === "inside") return openInside(sel);
    if (r === "sell") return openSell();
    const sl = t.closest("[data-sale]"); if (sl) { const x = S.sales.find(y => y.id === sl.dataset.sale); if (x) openSaleDetail(x); return; }
    const pk = t.closest("[data-pack]"); if (pk) { sel = packOf(pk.dataset.pack); warm(sel); return packsView(); }
    const rr = t.closest("[data-rar]"); if (rr) { F.rar = rr.dataset.rar; return collectionView(); }
    const op = t.closest("[data-open]"); if (op) return openCard(op.dataset.open);
    const h = t.closest("[data-hist]"); if (h) { const pull = S.packs.find(x => x.id === h.dataset.hist); if (pull) openPull(pull, "review"); }
  };
  root.addEventListener("click", onClick);
  root.addEventListener("input", e => { if (e.target.id === "rp-q") { F.q = e.target.value; paintGrid(); } });
  root.addEventListener("change", e => { if (e.target.id === "rp-st") { F.st = e.target.value; paintGrid(); } if (e.target.id === "rp-sort") { F.sort = e.target.value; paintGrid(); } if (e.target.id === "rp-grp") { F.group = e.target.checked; paintGrid(); } });
  return () => { alive = false; clearInterval(tm); subs.delete(refresh); bt?.destroy(); fw?.destroy(); closeOverlay(); closeModals(); };
};
})();
