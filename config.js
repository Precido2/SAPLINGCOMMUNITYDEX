// Edit these to point the frontend at a different backend or a CORS proxy.
window.DEX_CONFIG = {
  API: "https://sapling.cash",                 // Sapling public JSON API (undocumented, may change)
  PROXY: "",                                   // e.g. "https://your-worker.workers.dev/?u=" if the browser is blocked by CORS
  TERMINAL: "https://sapling.trade/terminal/", // where swaps are executed
  COIN_PAGE: "https://sapling.cash/coin/"
};
