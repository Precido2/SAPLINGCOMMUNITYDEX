// Site configuration.
window.DEX_CONFIG = {
  API: "https://sapling-dex-proxy.olaleyeprecious20.workers.dev",
  PROXY: "",
  TERMINAL: "https://sapling.trade/terminal/",
  COIN_PAGE: "https://sapling.cash/coin/",
  JUP: "https://lite-api.jup.ag/swap/v1",
  JUP_PRICE: "https://lite-api.jup.ag/price/v3",
  RPC: "/api/rpc",
  RPC_FALLBACK: "https://sapling-dex-proxy.olaleyeprecious20.workers.dev/rpc",
  DS_DIRECT: "https://api.dexscreener.com",
  EXPLORER: "https://solscan.io",
  // $RIPS (Sapling Rips pack currency). Leave RIPS_MINT empty until launch: the Rips page then uses RIPS_SIM_USD as a simulated price.
  // Once the coin exists, paste its mint here and the page reads the live $RIPS price from Jupiter instead.
  RIPS_MINT: "",
  RIPS_SIM_USD: 0.0004,
  GRADUATED_STAGES: ["orchard", "bloom"],
  POLL_MS: 30000
};
