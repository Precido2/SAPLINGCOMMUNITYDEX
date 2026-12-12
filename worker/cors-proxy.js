// Cloudflare Worker: (1) read-only CORS proxy for Sapling's JSON API, (2) a small Solana RPC relay for the swap UI.
// Deploy: `npx wrangler deploy worker/cors-proxy.js --name sapling-dex-proxy --compatibility-date 2026-01-01`
// Optional: set a secret RPC_URL (e.g. your Helius/Triton URL with key) in Worker Settings -> Variables and Secrets.
// Without it the relay uses a free public RPC.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" };
const RPC_OK = new Set(["getBalance", "getTokenSupply", "getTokenAccountsByOwner", "getSignatureStatuses"]);
export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    if (req.method === "POST" && u.pathname === "/rpc") {
      let body; try { body = await req.json(); } catch { return new Response("Bad request", { status: 400, headers: CORS }); }
      if (!body || Array.isArray(body) || !RPC_OK.has(body.method)) return new Response("Method not allowed", { status: 403, headers: CORS });
      const up = await fetch(env.RPC_URL || "https://solana-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return new Response(up.body, { status: up.status, headers: { ...CORS, "content-type": "application/json" } });
    }
    if (req.method !== "GET" || !u.pathname.startsWith("/api/")) return new Response("Not found", { status: 404, headers: CORS });
    const up = await fetch("https://sapling.cash" + u.pathname + u.search, { headers: { accept: "application/json" }, cf: { cacheTtl: 10, cacheEverything: true } });
    const res = new Response(up.body, up);
    for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
    return res;
  }
};
