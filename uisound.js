// Button click sounds for the whole app: three sharp synthesized blips, one picked at random per click.
// Pure WebAudio (no audio files, no network). On/off is saved as "uisound" and exposed as DEX.sfx.enabled.
(() => {
"use strict";
const D = window.DEX; let ctx = null, last = 0;
const ac = () => { try { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); return ctx; } catch { return null; } };
const env = (c, t, d, v) => { const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.0012); g.gain.exponentialRampToValueAtTime(0.0001, t + d); g.connect(c.destination); return g; };
const tone = (c, t, f, f2, d, type, v) => { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d); o.connect(env(c, t, d, v)); o.start(t); o.stop(t + d + 0.01); };
const tick = (c, t, d, f, q, v) => { const n = Math.max(1, Math.floor(c.sampleRate * d)), b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const s = c.createBufferSource(), f1 = c.createBiquadFilter(); s.buffer = b; f1.type = "bandpass"; f1.frequency.value = f; f1.Q.value = q; s.connect(f1).connect(env(c, t, d, v)); s.start(t); };
// 1: bright falling blip  2: dry noise tick  3: two-tone ping. All under 70 ms with a ~1 ms attack so they read as sharp.
const VOICES = [
  (c, t, k) => { tone(c, t, 2600 * k, 1500 * k, 0.045, "square", 0.05); tone(c, t, 5200 * k, 3000 * k, 0.02, "triangle", 0.03); },
  (c, t, k) => { tick(c, t, 0.03, 4800 * k, 1.4, 0.5); tone(c, t, 1900 * k, 900 * k, 0.02, "square", 0.03); },
  (c, t, k) => { tone(c, t, 3400 * k, 0, 0.05, "sine", 0.09); tone(c, t + 0.022, 5100 * k, 0, 0.04, "sine", 0.07); }
];
function click() {
  if (D.store.get("uisound", true) === false) return; const now = performance.now(); if (now - last < 35) return; last = now;
  const c = ac(); if (!c) return; VOICES[Math.floor(Math.random() * VOICES.length)](c, c.currentTime + 0.001, 1 + (Math.random() - .5) * .08);
}
D.sfx = { click, get enabled() { return D.store.get("uisound", true) !== false; }, set enabled(v) { D.store.set("uisound", !!v); if (v) click(); } };
const SEL = 'button,a[href],[role=button],[role=tab],[role=radio],summary,.chip,label.chk,.btn,.rp-cell,.rp-c.top';
const hit = e => { const el = e.target.closest?.(SEL); return el && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[data-nosfx]"); };
let pd = 0;
document.addEventListener("pointerdown", e => { if (e.button > 0 || !hit(e)) return; pd = performance.now(); click(); }, true); // on press, so it feels instant
document.addEventListener("click", e => { if (e.detail === 0 && performance.now() - pd > 400 && hit(e)) click(); }, true); // keyboard activation
})();
