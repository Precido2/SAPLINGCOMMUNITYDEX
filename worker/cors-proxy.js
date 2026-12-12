// Cloudflare Worker: read-only CORS proxy for Sapling's public JSON API.
// Deploy: `npx wrangler deploy worker/cors-proxy.js --name sapling-dex-proxy --compatibility-date 2026-01-01`
// Then set API in config.js to the worker URL (e.g. https://sapling-dex-proxy.<you>.workers.dev).
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "*" };
export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    if (req.method !== "GET" || !u.pathname.startsWith("/api/")) return new Response("Not found", { status: 404, headers: CORS });
    const up = await fetch("https://sapling.cash" + u.pathname + u.search, { headers: { accept: "application/json" }, cf: { cacheTtl: 10, cacheEverything: true } });
    const res = new Response(up.body, up);
    for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
    return res;
  }
};
