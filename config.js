// Edit these to point the frontend at different backends.
window.DEX_CONFIG = {
  API: "https://sapling-dex-proxy.olaleyeprecious20.workers.dev",                 // Sapling's JSON API has no CORS headers: deploy worker/cors-proxy.js and put its URL here
  PROXY: "",                                   // optional alias for API (takes priority if set)
  TERMINAL: "https://sapling.trade/terminal/", // Sapling's own terminal
  COIN_PAGE: "https://sapling.cash/coin/",
  JUP: "https://lite-api.jup.ag/swap/v1",     // Jupiter swap API (keyless, rate-limited). Don't put a paid API key in a public frontend.
  JUP_PRICE: "https://lite-api.jup.ag/price/v3", // Jupiter price API (keyless), used for portfolio and SOL/USD
  RPC: "https://sapling-dex-proxy.olaleyeprecious20.workers.dev/rpc",  // relayed by the worker; Solana's public RPC blocks browsers (403)
  DS_DIRECT: "https://api.dexscreener.com",   // pool and liquidity data. The app tries the worker's /ds route first, then this.
  EXPLORER: "https://solscan.io",
  GRADUATED_STAGES: ["orchard", "bloom"],     // Sapling stage names treated as "graduated" in discovery views
  POLL_MS: 30000                               // market refresh interval while the tab is visible
};
