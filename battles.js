// Sapling Rips: Battles. DEMO ONLY, like the rest of Rips: simulated SOL, no wallet, no transactions.
// Two players buy the same pack(s). Every card from both sides is valued, the best total wins, and the winner is paid 90% of ALL the value pulled.
// Both entries go SOL -> $RIPS -> the House. This file only talks to rips.js through window.RipsCore.
(() => {
"use strict";
const D = window.DEX, C = window.RipsCore;
if (!D || !C || window.RipsBattles) return;
const { PACKS, RARITY, RI, Snd } = C, { esc } = D, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const FEE = 0.10;                 // the House keeps 10% of the total value pulled; the winner gets 90%
const MAX_SD = 3;                 // sudden-death tiebreak packs before a draw is called
// Battle card values are more top-heavy than normal pulls so a single big hit can swing a round. Each pack is normalised so one card is worth price / cards on average.
const VW = { common: .4, uncommon: 1, rare: 2.6, epic: 7, legendary: 22 };
const MODES = [["classic", "Classic", "Highest total wins"], ["underdog", "Underdog", "Lowest total wins"]];
const ROUNDS = [1, 3, 5];
const BOTS = [{ id: "sprout", name: "Sprout Bot", tag: "Steady hands" }, { id: "rooty", name: "Rooty", tag: "Digs deep" }, { id: "blaze", name: "Blaze", tag: "Loves a gamble" }, { id: "mossy", name: "Mossy", tag: "Slow and lucky" }];
const botOf = id => BOTS.find(b => b.id === id) || BOTS[0], modeOf = id => MODES.find(m => m[0] === id) || MODES[0], packOf = id => PACKS.find(p => p.id === id) || PACKS[0];
const sleep = C.sleep, sol = C.sol, fmt = u => sol(Math.abs(u)) + " SOL", signed = u => (u > 0 ? "+" : u < 0 ? "−" : "") + sol(Math.abs(u)) + " SOL";
const T = () => C.reduced() ? .3 : 1;

// ---------- seeds: every pull comes from sha256(serverSeed:clientSeed:nonce:side:round), so it can be re-derived and checked later ----------
const hexr = n => { const a = new Uint8Array(n / 2); (window.crypto || crypto).getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, "0")).join(""); };
async function sha(s) {
  try { const c = window.crypto || crypto; if (c && c.subtle) { const b = await c.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); } } catch {}
  let out = ""; for (let l = 0; l < 8; l++) { let h = (2166136261 ^ (l * 16777619)) >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; out += h.toString(16).padStart(8, "0"); } return out; // fallback on non-secure pages
}
const rngFrom = hex => { let a = parseInt(hex.slice(0, 8), 16), b = parseInt(hex.slice(8, 16), 16), c = parseInt(hex.slice(16, 24), 16), d = parseInt(hex.slice(24, 32), 16);
  return () => { a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0; let t = (a + b) | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = c << 21 | c >>> 11; d = d + 1 | 0; t = t + d | 0; c = c + t | 0; return (t >>> 0) / 4294967296; }; }; // sfc32

// ---------- engine ----------
const avgVW = p => RARITY.reduce((a, R) => a + p.odds[R.k] / 100 * VW[R.k], 0);
// One pack: n cards. Returns [{ rarity, val (micro-SOL), ci (coin index), t (trait rolls) }], worst first so the best pull lands last.
function rollPack(rng, pack, nCoins) {
  const n = pack.cards, P = Math.round(pack.price * 1e6), aw = avgVW(pack), out = [];
  for (let i = 0; i < n; i++) {
    let r = rng() * 100, k = RARITY[RARITY.length - 1].k; for (const R of RARITY) { r -= pack.odds[R.k]; if (r < 0) { k = R.k; break; } }
    const val = Math.round(P / n * VW[k] * (.75 + rng() * .5) / aw); out.push({ rarity: k, val, ci: Math.floor(rng() * Math.max(1, nCoins)), t: [rng(), rng(), rng(), rng()] });
  }
  return out.sort((a, b) => RI[a.rarity] - RI[b.rarity] || a.val - b.val);
}
const total = l => l.reduce((s, c) => s + c.val, 0);
// Who wins given two totals. Classic: higher. Underdog: lower. Equal totals return "tie".
const decide = (y, b, mode) => y === b ? "tie" : ((y > b) === (mode !== "underdog")) ? "you" : "bot";
// Money. Both players stake entry = price x rounds. The House takes both stakes, the winner is paid 90% of the value of every card pulled in the main rounds.
// Draw: both stakes are refunded. Sudden-death packs are free tiebreakers and never count toward the pot.
function money(entry, value, win) { const payout = Math.floor(value * (1 - FEE)); return win === "tie" ? { payout: 0, you: 0, net: 0, take: 0, refund: entry } : { payout, you: win === "you" ? payout : 0, net: (win === "you" ? payout : 0) - entry, take: 2 * entry - payout, refund: 0 }; }

async function seedFor(b, side, r) { return rngFrom(await sha(`${b.serverSeed}:${b.clientSeed}:${b.nonce}:${side}:${r}`)); }
async function plan(setup, nCoins) {
  const pack = packOf(setup.pack), b = { id: "B" + hexr(10), ts: Date.now(), pack: pack.id, rounds: setup.rounds, mode: setup.mode, bot: setup.bot, nonce: Date.now() % 1e9, serverSeed: hexr(64), clientSeed: hexr(12), coinN: nCoins };
  b.commit = await sha(b.serverSeed); const R = [], SD = [];
  for (let r = 0; r < b.rounds; r++) R.push({ you: rollPack(await seedFor(b, "you", r), pack, nCoins), bot: rollPack(await seedFor(b, "bot", r), pack, nCoins) });
  const yt = R.reduce((s, x) => s + total(x.you), 0), bt = R.reduce((s, x) => s + total(x.bot), 0); let win = decide(yt, bt, b.mode);
  for (let k = 0; win === "tie" && k < MAX_SD; k++) { const r = b.rounds + k, y = rollPack(await seedFor(b, "you", r), pack, nCoins), o = rollPack(await seedFor(b, "bot", r), pack, nCoins); SD.push({ you: y, bot: o }); win = decide(total(y), total(o), b.mode); }
  const entry = Math.round(pack.price * 1e6) * b.rounds, value = yt + bt; Object.assign(b, { entry, yt, bt, value, win }, money(entry, value, win)); return { b, R, SD };
}
// Compact copy for history: [rarityIndex, value, coinIndex, symbol, name] per card.
const pack5 = (l, coins) => l.map(c => [RI[c.rarity], c.val, c.ci, coins[c.ci]?.symbol || "?", coins[c.ci]?.name || "?"]);
const rec = (b, R, SD, coins) => ({ id: b.id, ts: b.ts, pack: b.pack, rounds: b.rounds, mode: b.mode, bot: b.bot, nonce: b.nonce, serverSeed: b.serverSeed, clientSeed: b.clientSeed, commit: b.commit, coinN: b.coinN, entry: b.entry, yt: b.yt, bt: b.bt, value: b.value, win: b.win, payout: b.payout, net: b.net, take: b.take, rips: b.ripsIn || 0,
  R: R.map(x => ({ y: pack5(x.you, coins), b: pack5(x.bot, coins) })), SD: SD.map(x => ({ y: pack5(x.you, coins), b: pack5(x.bot, coins) })) });
// Recompute every round from the seeds and compare with what was saved.
async function verify(b) {
  const pack = packOf(b.pack), ok = { commit: await sha(b.serverSeed) === b.commit, rounds: true }; const all = [...b.R, ...b.SD];
  for (let r = 0; r < all.length; r++) for (const [side, key] of [["you", "y"], ["bot", "b"]]) {
    const re = rollPack(await seedFor(b, side, r), pack, b.coinN), sv = all[r][key];
    if (re.length !== sv.length || re.some((c, i) => RI[c.rarity] !== sv[i][0] || c.val !== sv[i][1] || c.ci !== sv[i][2])) ok.rounds = false;
  }
  return ok;
}
// Applies a finished plan to the saved state. The result is fixed and stored before any animation, so closing early changes nothing.
function settle(b, ripsIn) {
  const S = C.S, st = S.bstat, h = S.house; S.bal -= b.entry; b.ripsIn = ripsIn;
  if (b.win === "tie") S.bal += b.refund; else if (b.win === "you") S.bal += b.payout;
  if (b.win === "you") { st.w++; st.streak = st.streak > 0 ? st.streak + 1 : 1; st.best = Math.max(st.best, st.streak); } else if (b.win === "bot") { st.l++; st.streak = 0; }
  st.net += b.net; h.in += 2 * b.entry; h.out += b.win === "tie" ? 2 * b.entry : b.payout; h.rips += ripsIn;
}
// Headless run for the test lab: same pull code and payout rules, no animation, no saved state.
function simulate(setup, n) {
  const pack = packOf(setup.pack), P = Math.round(pack.price * 1e6), entry = P * setup.rounds, nCoins = 40, o = { n, w: 0, l: 0, d: 0, in: 0, out: 0, you: 0, value: 0, max: 0, sd: 0 };
  for (let i = 0; i < n; i++) {
    const rng = rngFrom(hexr(32)); let yt = 0, bt = 0; for (let r = 0; r < setup.rounds; r++) { yt += total(rollPack(rng, pack, nCoins)); bt += total(rollPack(rng, pack, nCoins)); }
    let win = decide(yt, bt, setup.mode); for (let k = 0; win === "tie" && k < MAX_SD; k++) { o.sd++; win = decide(total(rollPack(rng, pack, nCoins)), total(rollPack(rng, pack, nCoins)), setup.mode); }
    const m = money(entry, yt + bt, win); o.value += yt + bt; o.in += 2 * entry; if (win === "tie") { o.d++; o.out += 2 * entry; o.you += entry; } else { o.out += m.payout; if (win === "you") { o.w++; o.you += m.payout; } else o.l++; o.max = Math.max(o.max, m.payout); }
  }
  return { ...o, entry, winRate: o.w / n, rtp: o.out / o.in, edge: 1 - o.out / o.in, roi: o.you / (o.n * entry) - 1, avgValue: o.value / n, expValue: 2 * entry };
}
window.RipsBattles = { mount, engine: { rollPack, decide, money, plan, verify, simulate, rngFrom, sha, FEE, VW, avgVW, total } };

// ---------- helpers for card objects ----------
const FIN = { common: ["Classic"], uncommon: ["Classic", "Holographic"], rare: ["Holographic", "Classic"], epic: ["Holographic", "Gold Foil"], legendary: ["Gold Foil"] };
function cardObj(raw, i, coins, pack, ts, tag) {
  const t = coins[raw.ci] || { name: "Mystery", symbol: "???", img: "", mint: null, demo: true }, f = FIN[raw.rarity];
  return { id: "SR-" + (tag + String(i).padStart(2, "0") + Math.floor(raw.t[0] * 1e6).toString(16).padStart(5, "0")).toUpperCase().slice(0, 8), pull: "B", i, pack: pack.id, ts, mint: t.mint, name: t.name, symbol: t.symbol, img: t.img || "", demo: !!t.demo, px: null, usd: 0, rips: 0, qty: null,
    rarity: raw.rarity, alloc: raw.val, traits: { momentum: ["Rising", "Stable", "Volatile"][Math.floor(raw.t[1] * 3)], volume: "Medium", cls: "Micro", eco: "Sapling", finish: f[Math.floor(raw.t[2] * f.length)], edition: raw.t[3] < .6 ? "Community" : raw.t[3] < .9 ? "Limited" : "Genesis" }, seed: Math.floor(raw.t[3] * 1e9) };
}
const pill = (cls, t) => `<span class="bt-pill ${cls}">${t}</span>`;
const resPill = (b, you = true) => b.win === "tie" ? pill("d", "Draw") : (b.win === "you") === you ? pill("w", "Won") : pill("l", "Lost");

// ---------- the Battles tab ----------
function mount(body) {
  let F = Object.assign({ pack: "grove", rounds: 1, mode: "classic", bot: "sprout" }, D.store.get("rips_bt", {})); let lab = null, alive = true;
  if (!packOf(F.pack) || !ROUNDS.includes(F.rounds) || !MODES.some(m => m[0] === F.mode)) F = { pack: "grove", rounds: 1, mode: "classic", bot: "sprout" };
  const keep = () => D.store.set("rips_bt", F);
  function paint() {
    if (!alive) return; const S = C.S, p = packOf(F.pack), P = Math.round(p.price * 1e6), entry = P * F.rounds, can = S.bal >= entry, st = S.bstat, n = st.w + st.l, h = S.house, bot = botOf(F.bot), md = modeOf(F.mode);
    const stat = (k, v, s) => `<div><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ""}</div>`;
    body.innerHTML = `<div class="rp-stats">${stat("Battles", S.battles.length, n ? `${st.w} won · ${st.l} lost` : "none yet")}${stat("Win rate", n ? Math.round(st.w / n * 100) + "%" : "–", "vs the test bot")}${stat("Net result", `<span class="${st.net >= 0 ? "up" : "down"}">${signed(st.net)}</span>`, "simulated")}${stat("Best streak", st.best, st.streak > 1 ? "now " + st.streak : "")}</div>
    <section class="bt-setup">
      <div class="bt-col"><h2>Set up a battle</h2>
        <div class="bt-lbl">1 · Pack</div><div class="bt-packs" role="radiogroup" aria-label="Choose a pack">${PACKS.map(x => `<button class="bt-pk" role="radio" aria-checked="${x.id === F.pack}" data-b="pack" data-v="${x.id}" style="--pa:${x.a};--pb:${x.b}"><span class="bt-pk-art">${C.packImg(x)}</span><b>${esc(x.name)}</b><small>${x.price} SOL · ${x.cards} cards</small></button>`).join("")}</div>
        <div class="bt-lbl">2 · Rounds</div><div class="chips" role="group" aria-label="Rounds">${ROUNDS.map(r => `<button data-b="rounds" data-v="${r}" aria-pressed="${r === F.rounds}">${r} ${r === 1 ? "pack" : "packs"} each</button>`).join("")}</div>
        <div class="bt-lbl">3 · Mode</div><div class="chips" role="group" aria-label="Mode">${MODES.map(([k, n2, d]) => `<button data-b="mode" data-v="${k}" aria-pressed="${k === F.mode}" title="${d}">${n2}</button>`).join("")}</div><p class="hint">${md[2]}. Equal totals go to sudden death, up to ${MAX_SD} free tiebreak packs, then it is a draw and both entries come back.</p>
        <div class="bt-lbl">4 · Opponent</div><div class="chips" role="group" aria-label="Opponent">${BOTS.map(x => `<button data-b="bot" data-v="${x.id}" aria-pressed="${x.id === F.bot}" title="${x.tag}">${esc(x.name)}</button>`).join("")}<button disabled title="Player battles need a server to match people and hold entries">Player (soon)</button></div>
        <p class="hint">Test bots buy the same pack and use the exact same odds and code as you. Their names are just flavour, nobody gets a better roll.</p>
      </div>
      <aside class="bt-col bt-sum" style="--pa:${p.a};--pb:${p.b}"><div class="bt-vsbox"><span>You</span><i>VS</i><span>${esc(bot.name)}</span></div>
        <dl><div><dt>Entry (each)</dt><dd>${sol(entry)} SOL</dd></div><div><dt>Both entries</dt><dd>${sol(entry * 2)} SOL</dd></div><div><dt>Expected pull value</dt><dd>${sol(entry * 2)} SOL</dd></div><div><dt>Winner is paid</dt><dd><b>90%</b> of all value</dd></div><div><dt>House keeps</dt><dd>10%</dd></div></dl>
        <ol class="bt-steps"><li>Both of you pay ${sol(entry)} SOL</li><li>Entries swap into $RIPS and go to the House</li><li>${p.cards * F.rounds} cards open on each side</li><li>Every card is sold; the ${md[1].toLowerCase()} winner gets 90%</li></ol>
        <button class="btn primary bt-go" data-b="start" ${can ? "" : "disabled"}>Start battle · ${sol(entry)} SOL</button>${can ? "" : `<p class="warn">Not enough demo SOL. Use <b>+ 1 demo SOL</b> above.</p>`}
      </aside>
    </section>
    <section class="bt-lab"><div><h3>Test lab</h3><p class="muted">Run many battles instantly with this setup. Nothing is saved or charged. It checks the 90/10 split and the win rate.</p></div><div class="bt-lab-go"><button class="btn" data-b="sim" data-v="200">Run 200</button><button class="btn" data-b="sim" data-v="1000">Run 1,000</button></div>${lab ? labHTML(lab) : ""}</section>
    <section class="rp-stats bt-house" aria-label="House ledger"><div><span>House took in</span><b>${sol(h.in)} SOL</b><small>both entries, incl. bot stakes</small></div><div><span>House paid out</span><b>${sol(h.out)} SOL</b><small>winners and refunds</small></div><div><span>House keeps</span><b class="${h.in - h.out >= 0 ? "up" : "down"}">${signed(h.in - h.out)}</b><small>${h.in > 0 ? ((h.in - h.out) / h.in * 100).toFixed(1) + "% of entries" : "–"}</small></div><div><span>$RIPS sent to House</span><b>${C.amt(h.rips)}</b><small>from entries</small></div></section>
    <h2 class="rp-h2">Battle history</h2>${S.battles.length ? `<ul class="rp-hist bt-hist">${S.battles.map(b => `<li style="--pa:${packOf(b.pack).a};--pb:${packOf(b.pack).b}"><span class="rp-h-pk">${esc(packOf(b.pack).name)}</span><span class="rp-h-meta"><b>${b.rounds} × ${modeOf(b.mode)[1]}</b><small>vs ${esc(botOf(b.bot).name)}</small></span><span class="rp-h-meta"><b>${resPill(b)}</b><small>${sol(b.yt)} vs ${sol(b.bt)}</small></span><span class="rp-h-meta"><b class="${b.net >= 0 ? "up" : "down"}">${signed(b.net)}</b><small>net</small></span><span class="rp-h-meta"><b>${esc(C.dt(b.ts))}</b><small>fought</small></span><span class="bt-act"><button class="btn sm" data-b="detail" data-v="${esc(b.id)}">Details</button><button class="btn sm" data-b="verify" data-v="${esc(b.id)}">Verify</button></span></li>`).join("")}</ul>` : `<div class="empty"><b>No battles yet</b><p>Pick a pack above and start one against a test bot.</p></div>`}`;
  }
  const labHTML = r => `<div class="bt-lab-res"><div><span>Your win rate</span><b>${(r.winRate * 100).toFixed(1)}%</b><small>${r.w} W · ${r.l} L · ${r.d} draws</small></div><div><span>House edge</span><b>${(r.edge * 100).toFixed(1)}%</b><small>target 10%</small></div><div><span>Your return</span><b class="${r.roi >= 0 ? "up" : "down"}">${(r.roi * 100).toFixed(1)}%</b><small>per entry</small></div><div><span>Avg value pulled</span><b>${sol(r.avgValue)} SOL</b><small>expected ${sol(r.expValue)}</small></div><div><span>Biggest payout</span><b>${sol(r.max)} SOL</b><small>${r.n} battles${r.sd ? " · " + r.sd + " tiebreaks" : ""}</small></div></div>`;
  const onClick = e => {
    const el = e.target.closest("[data-b]"); if (!el || el.disabled) return; const k = el.dataset.b, v = el.dataset.v;
    if (k === "pack") { F.pack = v; keep(); return paint(); } if (k === "rounds") { F.rounds = +v; keep(); return paint(); } if (k === "mode") { F.mode = v; keep(); return paint(); } if (k === "bot") { F.bot = v; keep(); return paint(); }
    if (k === "start") return startBattle({ ...F });
    if (k === "sim") { lab = simulate(F, +v); return paint(); }
    const b = C.S.battles.find(x => x.id === v); if (!b) return; if (k === "detail") return openDetail(b); if (k === "verify") return openVerify(b);
  };
  body.addEventListener("click", onClick); paint();
  return { paint, destroy() { alive = false; body.removeEventListener("click", onClick); closeArena(); } };
}

// ---------- history modals ----------
function cardsLine(l) { return l.map(c => { const R = RARITY[c[0]]; return `<li style="--rc:${R.c}"><span>${C.gem(c[0])}${R.n}</span><b>$${esc(c[3])}</b><em>${sol(c[1])} SOL</em></li>`; }).join(""); }
function openDetail(b) {
  const pk = packOf(b.pack), rows = (list, lbl) => list.map((x, i) => `<div class="bt-dr"><h4>${lbl} ${i + 1}</h4><div><b>You · ${sol(total2(x.y))}</b><ul class="bt-cl">${cardsLine(x.y)}</ul></div><div><b>${esc(botOf(b.bot).name)} · ${sol(total2(x.b))}</b><ul class="bt-cl">${cardsLine(x.b)}</ul></div></div>`).join("");
  C.openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><div><span class="rp-chip" style="--rc:${pk.a}">${esc(pk.name)}</span><h2>${b.win === "tie" ? "Draw" : b.win === "you" ? "You won" : esc(botOf(b.bot).name) + " won"}</h2><p class="muted">${esc(C.dt(b.ts))} · ${b.rounds} ${b.rounds === 1 ? "round" : "rounds"} · ${modeOf(b.mode)[1]}</p></div>
    <dl class="bt-money"><div><dt>Entry (each)</dt><dd>${sol(b.entry)} SOL</dd></div><div><dt>Total value pulled</dt><dd>${sol(b.value)} SOL</dd></div><div><dt>${b.win === "tie" ? "Refunded" : "Winner paid (90%)"}</dt><dd>${sol(b.win === "tie" ? b.entry : b.payout)} SOL</dd></div><div><dt>House result</dt><dd>${signed(b.take)}</dd></div><div><dt>Your net</dt><dd class="${b.net >= 0 ? "up" : "down"}">${signed(b.net)}</dd></div></dl>
    <div class="bt-dets">${rows(b.R, "Round")}${rows(b.SD, "Sudden death")}</div><p class="hint">Simulated. Nothing was bought, sold or swapped on-chain.</p>`, "bt-modal");
}
const total2 = l => l.reduce((s, c) => s + c[1], 0);
async function openVerify(b) {
  const m = C.openModal(`<button class="rp-x" data-m="close" aria-label="Close">×</button><h2>Verify fairness</h2><p class="muted">Re-deriving every card from the saved seeds…</p>`, "bt-modal"), r = await verify(b), q = m.el.querySelector(".rp-modal"); if (!q) return;
  q.innerHTML = `<button class="rp-x" data-m="close" aria-label="Close">×</button><h2>Verify fairness</h2><ul class="bt-ver"><li class="${r.commit ? "ok" : "bad"}">${r.commit ? "✓" : "✕"} Server seed matches the hash committed before the battle</li><li class="${r.rounds ? "ok" : "bad"}">${r.rounds ? "✓" : "✕"} All ${b.R.length + b.SD.length} rounds re-derive to the same cards and values</li></ul>
    <dl class="bt-seeds"><div><dt>Commit (sha256 of server seed)</dt><dd>${esc(b.commit)}</dd></div><div><dt>Server seed</dt><dd>${esc(b.serverSeed)}</dd></div><div><dt>Client seed</dt><dd>${esc(b.clientSeed)}</dd></div><div><dt>Nonce</dt><dd>${esc(String(b.nonce))}</dd></div></dl>
    <p class="hint">Each pack is drawn from sha256(serverSeed:clientSeed:nonce:side:round). In this demo the seeds are made in your browser, so it shows the scheme. With real entries the House must publish the commit before you join, and you would supply your own client seed.</p>`;
}

// ---------- the arena ----------
let ov = null, busy = false;
function closeArena() { const o = ov; ov = null; busy = false; if (o) { o.dead = true; o.fx?.destroy(); o.el.remove(); document.body.classList.remove("rp-lock"); C.changed(); } }
async function startBattle(setup) {
  if (busy || ov) return; const S = C.S, p = packOf(setup.pack), entry = Math.round(p.price * 1e6) * setup.rounds;
  if (S.bal < entry) return D.toast("Not enough demo SOL. Add some or reset the demo.", { type: "error" });
  busy = true; Snd.unlock(); let pl, coins;
  try {
    coins = C.pool().coins; pl = await plan(setup, coins.length); try { await Promise.race([C.refreshPx([]), sleep(2500)]); } catch {}
    const rp = C.PX.sol > 0 ? 2 * entry / 1e6 * C.PX.sol / C.ripsPx() : 0; settle(pl.b, rp); pl.b.solPx = C.PX.sol || 0; pl.b.ripsPx = C.ripsPx(); pl.b.ripsLive = !!C.PX.live;
    S.battles.unshift(rec(pl.b, pl.R, pl.SD, coins)); S.battles.length = Math.min(S.battles.length, 60); C.save();
  } catch (e) { console.error(e); busy = false; return D.toast("Couldn't set up the battle. Nothing was spent.", { type: "error" }); }
  C.changed(); runArena(pl, coins);
}
function runArena({ b, R, SD }, coins) {
  const pack = packOf(b.pack), bot = botOf(b.bot), md = modeOf(b.mode), el = document.createElement("div"), TT = T(); el.className = "bt-ov"; el.tabIndex = -1; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Battle against " + bot.name);
  el.style.setProperty("--pa", pack.a); el.style.setProperty("--pb", pack.b); const nC = pack.cards;
  const side = (k, name) => `<section class="bt-side ${k}" data-side="${k}"><header><span class="bt-who">${esc(name)}</span><b class="bt-tot" data-tot>0</b></header><div class="bt-stage"><div class="bt-packbox"></div><div class="bt-cards" style="--n:${nC}"></div></div><div class="bt-rlog" data-log></div></section>`;
  el.innerHTML = `<canvas class="rp-fx" aria-hidden="true"></canvas><div class="bt-flash" aria-hidden="true"></div><div class="bt-count" aria-hidden="true"></div>
    <div class="bt-top"><span class="bt-tag">Demo battle · ${esc(pack.name)} × ${b.rounds} · ${md[1]}</span><span class="rp-ctl"><button class="btn sm" data-o="mute" aria-pressed="${!C.S.muted}">${C.S.muted ? "Sound off" : "Sound on"}</button><button class="btn sm" data-o="skip">Skip</button><button class="btn sm" data-o="close" hidden>Close</button></span></div>
    <ol class="bt-flow" aria-label="Entry process (simulated)"><li data-k="0"><i></i><span><b>Both pay ${sol(b.entry)} SOL</b><small>${sol(b.entry * 2)} SOL in the pot</small></span></li><li data-k="1"><i></i><span><b>Swap to $RIPS</b><small>${b.ripsIn > 0 ? C.amt(b.ripsIn) + " RIPS" : "at the live price"}</small></span></li><li data-k="2"><i></i><span><b>Sent to the House</b><small>funds the cards</small></span></li><li data-k="3"><i></i><span><b>Packs open</b><small>${nC * b.rounds} cards a side</small></span></li></ol>
    <div class="bt-arena">${side("you", "You")}<div class="bt-mid"><div class="bt-vs">VS</div><div class="bt-round" aria-live="polite">Get ready</div><div class="bt-lead"><i data-lead></i></div><div class="bt-diff" data-diff></div></div>${side("bot", bot.name)}</div>
    <div class="bt-res" hidden></div>`;
  document.body.append(el); document.body.classList.add("rp-lock");
  const fx = C.makeFx($(".rp-fx", el)), ctl = ov = { el, fx, dead: false, fast: false, done: false }, tot = { you: 0, bot: 0 }, shown = { you: 0, bot: 0 };
  const W = ms => sleep(ctl.fast ? Math.min(ms * .04, 25) : ms * TT), live = () => !ctl.dead;
  const S$ = k => $(`.bt-side.${k}`, el), flash = (c, a = .5) => { const f = $(".bt-flash", el); f.style.setProperty("--fc", c); f.style.setProperty("--fa", a); f.classList.remove("on"); void f.offsetWidth; f.classList.add("on"); };
  const mid = node => { const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const setRound = t => { $(".bt-round", el).textContent = t; };
  const mark = (i, s) => $$(".bt-flow li", el).forEach((x, k) => { if (k === i) x.dataset.s = s; x.classList.toggle("cur", k === i && s === "run"); });
  function count(k, v) { // animate a total up to its new value
    const n = S$(k).querySelector("[data-tot]"), from = shown[k], to = v; shown[k] = to; if (ctl.fast || C.reduced()) { n.textContent = sol(to); return paintLead(); }
    const t0 = performance.now(); const step = now => { const f = Math.min(1, (now - t0) / 420); n.textContent = sol(Math.round(from + (to - from) * (1 - Math.pow(1 - f, 3)))); if (f < 1 && live()) requestAnimationFrame(step); }; requestAnimationFrame(step); paintLead();
  }
  function paintLead() { // who is ahead right now (behind, in Underdog)
    const y = tot.you, o = tot.bot, w = decide(y, o, b.mode), L = $("[data-lead]", el), d = $("[data-diff]", el); S$("you").classList.toggle("lead", w === "you"); S$("bot").classList.toggle("lead", w === "bot");
    const sum = y + o; L.style.width = (sum ? y / sum * 100 : 50) + "%"; d.textContent = sum ? (w === "tie" ? "Level" : (w === "you" ? "You lead by " : bot.name + " leads by ") + sol(Math.abs(y - o)) + " SOL") : "";
  }
  async function playRound(label, ry, rb, o = {}) {
    setRound(label); const rs = { you: ry, bot: rb }; const boxes = ["you", "bot"].map(k => S$(k));
    boxes.forEach((s, i) => { $(".bt-cards", s).innerHTML = ""; $(".bt-packbox", s).innerHTML = `<div class="bt-pack">${C.packImg(pack)}</div>`; $(".bt-packbox", s).className = "bt-packbox in"; });
    Snd.whoosh(); if (o.first && !ctl.fast) { for (const n of [3, 2, 1, 0]) { if (!live() || ctl.fast) break; const c = $(".bt-count", el); c.textContent = n || "GO"; c.classList.remove("on"); void c.offsetWidth; c.classList.add("on"); Snd.count(n); await W(n ? 700 : 520); } $(".bt-count", el).classList.remove("on"); } else await W(420);
    if (!live()) return; if (o.sd) { Snd.vs(); flash("#ffd466", .35); }
    boxes.forEach(s => $(".bt-packbox", s).classList.add("charge")); if (!ctl.fast) Snd.charge(); await W(1150); if (!live()) return;
    boxes.forEach(s => $(".bt-packbox", s).classList.add("tear")); if (!ctl.fast) Snd.rip(); await W(560); if (!live()) return;
    if (!ctl.fast) { Snd.burst(); flash("#ffffff", .7); boxes.forEach((s, i) => { const [x, y] = mid($(".bt-packbox", s)); fx.burst(x, y, "#fff4c4", 50, { sp: 8 }); fx.burst(x, y, pack.a, 50, { sp: 6 }); }); }
    const cards = {}; boxes.forEach((s, i) => { const k = i ? "bot" : "you"; $(".bt-packbox", s).classList.add("gone"); cards[k] = rs[k].map((r, j) => cardObj(r, j, coins, pack, b.ts, k === "you" ? "Y" : "B"));
      $(".bt-cards", s).innerHTML = cards[k].map(c => `<div class="bt-card" data-rar="${c.rarity}" style="--rc:${RARITY[RI[c.rarity]].c}"><div class="bt-in"><div class="bt-back"><svg viewBox="0 0 32 32" aria-hidden="true" style="color:${pack.a}">${C.SPROUT}</svg></div><div class="bt-face">${C.cardHTML(c)}</div></div><div class="bt-val"></div></div>`).join(""); });
    await W(500); const sub = { you: 0, bot: 0 };
    for (let i = 0; i < nC; i++) { if (!live()) return; let hi = 0;
      for (const k of ["you", "bot"]) { const c = cards[k][i], ri = RI[c.rarity], node = $$(".bt-card", S$(k))[i]; hi = Math.max(hi, ri); node.classList.add("on"); node.querySelector(".bt-val").textContent = "+" + sol(c.alloc);
        sub[k] += c.alloc; if (!o.sd) { tot[k] += c.alloc; count(k, tot[k]); } if (!ctl.fast) { Snd.flip(); Snd.reveal(ri); Snd.tally(i); const [x, y] = mid(node); fx.burst(x, y, RARITY[ri].c, [8, 16, 30, 60, 100][ri], { sp: [3, 4, 5.5, 7.5, 10][ri] }); if (ri >= 3) { flash(RARITY[ri].c, ri === 4 ? .6 : .35); el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), 380); } if (ri === 4) fx.confetti(["#ffd466", "#fff4c4", "#ffb020", "#ffffff"], 90); }
        await W(k === "you" ? 240 : 0); }
      await W([480, 560, 760, 1200, 1700][hi]); }
    if (!live()) return; if (o.sd) { tot.you += 0; $("[data-diff]", el).textContent = `Tiebreak: ${sol(sub.you)} vs ${sol(sub.bot)} SOL`; }
    const rw = decide(sub.you, sub.bot, b.mode), lg = (k, v) => `<span class="${rw === k ? "w" : ""}">${o.sd ? "SD" : "R" + o.n}: ${sol(v)}</span>`; for (const k of ["you", "bot"]) $("[data-log]", S$(k)).insertAdjacentHTML("beforeend", lg(k, sub[k]));
    await W(900);
  }
  function result() {
    if (ctl.dead) return; ctl.done = true; const win = b.win, you = win === "you", S = C.S, again = S.bal >= b.entry, res = $(".bt-res", el); $(".bt-count", el).classList.remove("on"); $$("[data-o=skip]", el).forEach(x => x.hidden = true); $("[data-o=close]", el).hidden = false;
    S$("you").classList.toggle("lead", you); S$("bot").classList.toggle("lead", win === "bot"); ["you", "bot"].forEach(k => { $("[data-tot]", S$(k)).textContent = sol(k === "you" ? b.yt : b.bt); shown[k] = k === "you" ? b.yt : b.bt; });
    $(".bt-round", el).textContent = win === "tie" ? "Draw" : you ? "You win" : bot.name + " wins";
    res.hidden = false; res.dataset.r = win; res.innerHTML = `<div class="bt-res-in"><h2>${win === "tie" ? "Draw" : you ? "You win!" : esc(bot.name) + " wins"}</h2>
      <p class="muted">${win === "tie" ? "Still level after " + MAX_SD + " tiebreak packs. Both entries are refunded and the House takes nothing." : `${md[1]} mode · ${sol(b.yt)} vs ${sol(b.bt)} SOL${SD.length ? " · decided in sudden death" : ""}`}</p>
      <dl class="bt-money"><div><dt>Total value pulled</dt><dd>${sol(b.value)} SOL</dd></div>${win === "tie" ? `<div><dt>Refunded to you</dt><dd>${sol(b.refund)} SOL</dd></div>` : `<div><dt>Winner paid (90%)</dt><dd>${sol(b.payout)} SOL</dd></div><div><dt>House result</dt><dd>${signed(b.take)}</dd></div>`}<div><dt>You paid</dt><dd>${sol(b.entry)} SOL</dd></div><div><dt>Your net</dt><dd class="${b.net >= 0 ? "up" : "down"}">${signed(b.net)}</dd></div></dl>
      <p class="hint">Every card was sold back through $RIPS to SOL. ${b.ripsIn > 0 ? C.amt(b.ripsIn) + " RIPS from both entries went to the House." : ""} Simulated, nothing happened on-chain.</p>
      <div class="rp-row"><button class="btn primary" data-o="again" ${again ? "" : "disabled"}>Rematch · ${sol(b.entry)} SOL</button><button class="btn" data-o="verify">Verify fairness</button><button class="btn" data-o="close">Done</button></div></div>`;
    if (win === "you") { Snd.win(); Snd.coins(14, .5); fx.confetti(["#ffd466", "#fff4c4", "#3bb97a", "#ffffff"], 220); flash("#ffd466", .5); } else if (win === "bot") Snd.lose(); else Snd.tally(4);
    $("[data-o=again]:not([disabled])", el)?.focus?.({ preventScroll: true }) || $("[data-o=close]:not([hidden])", el)?.focus?.({ preventScroll: true });
  }
  el.addEventListener("click", e => { const o = e.target.closest("[data-o]")?.dataset.o; if (!o) return;
    if (o === "mute") { C.setMuted(!C.S.muted); e.target.closest("button").setAttribute("aria-pressed", String(!C.S.muted)); e.target.closest("button").textContent = C.S.muted ? "Sound off" : "Sound on"; C.changed(); return; }
    if (o === "skip") { ctl.fast = true; return; } if (o === "close") return closeArena();
    if (o === "again") { const s = { pack: b.pack, rounds: b.rounds, mode: b.mode, bot: b.bot }; closeArena(); return startBattle(s); }
    if (o === "verify") return openVerify(C.S.battles.find(x => x.id === b.id) || b); });
  ctl.escape = () => ctl.done ? closeArena() : (ctl.fast = true);
  (async () => {
    $(".bt-round", el).textContent = "Entering…"; for (let i = 0; i < 3; i++) { if (!live()) return; mark(i, "run"); await W(520); mark(i, "done"); } mark(3, "run"); await W(300); if (!live()) return; mark(3, "done");
    for (let r = 0; r < R.length; r++) { if (!live()) return; await playRound(R.length > 1 ? `Round ${r + 1} of ${R.length}` : "Round 1", R[r].you, R[r].bot, { first: r === 0, n: r + 1 }); }
    for (let k = 0; k < SD.length; k++) { if (!live()) return; await playRound("Sudden death " + (k + 1), SD[k].you, SD[k].bot, { sd: true }); }
    if (live()) result();
  })();
}
document.addEventListener("keydown", e => { if (!ov) return; if (e.key === "Escape") { e.preventDefault(); ov.escape(); } else if (e.key.toLowerCase() === "m") { C.setMuted(!C.S.muted); const b = $("[data-o=mute]", ov.el); if (b) { b.setAttribute("aria-pressed", String(!C.S.muted)); b.textContent = C.S.muted ? "Sound off" : "Sound on"; } C.changed(); } });
})();
