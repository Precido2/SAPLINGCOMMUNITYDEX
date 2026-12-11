# Sapling Community DEX

A static, frontend-only market browser for coins launched on [Sapling](https://sapling.cash), the Zcash-native launchpad. Browse coins by stage (Orchard, about to graduate, new), search by name, ticker or mint, and see a chart, holder fee and recent trades for each one. Swaps are handed off to Sapling's terminal.

## Run it

No build step. Serve the folder with any static server:

    python3 -m http.server 8000

It also deploys as-is to GitHub Pages, Vercel or Netlify.

## How it gets data

`app.js` reads Sapling's public JSON endpoints (`/api/stats`, `/api/coins`, `/api/coins/{mint}/candles`, `/api/coins/{mint}/trades`). These are undocumented and may change.

If the browser can't reach them (usually CORS), the app shows a saved snapshot from `sample.js` and says so. To fix that, deploy a small CORS proxy and set `PROXY` in `config.js`.

## Not included

- In-app swaps. They need wallet signing and Sapling's executor, so the "Swap on Sapling terminal" button links out.
- Independent liquidity. The coins already trade in Raydium and Meteora pools.

Independent community project, not affiliated with Sapling Technologies, the Zcash Foundation or Electric Coin Co.
