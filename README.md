# AEGIS — Event-Hedged Perps Terminal

**Live demo:** [https://aegis-terminal-puce.vercel.app](https://aegis-terminal-puce.vercel.app)

**Trade a Solana perp and insure it against the event that would liquidate you, in one flow.**
AEGIS pairs a **Velocity** perpetual (SOL / BTC / ETH-PERP) with an outcome-token hedge on the
**$PREDICT pm-AMM**, and shows the combined payoff before you sign anything.

Built for the Solana *Perps and Prediction Markets* hackathon (main track + `$PREDICT` Spark bounty).

---

## The problem

Leveraged traders get wicked out around binary catalysts: CPI, FOMC, ETF rulings, unlocks, "will SOL hold $69 by Friday?".
The usual tools are bad fits:

- **Stops** fire on the wick and lock in the loss.
- **Lower leverage** gives up capital efficiency the whole time, to protect against one moment.
- **Options** on SOL majors are thin on-chain, and nothing covers non-price events (a Fed cut, a listing).

A prediction-market outcome token pays exactly when a named event happens. Buy the side that pays
**when your perp is bleeding**, and the payout refunds part of the loss. The tail gets cut, and the
cost is a known premium.

## What AEGIS does

| Panel | What you see |
|---|---|
| **Market strip** | Live Velocity marks, 24h change, hourly funding, OI for SOL/BTC/ETH-PERP (public Data API) |
| **Perp ticket** | Long/short, dUSDT collateral, 1–20x leverage, entry, notional, size, fee, estimated liquidation price, live L2 book |
| **Payoff engine** | Unhedged vs. event-hedged PnL across expiry prices. Lines for **Event = YES**, **Event = NO**, and the price-linked realised curve. Marks the unhedged liquidation, the strike, and the **Liquidation Shield**. Worst-case and per-outcome breakdown |
| **Event hedge picker** | Every live devnet pm-AMM market, ranked against your exact position (asset, strike vs. entry/liq, hedge price, liquidity, expiry). Auto-picks the paying side, auto-sizes the hedge to a payout target, and quotes it exactly (2% fee included) |
| **One-click orchestration** | `Step 1/2: Velocity perp (dUSDT)` then `Step 2/2: pm-AMM hedge (mUSDC)`. Either leg can also run on its own |
| **Combined book** | Tracked hedged positions with live perp uPnL, hedge mark-to-market, and net PnL if the hedge wins or loses. On-chain Velocity account, YES/NO token holdings read from chain, and a tx feed with Solscan links |
| **Judge mode** | One-tap burner wallet in `localStorage`, auto-funded with **1,000 mUSDC** (pm-AMM faucet) **and 0.015 devnet SOL** (`POST /api/drip`) so a real on-chain swap can run immediately — no external faucet step. Wallet Standard (Phantom / Solflare / Backpack) also works |

### The Liquidation Shield, precisely

Take a long that liquidates at `L`. A hedge that pays `T` tokens for cost `S` (it pays when price < strike `K`, with `L < K < entry`)
adds `T − S` to the book exactly where the perp is dying. AEGIS reports the price at which the **combined** book has lost
as much as an unhedged liquidation (`−collateral`). That is the *loss-equivalent* buffer the hedge buys. The perp itself
still liquidates at `L`, and the UI says so. The extra buffer is funded by the outcome tokens, not by the margin engine.

## Why Solana

- **Two legs, two programs, one wallet, about a second.** Both legs confirm fast enough that a sequential two-tx flow feels like a single action.
- **Fees in fractions of a cent** make small, frequent hedges (5–50 USDC) practical. On most chains gas would eat the premium.
- **Composable state.** One browser reads Velocity accounts, pm-AMM pools and SPL balances with plain RPC. No bridge, no indexer.

## Why the `$PREDICT` pm-AMM (vs. order books, LMSR, CPAMM)

- **Order books** for long-tail events ("SOL > $69 by Dec 8 21:00 UTC") sit empty. A hedger needs a price **now**, for any size.
- **LMSR** needs a subsidy and has fixed liquidity that gets thin or wasteful as expiry nears.
- **CPAMM (x·y=k)** misprices binaries: LPs get arbitraged hardest right before resolution.
- **pm-AMM (Paradigm, 2024)** prices on a Gaussian-score curve with time-decaying liquidity `L_eff = L₀·√(T−t)`, so LVR stays uniform.
  Every market has a quote from t=0, which a hedging flow needs. AEGIS uses the official helpers for **exact, fee-aware
  quotes** (`quoteSwap`, with reserves rescaled to `now`) and a 1% `minOutput`.

## Honest architecture notes

- **Two sequential transactions, not atomic.** Velocity (collateral **dUSDT**) and pm-AMM (collateral **mUSDC**) are separate programs
  with separate devnet collateral. AEGIS sends the perp tx first, then the hedge tx, from the same wallet. If leg 1 fails, leg 2 can
  still hedge a *paper* perp tracked at the live Velocity mark. The book labels each position `Velocity devnet order` or `paper`.
- **Velocity devnet oracle is stale.** As of Dec 1, 2026 the devnet Pyth-Lazer oracle accounts are about 9.9M slots (~45 days) behind.
  The program accepts the onboarding tx (faucet mint, user init, deposit; verified in simulation) and the order tx, but the vAMM refuses
  fills (`AMM cannot fill order: oracle not valid`), so orders rest. AEGIS detects this, shows it in the UI, and uses the **live Velocity
  mainnet mark** (public Data API) for all payoff math.
- **Velocity SDK runs server-side only.** `@velocity-exchange/sdk` is Node-only (litesvm, gRPC). API routes build **unsigned**
  transactions (`/api/velocity/build`) and simulate them. The browser signs with the burner or wallet adapter and sends them itself.
  The server never sees a key.
- **pm-AMM resolution is centralized.** The market creator resolves after `endTs` (`send.resolveMarket`). There is no oracle yet. AEGIS
  says this next to every hedge. A Pyth-settled resolver is the obvious next step.
- **Liquidation price is an isolated-margin estimate** (3% maintenance). Velocity accounts are cross-margined.

```
browser (Next.js client)                          Next.js API routes (Node)
├─ Wallet Standard adapter / burner keypair      ├─ /api/velocity/markets  → data.velocity.exchange/stats/markets
├─ @pm-amm/sdk  → quoteSwap + send.swap ───────► devnet   ├─ /api/velocity/l2 → dlob.velocity.exchange/l2
├─ signs Velocity txs built by the server        ├─ /api/velocity/account  → VelocityClient (devnet) user/positions
└─ payoff engine (pure TS)                       ├─ /api/velocity/build    → unsigned tx + simulation
                                                  ├─ /api/pm/markets        → fetchAllMarkets(443), active only, 20s cache
                                                  └─ /api/drip              → 0.015 devnet SOL to a judge wallet
```

## Devnet constants

| | |
|---|---|
| Velocity program | `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` (SOL-PERP 0, BTC-PERP 1, ETH-PERP 2) |
| Velocity collateral | dUSDT `GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6` (faucet program `V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB`) |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| pm-AMM collateral | mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |
| pm-AMM faucet | `POST https://pm-amm-devnet.vercel.app/api/faucet` (1,000 mUSDC / wallet / hour) |

## Live Devnet Proof

Eight AEGIS pm-AMM markets were seeded on Solana devnet (collateral **mUSDC**). They expire **Tue Dec 8, 2026 at 10:00 PM WAT** (21:00 UTC), in time for the hackathon cutoff. Source of truth: [`seeded-markets.json`](./seeded-markets.json).

| Market | Implied YES | Create tx | Live market |
|---|---:|---|---|
| SOL above $70 | 64.88% | [Solscan](https://solscan.io/tx/5y5YRs6RCkaFMTVLFg4v5nsFgbm5FuJCLVZT5euz3V6Y3azTjTZVwHHtqAz4qNeFUAaFcX1Lj3CTDR8qvUWuP2bf?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/193935209931349) |
| SOL above $66 | 82.61% | [Solscan](https://solscan.io/tx/2ZNQ8twEn8pQzU3ngYpi986DpCGrfktkYsrL7NwxrCr1bJgvFd6t9334gED8DVfHrTRvmY1eo13sSnEtW6h1CTgM?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/264963851102712) |
| SOL above $77 | 30.16% | [Solscan](https://solscan.io/tx/5EC36MjzbCjZbjWSCyvwRpJddjRYBYe5YcwEt2SMeCzv7GdH9NJ9Ncn7vxAr6oRMByhgiBYQ1NuvN7pGgeEqaVcg?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/33409528369720) |
| BTC above $57,000 | 83.96% | [Solscan](https://solscan.io/tx/4tM49Sr5DfoN9GPtGqxDuoKS5LvF4xCM4pAroCvbjZx5oCSbtyUB6wZuwPc2mXzho4HBrta7AxqNvfpqZckKzvgM?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/267564868424317) |
| BTC above $64,500 | 16.93% | [Solscan](https://solscan.io/tx/4j3PiXRP8BgQKY27FuMxbjw9nZm46kFpjK4UZDFhtMjjwKBffd6kiszJLETriHyEwubVwpzY9KQEGfTLHRx1Br6Q?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/45294205110306) |
| ETH above $1,600 | 75.02% | [Solscan](https://solscan.io/tx/3ezpsi2SmiJG6K4UkoK9qVM3qsQQsqLZZ2Jr4wkif7XExU5Scz8MeQRaWEhkY4WojAa87bQrbC3TkkcYc2nNn8pn?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/140230372845024) |
| ETH above $1,800 | 23.63% | [Solscan](https://solscan.io/tx/61aRXBY4imrd93cnnywmby5kFLFKF3yf7C6cxUFBkTEg8xcvGTbmxnXu94J5mxFtik5DMq4kJ5GYhz31zH53HZkq?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/145674522844931) |
| Fed cuts rates at the Dec 2026 FOMC | 50.00% | [Solscan](https://solscan.io/tx/4SoYeDFp9V62m6tXmKD8q3gWEn79FNGGbaBV686uEEHWrY5JWbAavN7gxepfM7wXJHEg1nFTFTrxQP3PXCLxyDaC?cluster=devnet) | [pm-AMM](https://pm-amm-devnet.vercel.app/market/125967975781440) |

Confirmed live pm-AMM test swaps on **SOL above $70**:

- 5 mUSDC → YES — [Solscan](https://solscan.io/tx/b26zdk8JEVcjs7XQzu2Bo173aHD66DC4i87eW85ysnUzs8FtWUhobmguusZrUEV8PKRrtUe98VsGZWJR7ATgYfz?cluster=devnet)
- 5 mUSDC → NO — [Solscan](https://solscan.io/tx/3TJvSyKvqYJkoV3wVMwQapESCMqDiL7PBhNrS3CBuegaDqaAdjkADnYBLzifQx5dZd6uCpviVzKPG87atewBLsuc?cluster=devnet)

## Local setup

```bash
npm install
cp .env.example .env.local        # optional: put your OrbitFlare devnet RPC in NEXT_PUBLIC_RPC_URL
npm run dev                       # http://localhost:3000
# production
npm run build && npm start
```

Scripts:

```bash
npm run verify:onchain   # simulates a real pm-AMM swap (exact quote + minOut) and the Velocity onboarding tx on devnet
npm run seed:dry         # prints the AEGIS markets that would be created (strikes from live Velocity marks)
npm run seed:markets     # creates them from .keys/builder.json (needs ~0.05 devnet SOL per market)
```

### Devnet SOL

Every on-chain action needs about 0.01–0.02 devnet SOL for fees and rent. The public RPC airdrop is closed (HTTP 410), and the
pm-AMM faucet only drips SOL while its reserve allows. **Judge mode does not need an external faucet:** activating or clicking
Faucet calls `POST /api/drip` alongside the pm-AMM mUSDC faucet and transfers 0.015 SOL from the AEGIS dripper (skipped if the
wallet already has ≥ 0.01 SOL; 1 drip / wallet / hour, 15 drips per process, dripper must hold ≥ 0.05 SOL). Fallback: fund a
wallet at <https://faucet.solana.com>, or top up the burner from a connected Phantom wallet.

## Deploy

Vercel works as-is (Node runtime for API routes). Set `NEXT_PUBLIC_RPC_URL` (and optionally `RPC_URL`) to a dedicated devnet RPC.
The public endpoint rate-limits hard during judging.

For the zero-friction burner drip on Vercel, also set `DRIP_KEYPAIR_JSON` to the dripper's 64-byte secret-key JSON array
(devnet only; `.keys/` is gitignored and will not be on the host). Keep a small reserve of devnet SOL on that key
(~0.05 SOL minimum, 0.015 SOL per judge).
