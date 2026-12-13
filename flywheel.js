// Sapling Rips: the $RIPS flywheel page. Explains the planned launch and fee loop; it moves no money.
// Launch model and fee figures follow sapling.cash (How it works, Launch, Flywheel). This file only talks to rips.js through window.RipsCore.
(() => {
"use strict";
const D = window.DEX, C = window.RipsCore;
if (!D || !C || window.RipsFlywheel) return;
const CF = window.DEX_CONFIG || {};
const num = (v, d, lo, hi) => Number.isFinite(Number(v)) && v !== "" && v != null ? Math.min(hi, Math.max(lo, Number(v))) : d;
const HOUSE = num(CF.RIPS_HOUSE_SUPPLY_PCT, 5, 0, 100);   // % of supply the House takes as the first buy at launch
const CREATOR = num(CF.RIPS_CREATOR_PCT, 1, 0, 3);        // our share of every trade, sent to holders (Sapling allows 0-3%)
const BUYBACK = num(CF.RIPS_BUYBACK_PCT, 100, 0, 100);    // % of the House's battle cut used to buy back and burn $RIPS
const PLATFORM = 2, CUT = 10;                             // Sapling's fee on every trade; the House's battle cut
const TOTAL = PLATFORM + CREATOR;
// One rip trades $RIPS twice (buy, then the Pool House spends it), so the fees apply twice.
const RIP_COST = (1 - Math.pow(1 - TOTAL / 100, 2)) * 100;
const p1 = v => String(+v.toFixed(1)), p2 = v => v.toFixed(2);
const solF = v => v >= 100 ? Math.round(v).toLocaleString() : v >= 1 ? v.toFixed(2) : v > 0 ? String(+v.toPrecision(2)) : "0";
const usd = v => C.PX.sol > 0 ? "≈ $" + (v * C.PX.sol).toLocaleString(undefined, { maximumFractionDigits: v * C.PX.sol < 100 ? 2 : 0 }) : "";

const STOPS = [
  { t: "Rip a pack", s: "SOL in", h: "A pack buys $RIPS", p: `You pay in SOL and the pack buys $RIPS with it. The Pool House then spends that $RIPS on the coins on your cards. So every rip is two $RIPS trades: a buy, then a sell.` },
  { t: "Trades pay fees", s: `${p1(TOTAL)}% a trade`, h: "Both trades pay a fee", p: `Each $RIPS trade pays Sapling's ${PLATFORM}% fee plus our ${p1(CREATOR)}% share. More rips and battles mean more volume, and more volume means more fees.` },
  { t: "Holders get ZEC", s: `${p1(CREATOR)}% to holders`, h: "Our share goes to holders", p: `We point our ${p1(CREATOR)}% at holders when $RIPS launches. Sapling pays it in ZEC while the coin trades. Nothing to stake or claim. Sapling sets the rules for who qualifies, and the choice is made at launch.` },
  { t: "Buyback and burn", s: "House cut", h: "Battles buy $RIPS back", p: `The House keeps ${CUT}% of the value pulled in a battle. ${p1(BUYBACK)}% of that cut buys $RIPS on the market and burns it, which shrinks the supply.` },
  { t: "Sapling joins in", s: "top 10", h: "Sapling's flywheel can buy it too", p: `0.5% of every trade on Sapling buys back and burns the top 10 coins by market cap. $RIPS only qualifies if it ranks there and its 24h volume is at least 0.25% of its market cap. Pack volume helps with the second test. Neither is guaranteed.` }
];
const SPLIT = [
  ["Holders, in ZEC", CREATOR, "#3bd98a", "Our share"],
  ["Burns $SAPLING", .5, "#ffd466", "Sapling"],
  ["$SAPLING/ZEC pool", .5, "#52b0ff", "Sapling"],
  ["Sapling flywheel", .5, "#b878ff", "Sapling"],
  ["Sapling treasury", .5, "#6e78ad", "Sapling"]
].filter(x => x[1] > 0);

// Ring geometry: five stops, clockwise from the top.
const CX = 210, CY = 210, R = 150;
const at = (i, r = R) => { const a = i / STOPS.length * Math.PI * 2 - Math.PI / 2; return [CX + Math.cos(a) * r, CY + Math.sin(a) * r]; };
const RING = `M${CX},${CY - R} A${R},${R} 0 1 1 ${CX},${CY + R} A${R},${R} 0 1 1 ${CX},${CY - R}`;

const st = { step: 0, auto: true, pack: "grove", packs: 500, battles: 100 }; // kept across repaints

function wheelSVG() {
  const still = C.reduced();
  const arrows = STOPS.map((_, i) => { const [x, y] = at(i + .5); return `<path class="fw-arrow" d="M-5,-7L6,0L-5,7Z" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${(i + .5) * 72})"/>`; }).join("");
  const coins = still ? "" : Array.from({ length: 10 }, (_, i) => `<circle class="fw-coin" r="${i % 2 ? 3 : 4.5}"><animateMotion dur="12s" begin="-${(i * 1.2).toFixed(1)}s" repeatCount="indefinite" path="${RING}"/></circle>`).join("");
  const nodes = STOPS.map((s, i) => { const [x, y] = at(i); return `<g class="fw-node" data-step="${i}" role="button" tabindex="0" aria-pressed="false" aria-label="Step ${i + 1}: ${s.t}">
    <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="47"/><text class="fw-n" x="${x.toFixed(1)}" y="${(y - 17).toFixed(1)}">${i + 1}</text>
    ${s.t.split(/ (?=[^ ]+$)/).map((w, k) => `<text class="fw-t" x="${x.toFixed(1)}" y="${(y + 1 + k * 13).toFixed(1)}">${w}</text>`).join("")}
    <text class="fw-s" x="${x.toFixed(1)}" y="${(y + 31).toFixed(1)}">${s.s}</text></g>`; }).join("");
  return `<svg class="fw-wheel" viewBox="0 0 420 420" role="group" aria-label="The $RIPS flywheel: five steps in a loop">
    <circle class="fw-track" cx="${CX}" cy="${CY}" r="${R}"/><circle class="fw-flow" cx="${CX}" cy="${CY}" r="${R}"/>${arrows}${coins}
    <circle class="fw-hub" cx="${CX}" cy="${CY}" r="62"/><text class="fw-hub-t" x="${CX}" y="${CY + 4}">$RIPS</text><text class="fw-hub-s" x="${CX}" y="${CY + 24}">the loop</text>${nodes}</svg>`;
}

function html() {
  const sup = Math.max(HOUSE, 0), barW = SPLIT.map(([n, v, c]) => `<i style="flex:${v};background:${c}" title="${n}: ${p1(v)}%"><b>${p1(v)}%</b></i>`).join("");
  return `<div class="fw">
  <section class="fw-hero">
    <div class="fw-stage">${wheelSVG()}</div>
    <div class="fw-copy"><h2>Every rip turns the wheel</h2>
      <p>Packs create $RIPS trades. Trades create fees. Fees pay holders, and the House cut buys $RIPS back.</p>
      <div class="fw-detail" aria-live="polite"><h3 id="fw-h"></h3><p id="fw-p"></p><button class="btn sm" data-fw="next">Next step</button></div>
      <p class="hint">This is the plan for launch. $RIPS isn't live yet and nothing on this page trades.</p></div>
  </section>

  <section class="fw-box"><h2>Where each $RIPS trade's ${p1(TOTAL)}% goes</h2>
    <div class="fw-split" role="img" aria-label="${SPLIT.map(x => x[0] + " " + p1(x[1]) + "%").join(", ")}">${barW}</div>
    <ul class="fw-legend">${SPLIT.map(([n, v, c, who]) => `<li style="--c:${c}"><span>${n}</span><b>${p1(v)}%</b><small>${who}</small></li>`).join("")}</ul>
    <p class="fw-note"><b>What this costs a ripper.</b> Because a rip trades $RIPS twice, about ${p1(RIP_COST)}% of the pack price goes to these fees. At launch, cards will be worth that much less than the pack price, before slippage and exchange fees. The demo doesn't charge it.</p>
  </section>

  <section class="fw-box fw-calc"><h2>Run the wheel</h2>
    <p class="muted">Pick a level of daily activity to see where the money would flow.</p>
    <div class="fw-controls">
      <div class="chips" role="group" aria-label="Pack used for the estimate">${C.PACKS.map(x => `<button data-fwpack="${x.id}" aria-pressed="false">${x.name.replace(" Pack", "")} ${x.price}</button>`).join("")}</div>
      <label>Packs ripped a day <b id="fw-pv"></b><input type="range" id="fw-packs" min="0" max="5000" step="50" value="${st.packs}"></label>
      <label>Player battles a day <b id="fw-bv"></b><input type="range" id="fw-battles" min="0" max="1000" step="10" value="${st.battles}"></label>
    </div>
    <div class="fw-out">
      <div><span>$RIPS volume a day</span><b id="fw-vol"></b><small id="fw-vol-u"></small></div>
      <div class="hot"><span>To holders, in ZEC</span><b id="fw-hold"></b><small id="fw-hold-u"></small></div>
      <div class="hot"><span>Buys back and burns $RIPS</span><b id="fw-back"></b><small id="fw-back-u"></small></div>
      <div><span>Sapling's ${PLATFORM}% fee</span><b id="fw-plat"></b><small id="fw-plat-u"></small></div>
    </div>
    <p class="fw-note" id="fw-rank"></p>
    <p class="hint">Estimates only, shown in SOL value. Volume counts the two trades in each rip and both entry buys in each one-round battle on the chosen pack. Player battles aren't live yet; today's battles are against a bot.</p>
  </section>

  <section class="fw-box"><h2>How $RIPS launches</h2>
    <p class="muted">The same way any coin launches on sapling.cash: a Raydium LaunchLab coin paired with ZEC.</p>
    <div class="fw-supply" role="img" aria-label="House takes ${p1(sup)}% of supply at launch; the other ${p1(100 - sup)}% is open to buyers"><i class="house" style="width:${sup}%"></i><i class="open"></i></div>
    <div class="fw-supply-k"><span class="house"><b>${p1(sup)}%</b> House</span><span><b>${p1(100 - sup)}%</b> open to everyone</span></div>
    <ol class="fw-launch">
      <li><b>Launch</b><span>Name, ticker, image and ZEC pair, with our ${p1(CREATOR)}% share set to holders.</span></li>
      <li><b>House first buy</b><span>The House buys ${p1(sup)}% of supply as the first buy. It is paid for, and anyone can check it on-chain.</span></li>
      <li><b>Curve</b><span>Everyone else buys on the bonding curve. Packs can start buying $RIPS here.</span></li>
      <li><b>Graduation</b><span>When the curve completes, $RIPS moves to its own pool and the fees keep flowing.</span></li>
    </ol>
    <div class="fw-links"><a class="btn" href="https://sapling.cash/launch" target="_blank" rel="noopener noreferrer">Sapling launch page</a><a class="btn" href="https://sapling.cash/how-it-works" target="_blank" rel="noopener noreferrer">How Sapling works</a><a class="btn" href="https://sapling.cash/flywheel" target="_blank" rel="noopener noreferrer">Sapling flywheel</a></div>
  </section>
  <p class="rp-fine">Holder payouts and buybacks depend on real trading volume and can be zero. A burn doesn't promise a higher price, and coins can go to zero. Sapling sets its own fees and rules and can change them.</p></div>`;
}

function mount(body) {
  let timer = 0;
  const $ = s => body.querySelector(s);
  const step = i => {
    st.step = (i + STOPS.length) % STOPS.length; const s = STOPS[st.step]; if (!$("#fw-h")) return;
    $("#fw-h").textContent = `${st.step + 1}. ${s.h}`; $("#fw-p").textContent = s.p;
    body.querySelectorAll(".fw-node").forEach(n => { const on = +n.dataset.step === st.step; n.classList.toggle("on", on); n.setAttribute("aria-pressed", String(on)); });
  };
  const stop = () => { st.auto = false; clearInterval(timer); timer = 0; };
  const calc = () => {
    if (!$("#fw-vol")) return;
    const price = C.packOf(st.pack).price, vol = 2 * price * (st.packs + st.battles);
    const hold = vol * CREATOR / 100, plat = vol * PLATFORM / 100, back = st.battles * 2 * price * (CUT / 100) * (BUYBACK / 100);
    const put = (id, v) => { $("#fw-" + id).textContent = solF(v) + " SOL"; $("#fw-" + id + "-u").textContent = usd(v); };
    put("vol", vol); put("hold", hold); put("back", back); put("plat", plat);
    $("#fw-pv").textContent = st.packs.toLocaleString(); $("#fw-bv").textContent = st.battles.toLocaleString();
    const cap = C.PX.sol > 0 ? vol * C.PX.sol / .0025 : 0;
    $("#fw-rank").textContent = !vol ? "No activity, no fees: the wheel stops." : cap ? `This volume would pass Sapling's flywheel activity test at any market cap up to $${Math.round(cap).toLocaleString()}. $RIPS would still need to rank in the top 10.` : "Waiting for the SOL price to check Sapling's flywheel activity test.";
    body.querySelectorAll("[data-fwpack]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.fwpack === st.pack)));
  };
  const onClick = e => {
    const n = e.target.closest("[data-step]"); if (n) { stop(); return step(+n.dataset.step); }
    if (e.target.closest("[data-fw=next]")) { stop(); return step(st.step + 1); }
    const p = e.target.closest("[data-fwpack]"); if (p) { st.pack = p.dataset.fwpack; calc(); }
  };
  const onKey = e => { const n = e.target.closest?.("[data-step]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); stop(); step(+n.dataset.step); } };
  const onInput = e => { if (e.target.id === "fw-packs") st.packs = +e.target.value; else if (e.target.id === "fw-battles") st.battles = +e.target.value; else return; calc(); };
  body.addEventListener("click", onClick); body.addEventListener("keydown", onKey); body.addEventListener("input", onInput);
  return {
    paint() { if (!body.querySelector(".fw")) body.innerHTML = html(); step(st.step); calc(); if (st.auto && !timer && !C.reduced()) timer = setInterval(() => { if (!document.hidden) step(st.step + 1); }, 4500); },
    update: calc,
    destroy() { clearInterval(timer); timer = 0; st.auto = true; body.removeEventListener("click", onClick); body.removeEventListener("keydown", onKey); body.removeEventListener("input", onInput); }
  };
}
window.RipsFlywheel = { mount };
})();
