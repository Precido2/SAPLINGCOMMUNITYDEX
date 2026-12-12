# Sapling Community DEX

A static, frontend-only market browser for coins launched on [Sapling](https://sapling.cash), the Zcash-native launchpad. Browse coins by stage (Orchard, about to graduate, new), search by name, ticker or mint, and see a chart, holder fee and recent trades for each one. You can connect a Phantom or Solflare wallet and buy or sell straight from a coin's panel; swaps are routed by Jupiter and signed in your wallet.

## Run it

No build step. Serve the folder with any static server:

    python3 -m http.server 8000

It also deploys as-is to GitHub Pages, Vercel or Netlify.

## How it gets data

`app.js` reads Sapling's JSON endpoints (`/api/stats`, `/api/coins`, `/api/coins/{mint}/candles`, `/api/coins/{mint}/trades`). They are undocumented and may change, and **they send no CORS headers**, so a browser on your own domain can't read them directly. Deploy the included proxy and point the app at it:

    npx wrangler deploy worker/cors-proxy.js --name sapling-dex-proxy --compatibility-date 2026-01-01

Then set `API` in `config.js` to the worker URL. Until then the app shows a saved snapshot (`sample.js`) and says so.

## Trading

`trade.js` handles wallet connect (Phantom, Solflare) and swaps. It gets a quote from Jupiter's swap API, asks Jupiter to build the transaction, and your wallet signs and sends it. Nothing is custodial.

- Buys spend SOL; sells return SOL. Jupiter picks the route (Raydium, Meteora and so on).
- If Jupiter has no route (for example a coin still on its bonding curve), the panel links to Sapling's terminal instead.
- Coins with a holder fee default to a slightly higher slippage.
- `config.js` uses Jupiter's keyless `lite-api` and Solana's public RPC. Both are rate-limited, so use a dedicated RPC for real traffic. Don't put a paid Jupiter key in this frontend.

## Not included

- Independent liquidity. The coins already trade in Raydium and Meteora pools.
- Zcash (shielded) wallets. This is Solana-side trading only.

Independent community project, not affiliated with Sapling Technologies, the Zcash Foundation or Electric Coin Co. Use at your own risk: these are small, volatile coins.
