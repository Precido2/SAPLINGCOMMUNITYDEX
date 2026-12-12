// Vercel serverless function: Solana RPC relay that keeps the Helius key on the server.
// Set HELIUS_RPC_URL (full URL including the api-key) in Vercel -> Project Settings -> Environment Variables.
// Optional: ALLOWED_ORIGINS (comma-separated site origins). Never prefix these with NEXT_PUBLIC_ or put the key in config.js.
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const FALLBACKS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];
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
const REFUSED = /not (available|supported|allowed)|disabled|forbidden|rate.?limit|too many|method not found|unauthori[sz]ed|api key/i;
const hits = new Map();
const limited = (ip, max) => { const k = ip + ":" + Math.floor(Date.now() / 60000), n = (hits.get(k) || 0) + 1; hits.set(k, n); if (hits.size > 5000) hits.clear(); return n > max; };

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff");
  const fail = (code, msg) => res.status(code).send(msg);
  if (req.method !== "POST") return fail(405, "Method not allowed");
  const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean), origin = req.headers.origin;
  if (allowed.length && origin && !allowed.includes(origin)) return fail(403, "Origin not allowed");
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (limited(ip, 120)) return fail(429, "Too many requests");
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { return fail(400, "Bad request"); } }
  if (!isObj(b) || JSON.stringify(b).length > 8192 || typeof b.method !== "string" || !Object.hasOwn(RPC, b.method) || !Array.isArray(b.params) || !RPC[b.method](b.params)) return fail(403, "Method or parameters not allowed");
  const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: b.method, params: b.params });
  const providers = [process.env.HELIUS_RPC_URL, process.env.RPC_URL, ...FALLBACKS].filter(Boolean);
  let last = null;
  for (const url of providers) {
    try {
      const up = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: AbortSignal.timeout(8000) });
      const text = await up.text();
      if (up.status === 403 || up.status === 429 || up.status >= 500) { last = null; continue; }
      let j; try { j = JSON.parse(text); } catch { continue; }
      if (j.error && (REFUSED.test(j.error.message || "") || j.error.code === -32601 || j.error.code === 429)) { last = text; continue; }
      res.setHeader("Content-Type", "application/json"); return res.status(200).send(text);
    } catch { /* try next provider */ }
  }
  if (last) { res.setHeader("Content-Type", "application/json"); return res.status(200).send(last); }
  return fail(502, "RPC providers unavailable");
};
