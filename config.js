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
  // $RIPS flywheel (shown on the Rips > Flywheel page). Set these to the real values before launch.
  RIPS_HOUSE_SUPPLY_PCT: 5,   // % of supply the House takes as the first buy at launch
  RIPS_CREATOR_PCT: 1,        // our share of every trade, paid to holders in ZEC (sapling.cash allows 0-3)
  RIPS_BUYBACK_PCT: 100,      // % of the House's 10% battle cut used to buy back and burn $RIPS
  GRADUATED_STAGES: ["orchard", "bloom"],
  POLL_MS: 30000
};
