# Sapling Community DEX

A static, no-build trading terminal for coins launched on [Sapling](https://sapling.cash), the Zcash-native launchpad, with Jupiter-routed swaps on Solana. Vanilla JS, HTML and CSS; deploys as-is to GitHub Pages, Vercel, Netlify or Cloudflare Pages.

## Run it

    python3 -m http.server 8000

## Pages

| Route | What it does |
| --- | --- |
| `#/trade/<mint>` | Terminal: coin list, candlestick chart (Lightweight Charts), trades, pools, top holders, swap panel |
| `#/token/<mint>` | Full token page: stats, FDV, liquidity, graduation progress, links, alerts, share |
| `#/explore` | Trending, gainers, losers, volume, market cap, new launches, near-graduation, recently graduated, most active |
| `#/markets` | Sortable table with filters (stage, market cap, volume, liquidity, holders, age, holder fee) and compare selection |
| `#/trending`, `#/new` | Ranked views; New has launches / approaching graduation / graduated |
| `#/portfolio` | Wallet SOL and token balances priced by Jupiter (DexScreener fallback), allocation chart, recent transactions |
| `#/watchlist` | Starred coins and market-cap alerts (stored in `localStorage`) |
| `#/analytics`, `#/liquidity` | Market snapshot charts, pool table, and an honest data-coverage list |
| `#/transactions` | On-chain wallet history with balance-change details, plus swaps submitted from this app |
| `#/compare/<m1>,<m2>` | Side-by-side metrics and a rebased performance chart |
| `#/settings` | Slippage and priority-fee defaults, local data controls |
| `#/rips`, `#/rips/collection`, `#/rips/battles`, `#/rips/flywheel`, `#/rips/history` | Sapling Rips: a demo-only collectible pack-opening game funded through $RIPS (see below) |

Old `#<mint>` deep links still open the token page.

## Data sources

- **Sapling API** (via the worker): coins, stats, candles, trades. Undocumented and may change. The app shows a saved snapshot, clearly labelled, if it can't be reached.
- **Jupiter** (`lite-api`, keyless): quotes, swap transactions, token prices.
- **DexScreener** (worker `/ds` route, direct as fallback): liquidity, pools, 24h change, buy/sell counts.
- **Solana RPC** (via the worker): balances, holdings, history, simulation, confirmation tracking.

Nothing is fabricated. Where a source has no data the UI shows a dash or says so. Known gaps: no historical market-wide series, no per-token profit and loss, alerts only fire while the page is open. Timeframes above 1m are built from 1m candles when Sapling doesn't serve them natively, and the chart says so. Volume bars appear only if the candle data includes volume.

## Trading

Sapling's own launchpad / bonding-curve trading stays on Sapling's terminal. This app only routes through Jupiter, and when Jupiter has no route it says so and links to Sapling's terminal. It never creates its own pool.

Swap flow: quote (auto-refreshes every 15s) → review modal (minimum received, price impact, route, fees, simulation result) → wallet approval → submitted → **confirmed on-chain**. Success is only reported after the signature reaches `confirmed`; failures, expiry and "still unconfirmed" are reported separately. Inputs are validated (balances, slippage 0.01–50%, price impact over 5% needs an explicit acknowledgement, 50%+ is blocked), double-submits are blocked, and stale quotes are refreshed before a transaction is built.

## Worker (required for live data and wallet features)

    npx wrangler deploy worker/cors-proxy.js --name sapling-dex-proxy --compatibility-date 2026-01-01

Then set `API` and `RPC` in `config.js`. **Redeploy the worker after updating this repo:** wallet history, simulation, holders, `/ds` and the RPC provider fallback need the new version.

The worker is not an open relay: fixed paths and query parameters for Sapling and DexScreener, an RPC method allowlist with parameter validation, request size and time limits, and a per-isolate rate limit. Optional settings:

- `RPC_URL` (secret): your own RPC endpoint (Helius, Triton...). Tried first; public RPCs are only fallbacks. Set it with `npx wrangler secret put RPC_URL --name sapling-dex-proxy` or in the Cloudflare dashboard under the Worker's Variables and Secrets. It must live on the worker, never in this frontend or in a static host's public env.
- `ALLOWED_ORIGINS`: comma-separated site origins allowed to call it. Set this in production.

Also add a Cloudflare Rate Limiting rule; the in-worker limiter is best-effort.

## Swap panel and layout

- Glass swap card with animated Buy/Sell tabs, token chips (Solana, Zcash and coin logos; coin logos come only from Sapling or DexScreener metadata with initials as fallback), balances, 25/50/75/MAX shortcuts, a direction button, USD values from the live SOL price and the coin's market price when known, and an expandable details section (rate, estimated output, minimum received, slippage, price impact, network fee, route, quote countdown). A platform fee row appears only if a quote reports one. Nothing is estimated beyond what Jupiter's quote returns.
- Swap settings (slippage presets and custom value, priority fee, direct routes, simulate first) open as a sheet inside the card. The token selector searches Sapling coins by name, ticker or pasted mint and shows recents, balances and prices. Pay-with-ZEC is a first-class payment method next to SOL.
- The main button follows real state: connect, enter amount, insufficient balance, fetching quote, review, confirm in wallet, pending, successful (only after on-chain confirmation) and failed.
- Hamburger: on screens 1100px and wider it collapses and reopens the sidebar (remembered); below that it opens a drawer with a backdrop (Escape or tap outside closes it).
- DexScreener lookups are cached per coin for 3 minutes, sent 30 at a time and 2 at a time, and pause for a minute after a 429. The worker caches answers and serves the last good copy if DexScreener throttles (redeploy the worker to get this).

## Pay with ZEC (Zodl)

On the Buy panel, **Pay with ZEC (Zodl)** swaps ZEC to SOL through NEAR Intents (1Click) and delivers the SOL to the connected Solana wallet. The Jupiter buy then continues from that SOL. Flow: enter ZEC amount and a transparent refund address, then send exactly that amount to the one-time deposit address (QR is a `zcash:` payment URI Zodl can scan). The app polls the swap until the SOL arrives.

- **Auto-buy:** tick the box in the ZEC dialog and, when the SOL arrives, the app builds the Jupiter buy and asks your wallet to approve it (a wallet always needs your approval; nothing is spent without it). It skips the buy and tells you why if price impact is 5% or more, the coin has no route, or the wallet isn't connected. An order from a previous session never spends on its own: it waits for **Approve buy**.
- **Progress is saved:** every order is stored in the browser and tracked in the background. Closing the dialog, switching pages or reloading keeps it. Follow it in the **Activity** pill (bottom right, above the tab bar on phones) and under Transactions → ZEC orders. Swaps submitted from the app that never reported back are re-checked on the next visit.
- Needs the updated worker (`POST /oneclick/quote`, `GET /oneclick/status`). The worker fixes assets (ZEC to SOL), slippage and deadline itself and validates every field.
- Optional worker secret `ONECLICK_JWT` (1Click API token) for lower fees. Keep it in the worker only.
- The deposit address is transparent, so the ZEC payment is public on the Zcash chain. The app checks that the returned quote matches the requested amount, recipient and assets before showing an address.

## Helius / private RPC on Vercel

The app calls `/api/rpc` (a Vercel serverless function in `api/rpc.js`) first and falls back to the Cloudflare worker. To use your Helius key without exposing it:

1. Vercel project -> Settings -> Environment Variables -> add `HELIUS_RPC_URL` with your full Helius URL (including the api-key). Do **not** prefix it with `NEXT_PUBLIC_` and never put it in `config.js`.
2. Optional: `ALLOWED_ORIGINS` with your site origin(s), comma-separated.
3. Redeploy. The function only forwards an allowlist of methods with validated parameters.

## Security notes

- Non-custodial: Jupiter builds transactions, the wallet signs and sends them. No keys or seed phrases are handled or stored.
- A Content-Security-Policy limits scripts to this site and jsDelivr. CDN scripts are pinned to exact versions with Subresource Integrity hashes (update version and hash together).
- All remote text is escaped; external links must be `https:` and open with `noopener noreferrer`.
- Don't put paid API keys in this frontend. Use a keyed RPC only through the worker's `RPC_URL` secret.

## Not included

- Independent liquidity pools. Coins trade in Raydium, Meteora and other pools.
- Zcash (shielded) wallets. This is Solana-side trading only.

Independent community project, not affiliated with Sapling Technologies, the Zcash Foundation or Electric Coin Co. Use at your own risk: these are small, volatile coins.

## Sapling Rips (demo only)

`rips.js` (lazy-loaded) and `rips.css` add a trading-card style pack-opening game built around our own coin, **$RIPS**. **Everything is simulated**: pretend SOL, pretend swaps, no wallet connection, no signatures and no on-chain transactions. The only network reads are public prices (SOL, $RIPS once it has a mint, and the pulled coins) through the app's existing Jupiter price helper; the module never imports or calls the wallet or RPC code. It also reads the coin list the app already loaded (names, tickers, mints, logos) and falls back to original sample coins when that list is small.

### Battles (demo only)

`battles.js` (lazy-loaded from the Battles tab) adds 1v1 pack battles against a test bot. Same rules as the rest of Rips: simulated SOL, no wallet, no transactions.

1. Both players buy the same pack (1, 3 or 5 rounds). Both entries swap SOL to $RIPS and go to the House.
2. Every card from both sides is valued, then sold. **The winner is paid 90% of all the value pulled; the House keeps 10%.** Expected value of a pack is its price, so a player's expected return is about -10% and the House edge is about 10%.
3. **Classic** (highest total wins) or **Underdog** (lowest total wins). Equal totals go to up to 3 free sudden-death packs, then a draw refunds both entries.
4. **Fair play**: each pack is drawn from `sha256(serverSeed:clientSeed:nonce:side:round)` with the server-seed hash committed first. "Verify" on any past battle re-derives every card. In this demo the seeds are made in the browser, so it shows the scheme; real entries need the House to publish the commit before a player joins.
5. **Test bots** use the identical odds and code path as the player; their personas are cosmetic. The **Test lab** runs 200 or 1,000 instant battles (nothing saved) to check win rate, House edge and payouts.
6. A **House ledger** tracks entries in, payouts out and $RIPS sent. Player-vs-player needs a server to match people and hold entries, so it is shown as "soon".

Battle card values are more top-heavy than normal pulls (see `VW` in `battles.js`), normalised so one card is worth price / cards on average. State is saved in the same `dex.rips` key (`battles`, `bstat`, `house`).

### $RIPS pack economy

Every pack runs the same flow, shown live while it opens, on the Packs page and in the receipt after each pull:

1. **Pay SOL** for the pack (valued at the live SOL price).
2. **Swap SOL to $RIPS** in that same transaction, at the $RIPS price.
3. **Deposit the $RIPS into the Pool House**, the pool that funds the cards.
4. **Pool House buys each card's coin with $RIPS** at that coin's live USD price, so each card records the coin units it received.

Selling runs it backwards: each held coin is sold for $RIPS, and the $RIPS is swapped back to SOL, all at the latest prices.

- **Price wiring**: `config.js` has `RIPS_MINT` (empty until launch) and `RIPS_SIM_USD`. While `RIPS_MINT` is empty, $RIPS uses `RIPS_SIM_USD` as a clearly labelled simulated price. Set `RIPS_MINT` to the real mint at launch and the page reads the live $RIPS price from Jupiter instead. SOL and the coin prices are read when a pack is opened (the open is cancelled, with nothing spent, if the SOL price can't be read).
- **Card accounting**: the pack price is still split across the cards by rarity weight (integer micro-SOL, exact). Each card's share is converted SOL -> USD -> $RIPS -> coin units and stored (`usd`, `rips`, `qty`, `px`), and each pull stores the SOL and $RIPS prices it used plus a simulated signature. Older saves without these fields keep working and are valued at their allocation.
- **Pool House stats** (this browser only): $RIPS bought by packs, $RIPS spent on coins, $RIPS sold back to SOL, and swaps simulated.
- **Not modeled**: swap fees, slippage, price impact, and any real liquidity route between $RIPS and the coins.

- **Packs**: Seed (0.02), Grove (0.05) and Golden Orchard (0.1) demo SOL, with 4, 5 and 6 cards. Per-card rarity odds are defined in `PACKS` in `rips.js` and displayed before opening.
- **Randomness**: weighted picks use `crypto.getRandomValues`. A pull is generated once, the demo balance is charged and the result is saved before the animation starts, so rerenders, reloads and repeated clicks can't change or duplicate it. Tokens are unique inside a pack, and the pack price is split across the cards by rarity weight so allocations always sum to exactly the price (accounting is done in integer micro-SOL).
- **EV and contents**: each pack shows a simulated EV (always 1.00x at pull time, because the whole price is allocated across the cards) and a "See cards inside" view with a sample card per rarity, odds, expected cards per pack, average allocation and every token that can appear. Each card opens by tearing a foil sleeve (a glowing crack runs across, the flap peels back, foil shards fly) before it flips, and Rare/Epic/Legendary pulls get a light pillar, shockwaves, a spinning emblem and (Epic and up) a letterbox, with Legendary adding a lens flare and gold glow.
- **Cards**: five rarities (Common to Legendary) with distinct frames, finishes and artwork. Traits (momentum, volume, market class, ecosystem, finish, edition) are random collectible attributes, not market data. Logos come from Sapling's coin metadata; missing or broken logos fall back to a generated mascot.
- **Pages**: Packs, My Collection (filter, search, sort, duplicate grouping, legendary vault, card details) and Pack history (reopen any past pull). Sharing draws a PNG in the browser; nothing is uploaded.
- **Sell all (simulated)**: My Collection has a Sell all button that refreshes prices, then opens a confirmation listing every held token position with its estimated demo value, the $RIPS leg (coins -> $RIPS -> SOL) and the total. Value = coin units received x the coin's latest price / the latest SOL price, capped at 5x the allocation; cards with no coin price (sample coins, older saves) use the allocation. No wallet or swap code runs and no real SOL moves. 
- **Artwork** (`/rips`): transparent pack photos (`packs/`), five rarity frames with a cut-out medallion hole and a card back (`frames/`), light effects used with `mix-blend-mode: screen` (`fx/`), and short charge-up / tear-open clips per pack (`video/`, silent, ~2.4 MB total). The opening plays the pack's charge clip, then its tear clip, and reveals the cards at the burst. If a video can't play, or reduced motion is on, it falls back to a CSS shake-and-flash; missing images fall back to the generated SVG art.
- **Look**: uses the DEX's navy glass surfaces and Sapling green accents; cards, packs and the opening sequence carry the collectible styling.
- **Storage**: `localStorage` key `dex.rips`. "Reset demo" clears it and restores the 1 SOL starting balance.
- **Sound**: synthesized with WebAudio (no audio files), with a mute toggle. `uisound.js` adds a sharp click sound (one of three, picked at random) to every button app-wide; it can be switched off in Settings or with the Rips sound toggle. Animations respect `prefers-reduced-motion`.

### $RIPS flywheel (planned, not live)

`flywheel.js` (lazy-loaded from the Flywheel tab) explains the launch plan and estimates the fee flow. It moves no money.

- **Launch**: a Raydium LaunchLab coin on sapling.cash, paired with ZEC. The House takes `RIPS_HOUSE_SUPPLY_PCT` of supply as the first buy.
- **Fees per trade**: Sapling's 2% (0.5% each: $SAPLING burn, $SAPLING/ZEC pool, Sapling flywheel, treasury) plus `RIPS_CREATOR_PCT`, set to holder rewards in ZEC.
- **Buybacks**: `RIPS_BUYBACK_PCT` of the House's 10% battle cut buys and burns $RIPS. Nothing automates this yet.
- **Volume, not buy pressure**: each rip is a $RIPS buy followed by a Pool House sell.
- Sapling's fees and rules can change; check [How it works](https://sapling.cash/how-it-works) before launch.
