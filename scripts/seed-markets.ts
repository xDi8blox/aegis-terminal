/**
 * Seed AEGIS hedge markets on the $PREDICT pm-AMM (devnet) from the builder wallet.
 * Strikes are derived from the LIVE Velocity marks; opening odds from a lognormal estimate.
 *
 *   npx tsx scripts/seed-markets.ts            # create markets (needs ~0.05 SOL per market)
 *   npx tsx scripts/seed-markets.ts --dry-run  # print the plan only
 *
 * Wallet: .keys/builder.json (created if missing; devnet only). Funds: pm-AMM faucet
 * gives 1,000 mUSDC; devnet SOL from https://faucet.solana.com if the faucet drip is dry.
 * You (the builder) are each market's authority and must resolve it after expiry:
 *   client.send.resolveMarket(market, "yes" | "no")
 */
import fs from "fs";
import path from "path";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { capitalPhi } from "@pm-amm/sdk/math";
import { PM_AMM, RPC_URL, solscanTx } from "../src/lib/constants";

const DRY = process.argv.includes("--dry-run");
const KEY = path.join(process.cwd(), ".keys/builder.json");
const OUT = path.join(process.cwd(), "seeded-markets.json");
const END = Date.UTC(2026, 11, 8, 21, 0, 0) / 1000; // hackathon close, Dec 8 21:00 UTC
const DEPOSIT = Number(process.env.SEED_DEPOSIT ?? 100); // mUSDC liquidity per market
const SOL_PER_MARKET = 0.05;
const VOL: Record<string, number> = { SOL: 0.75, BTC: 0.45, ETH: 0.6 };

function loadWallet(): Keypair {
  if (fs.existsSync(KEY)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEY, "utf8"))));
  fs.mkdirSync(path.dirname(KEY), { recursive: true });
  const kp = Keypair.generate();
  fs.writeFileSync(KEY, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`created ${KEY} (devnet only)`);
  return kp;
}

const roundTo = (x: number, step: number) => Math.round(x / step) * step;
const stepFor = (p: number) => (p > 10_000 ? 500 : p > 1_000 ? 25 : 1);

/** P(S_T > K) under a driftless lognormal. */
function probAbove(spot: number, strike: number, vol: number, years: number) {
  const s = vol * Math.sqrt(Math.max(years, 1 / 365));
  return capitalPhi((Math.log(spot / strike) - 0.5 * s * s) / s);
}

async function marks(): Promise<Record<string, number>> {
  const r = await fetch("https://data.velocity.exchange/stats/markets");
  const j = (await r.json()) as { markets: { symbol: string; marketType: string; markPrice?: string }[] };
  const out: Record<string, number> = {};
  for (const m of j.markets) if (m.marketType === "perp") out[m.symbol.replace("-PERP", "")] = Number(m.markPrice);
  return out;
}

async function main() {
  const conn = new Connection(process.env.RPC_URL || RPC_URL, "confirmed");
  const kp = loadWallet();
  const now = Math.floor(Date.now() / 1000);
  const years = (END - now) / (365 * 86400);
  const mk = await marks();
  const dateLbl = "Dec 8 21:00 UTC";

  const plan: { name: string; prob: number }[] = [];
  for (const a of ["SOL", "BTC", "ETH"]) {
    const s = mk[a];
    if (!s) continue;
    for (const f of a === "SOL" ? [0.95, 0.9, 1.05] : [0.94, 1.06]) {
      const k = roundTo(s * f, stepFor(s));
      plan.push({ name: `AEGIS: ${a} above $${k.toLocaleString("en-US")} at ${dateLbl}?`, prob: probAbove(s, k, VOL[a], years) });
    }
  }
  plan.push({ name: "AEGIS: Fed cuts rates at the Dec 2026 FOMC?", prob: 0.5 });
  for (const p of plan) if (Buffer.byteLength(p.name) > 64) throw new Error(`name too long: ${p.name}`);

  console.log(`builder ${kp.publicKey.toBase58()}  ·  expiry ${new Date(END * 1000).toISOString()}  ·  ${DEPOSIT} mUSDC each`);
  for (const p of plan) console.log(`  ${(p.prob * 100).toFixed(1).padStart(5)}%  ${p.name}`);
  if (DRY) return;

  const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  const usdc = await conn
    .getTokenAccountBalance(getAssociatedTokenAddressSync(PM_AMM.usdcMint, kp.publicKey))
    .then((b) => Number(b.value.uiAmount ?? 0))
    .catch(() => 0);
  console.log(`balance ${sol.toFixed(4)} SOL · ${usdc} mUSDC`);
  if (usdc < DEPOSIT * plan.length) {
    const r = await fetch(PM_AMM.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
    });
    console.log("faucet:", r.status, await r.text());
  }
  const need = SOL_PER_MARKET * plan.length;
  if ((await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL < need) {
    console.error(
      `\nNot enough devnet SOL: need ~${need.toFixed(2)} SOL for ${plan.length} markets (rent + fees).\n` +
        `The public RPC airdrop is closed and the pm-AMM faucet SOL drip is dry right now.\n` +
        `Fund ${kp.publicKey.toBase58()} at https://faucet.solana.com (or ask the organisers), then re-run.`,
    );
    process.exit(2);
  }

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PM_AMM.programId, PM_AMM.usdcMint);
  const seeded: unknown[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  for (const p of plan) {
    const bps = Math.min(9_900, Math.max(100, Math.round(p.prob * 10_000)));
    try {
      const r = await client.send.createMarket({ name: p.name, durationSecs: END - Math.floor(Date.now() / 1000), initialPriceBps: bps, depositUsdc: DEPOSIT });
      console.log(`✓ ${p.name}\n    market ${r.marketPda} (#${r.marketId})  ${solscanTx(r.signature)}`);
      seeded.push({ ...r, name: p.name, initialPriceBps: bps, endTs: END, app: `${PM_AMM.app}/market/${r.marketId}` });
      fs.writeFileSync(OUT, JSON.stringify(seeded, null, 2));
    } catch (e) {
      console.error(`✗ ${p.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`\nwrote ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
