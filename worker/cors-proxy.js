// Cloudflare Worker for Sapling Community DEX. Three narrow jobs, nothing else:
//   GET  /api/...   read-only proxy for Sapling's JSON API (Sapling sends no CORS headers)
//   GET  /ds/...    read-only proxy for DexScreener token/pool lookups
//   POST /rpc       Solana JSON-RPC relay, restricted to the methods this app needs (reads, simulateTransaction, sendTransaction)
//   POST /oneclick/quote, GET /oneclick/status   ZEC -> SOL via NEAR Intents 1Click (pay from a Zcash wallet such as Zodl)
// It is NOT an open relay: every path, method and parameter shape is allowlisted and validated.
//
// Deploy: npx wrangler deploy worker/cors-proxy.js --name sapling-dex-proxy --compatibility-date 2026-01-01
// Optional settings (Worker -> Settings -> Variables and Secrets):
//   RPC_URL          secret. Your own RPC endpoint (Helius, Triton...). Tried first; free public RPCs are used as fallbacks.
//   ONECLICK_JWT     secret, optional. 1Click API token (lowers swap fees). Never put it in the frontend.
//   ALLOWED_ORIGINS  comma-separated site origins, e.g. "https://dex.example.com,https://you.github.io".
//                    When set, browsers on other sites are refused. When unset, any origin may call (fine for testing).
// Also add a Cloudflare Rate Limiting rule for this route: the in-memory limiter below only covers a single isolate.

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const SAPLING = "https://sapling.cash", DEXSCREENER = "https://api.dexscreener.com", DEFAULT_RPCS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com", "https://solana.api.onfinality.io/public"];
// ---- ZEC -> SOL through NEAR Intents 1Click. The browser never chooses assets, fees or deadlines: the worker builds the request. ----
const ONECLICK = "https://1click.chaindefuser.com/v0", ZEC_ASSET = "nep141:zec.omft.near", SOL_ASSET = "nep141:sol.omft.near";
const ZT = /^t[13][1-9A-HJ-NP-Za-km-z]{33}$/, DRY_REFUND = "t1bm3PxAxhyE79pBiqdnekHk9yjQa1xzapz";
const oneclickHeaders = env => ({ "content-type": "application/json", accept: "application/json", ...(env.ONECLICK_JWT ? { authorization: "Bearer " + env.ONECLICK_JWT } : {}) });
const isObj = o => o && typeof o === "object" && !Array.isArray(o);
const only = (o, keys) => isObj(o) && Object.keys(o).every(k => keys.includes(k));

const RPC = {
  getBalance: p => p.length === 1 && B58.test(p[0]),
  getBlockHeight: p => p.length === 0,
  getTokenSupply: p => p.length === 1 && B58.test(p[0]),
  getTokenLargestAccounts: p => p.length === 1 && B58.test(p[0]),
  getTokenAccountsByOwner: p => p.length === 3 && B58.test(p[0]) && only(p[1], ["mint", "programId"]) && (p[1].mint ? B58.test(p[1].mint) : TOKEN_PROGRAMS.has(p[1].programId)) && only(p[2], ["encoding"]) && p[2].encoding === "jsonParsed",
  getSignatureStatuses: p => p.length >= 1 && p.length <= 2 && Array.isArray(p[0]) && p[0].length >= 1 && p[0].length <= 5 && p[0].every(s => SIG.test(s)) && (p[1] === undefined || (only(p[1], ["searchTransactionHistory"]) && typeof p[1].searchTransactionHistory === "boolean")),
  getSignaturesForAddress: p => p.length >= 1 && p.length <= 2 && B58.test(p[0]) && (p[1] === undefined || (only(p[1], ["limit", "before"]) && (p[1].limit === undefined || (Number.isInteger(p[1].limit) && p[1].limit >= 1 && p[1].limit <= 50)) && (p[1].before === undefined || SIG.test(p[1].before)))),
  getTransaction: p => p.length === 2 && SIG.test(p[0]) && only(p[1], ["encoding", "maxSupportedTransactionVersion"]) && p[1].encoding === "jsonParsed" && p[1].maxSupportedTransactionVersion === 0,
  sendTransaction: p => p.length === 2 && typeof p[0] === "string" && p[0].length > 100 && p[0].length <= 2400 && /^[A-Za-z0-9+/=]+$/.test(p[0]) && only(p[1], ["encoding", "skipPreflight", "maxRetries"]) && p[1].encoding === "base64" && p[1].skipPreflight === false && Number.isInteger(p[1].maxRetries) && p[1].maxRetries >= 0 && p[1].maxRetries <= 5,
  simulateTransaction: p => p.length === 2 && typeof p[0] === "string" && p[0].length > 100 && p[0].length <= 4000 && /^[A-Za-z0-9+/=]+$/.test(p[0]) && only(p[1], ["encoding", "sigVerify", "replaceRecentBlockhash", "commitment"]) && p[1].encoding === "base64" && p[1].sigVerify === false && p[1].commitment === "processed"
};
const SAP_TABS = new Set(["orchard", "graduating", "new"]), SAP_IV = new Set(["1m", "5m", "15m", "1h", "4h", "1d", "1w"]);
const intIn = (v, lo, hi) => /^\d{1,3}$/.test(v) && +v >= lo && +v <= hi;

// Best-effort per-isolate rate limit (a Cloudflare Rate Limiting rule is the real control).
const hits = new Map();
function limited(ip, max) {
  const now = Date.now(), minute = Math.floor(now / 60000), k = ip + ":" + minute, n = (hits.get(k) || 0) + 1; hits.set(k, n);
  if (hits.size > 5000) for (const key of hits.keys()) if (!key.endsWith(":" + minute)) hits.delete(key);
  return n > max;
}

function corsFor(req, env) {
  const list = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean), origin = req.headers.get("origin");
  const h = { "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "600", "x-content-type-options": "nosniff", vary: "origin" };
  if (!list.length) h["access-control-allow-origin"] = "*";
  else if (origin && list.includes(origin)) h["access-control-allow-origin"] = origin;
  return { h, allowed: !list.length || (origin && list.includes(origin)) };
}
const out = (body, status, cors, extra = {}) => new Response(body, { status, headers: { ...cors, "content-type": "text/plain;charset=utf-8", ...extra } });
const json = (body, status, cors, extra = {}) => new Response(body, { status, headers: { ...cors, "content-type": "application/json", ...extra } });

async function upstream(url, init, cors, ttl) {
  try {
    const up = await fetch(url, { ...init, signal: AbortSignal.timeout(8000), cf: ttl ? { cacheTtl: ttl, cacheEverything: true } : undefined });
    const body = await up.arrayBuffer(); if (body.byteLength > 2_000_000) return out("Upstream response too large", 502, cors);
    return json(body, up.status, cors, ttl && up.ok ? { "cache-control": `public, max-age=${ttl}` } : { "cache-control": "no-store" });
  } catch { return out("Upstream timed out or failed", 504, cors); }
}

// DexScreener throttles shared Cloudflare egress IPs, so answers are cached (fresh for 2 minutes) and the last good copy is
// served for up to 30 minutes if DexScreener answers 429 or fails. The browser only sees an error when there is nothing cached.
const DS_FRESH = 120, DS_STALE = 1800;
async function dsLookup(list, cors, ctx) {
  const key = new Request("https://ds-cache.invalid/" + list.join(",")), cache = typeof caches !== "undefined" ? caches.default : null;
  const hit = cache ? await cache.match(key) : null, age = hit ? (Date.now() - Number(hit.headers.get("x-cached-at") || 0)) / 1000 : Infinity;
  const serve = (r, stale) => new Response(r.body, { status: 200, headers: { ...cors, "content-type": "application/json", "cache-control": "public, max-age=30", ...(stale ? { "x-stale": "1" } : {}) } });
  if (hit && age < DS_FRESH) return serve(hit.clone(), false);
  try {
    const up = await fetch(`${DEXSCREENER}/tokens/v1/solana/${list.join(",")}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (up.ok) {
      const body = await up.arrayBuffer();
      if (body.byteLength > 2_000_000) return out("Upstream response too large", 502, cors);
      if (cache) ctx?.waitUntil(cache.put(key, new Response(body, { headers: { "content-type": "application/json", "x-cached-at": String(Date.now()), "cache-control": `public, max-age=${DS_STALE}` } })));
      return json(body, 200, cors, { "cache-control": "public, max-age=30" });
    }
    if (hit && age < DS_STALE) return serve(hit.clone(), true);
    return out(up.status === 429 ? "Upstream is rate limiting right now" : "Upstream error", up.status === 429 ? 429 : 502, cors, up.status === 429 ? { "retry-after": "60" } : {});
  } catch {
    if (hit && age < DS_STALE) return serve(hit.clone(), true);
    return out("Upstream timed out or failed", 504, cors);
  }
}

// Public RPCs often refuse heavy methods or rate-limit. Try each provider until one gives a usable answer.
const REFUSED = /not (available|supported|allowed)|disabled|forbidden|rate.?limit|too many|method not found|unauthori[sz]ed|api key/i;
async function rpcWithFallback(providers, payload, cors) {
  let last = null;
  for (const url of providers) {
    try {
      const up = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: AbortSignal.timeout(8000) });
      const text = await up.text();
      if (up.status === 403 || up.status === 429 || up.status >= 500) { last = { text, status: up.status }; continue; }
      let j = null; try { j = JSON.parse(text); } catch {}
      if (!j) { last = { text, status: 502 }; continue; }
      if (j.error && (REFUSED.test(j.error.message || "") || j.error.code === -32601 || j.error.code === 429)) { last = { text, status: 200 }; continue; }
      return json(text, 200, cors, { "cache-control": "no-store" });
    } catch { last = last || { text: "", status: 504 }; }
  }
  return last && last.text && last.status === 200 ? json(last.text, 200, cors) : out("RPC providers unavailable", 502, cors);
}

export default {
  async fetch(req, env, ctx) {
    const { h: cors, allowed } = corsFor(req, env), u = new URL(req.url), ip = req.headers.get("cf-connecting-ip") || "unknown";
    if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (!allowed) return out("Origin not allowed", 403, cors);
    if (limited(ip, u.pathname === "/rpc" ? 120 : 300)) return out("Too many requests", 429, cors, { "retry-after": "30" });

    // ---- Solana RPC relay ----
    if (u.pathname === "/rpc") {
      if (req.method !== "POST") return out("Method not allowed", 405, cors);
      if (Number(req.headers.get("content-length") || 0) > 8192) return out("Request too large", 413, cors);
      let text; try { text = await req.text(); } catch { return out("Bad request", 400, cors); }
      if (text.length > 8192) return out("Request too large", 413, cors);
      let b; try { b = JSON.parse(text); } catch { return out("Bad request", 400, cors); }
      if (!isObj(b) || typeof b.method !== "string" || !Object.hasOwn(RPC, b.method) || !Array.isArray(b.params) || !RPC[b.method](b.params)) return out("Method or parameters not allowed", 403, cors);
      // Forward a clean copy: nothing from the client except the validated method and params.
      const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: b.method, params: b.params }), providers = [env.RPC_URL, ...DEFAULT_RPCS].filter(Boolean);
      return rpcWithFallback(providers, payload, cors);
    }
    // ---- ZEC -> SOL (NEAR Intents 1Click) ----
    if (u.pathname === "/oneclick/quote") {
      if (req.method !== "POST") return out("Method not allowed", 405, cors);
      if (Number(req.headers.get("content-length") || 0) > 2048) return out("Request too large", 413, cors);
      let b; try { const t = await req.text(); if (t.length > 2048) return out("Request too large", 413, cors); b = JSON.parse(t); } catch { return out("Bad request", 400, cors); }
      if (!only(b, ["dry", "amountZat", "recipient", "refundTo"]) || typeof b.dry !== "boolean" || !/^[1-9]\d{4,10}$/.test(String(b.amountZat)) || !B58.test(b.recipient || "") || (b.refundTo !== undefined && !ZT.test(b.refundTo)) || (!b.dry && !b.refundTo)) return out("Bad quote request", 400, cors);
      const body = { dry: b.dry, swapType: "EXACT_INPUT", slippageTolerance: 100, originAsset: ZEC_ASSET, depositType: "ORIGIN_CHAIN", destinationAsset: SOL_ASSET, amount: String(b.amountZat), refundTo: b.refundTo || DRY_REFUND, refundType: "ORIGIN_CHAIN", recipient: b.recipient, recipientType: "DESTINATION_CHAIN", deadline: new Date(Date.now() + 2 * 3600 * 1000).toISOString(), depositMode: "SIMPLE", appFees: [] };
      return upstream(ONECLICK + "/quote", { method: "POST", headers: oneclickHeaders(env), body: JSON.stringify(body) }, cors, 0);
    }
    if (u.pathname === "/oneclick/status") {
      if (req.method !== "GET") return out("Method not allowed", 405, cors);
      const a = u.searchParams.get("depositAddress") || "";
      if (!ZT.test(a)) return out("Bad deposit address", 400, cors);
      return upstream(ONECLICK + "/status?depositAddress=" + a, { headers: oneclickHeaders(env) }, cors, 0);
    }
    if (req.method !== "GET") return out("Method not allowed", 405, cors);

    // ---- DexScreener (token pools) ----
    const ds = u.pathname.match(/^\/ds\/tokens\/v1\/solana\/([^/]+)$/);
    if (ds) {
      const list = ds[1].split(",");
      if (list.length < 1 || list.length > 30 || !list.every(a => B58.test(a))) return out("Bad token list", 400, cors);
      return dsLookup(list.slice().sort(), cors, ctx);
    }

    // ---- Sapling API (read-only, fixed shapes) ----
    const p = u.pathname, q = u.searchParams; let path = null, qs = new URLSearchParams();
    if (p === "/api/stats") path = p;
    else if (p === "/api/coins") { const t = q.get("tab"), l = q.get("limit"); if (t && SAP_TABS.has(t) && (!l || intIn(l, 1, 200))) { path = p; qs.set("tab", t); if (l) qs.set("limit", l); } }
    else {
      const m = p.match(/^\/api\/coins\/([1-9A-HJ-NP-Za-km-z]{32,44})\/(candles|trades)$/);
      if (m) { path = p; if (m[2] === "candles") { const iv = q.get("interval"); if (iv && !SAP_IV.has(iv)) path = null; else if (iv) qs.set("interval", iv); } else { const l = q.get("limit"); if (l && !intIn(l, 1, 200)) path = null; else if (l) qs.set("limit", l); } }
    }
    if (!path) return out("Not found", 404, cors);
    const s = qs.toString();
    return upstream(SAPLING + path + (s ? "?" + s : ""), { headers: { accept: "application/json" } }, cors, 10);
  }
};
