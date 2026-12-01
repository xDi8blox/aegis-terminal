import { Connection } from "@solana/web3.js";
import { PmAmmClient, decodeName, type MarketAccount } from "@pm-amm/sdk";
import { poolValue } from "@pm-amm/sdk/math";
import { PM_AMM } from "../constants";
import { marketState } from "../pm-amm-helpers";
import { parseEventName, prettyName } from "../event-match";
import type { PmMarketDTO } from "../types";

const SERVER_RPC = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
export const AEGIS_BUILDER = process.env.NEXT_PUBLIC_AEGIS_BUILDER || "49qDqyoQum7ZN4UwsYGZDAURmp8kETtTZLQ5U1y1nUzr";

let cache: { at: number; data: PmMarketDTO[] } | null = null;
let inflight: Promise<PmMarketDTO[]> | null = null;
const TTL_MS = 20_000;

function toDTO(pubkey: string, m: MarketAccount, client: PmAmmClient, now: number): PmMarketDTO {
  const s = marketState(m, now);
  const name = prettyName(decodeName(m.name as unknown as number[]).trim());
  const pk = client.marketPda(BigInt(m.marketId.toString()));
  const yesMint = client.yesMint(pk).toBase58();
  const noMint = client.noMint(pk).toBase58();
  const liq = s.lEff > 0 && s.price > 0 && s.price < 1 ? poolValue(s.price, s.lEff) / 1e6 : 0;
  return {
    pubkey,
    marketId: m.marketId.toString(),
    name,
    authority: m.authority.toBase58(),
    startTs: m.startTs.toNumber(),
    endTs: m.endTs.toNumber(),
    resolved: m.resolved,
    winner: s.winner,
    priceYes: s.price,
    lEff: s.lEff,
    liquidity: liq,
    yesMint,
    noMint,
    parsed: parseEventName(name),
    raw: {
      lZero: m.lZero.toString(),
      reserveYes: m.reserveYes.toString(),
      reserveNo: m.reserveNo.toString(),
      lastAccrualTs: m.lastAccrualTs.toNumber(),
      winningSide: m.winningSide,
    },
    seededByAegis: m.authority.toBase58() === AEGIS_BUILDER || name.startsWith("AEGIS"),
  };
}

async function load(): Promise<PmMarketDTO[]> {
  const conn = new Connection(SERVER_RPC, "confirmed");
  const client = PmAmmClient.readOnly(conn, PM_AMM.programId, PM_AMM.usdcMint);
  const all = await client.fetchAllMarkets(PM_AMM.marketAccountSize);
  const now = Math.floor(Date.now() / 1000);
  const out: PmMarketDTO[] = [];
  for (const { publicKey, account } of all) {
    const m = account as MarketAccount;
    if (m.resolved || m.endTs.toNumber() <= now) continue;
    if (!m.collateralMint.equals(PM_AMM.usdcMint)) continue;
    try {
      out.push(toDTO(publicKey.toBase58(), m, client, now));
    } catch {
      // skip undecodable/odd markets
    }
  }
  return out.sort((a, b) => b.liquidity - a.liquidity);
}

/** Active (unresolved, non-expired) devnet pm-AMM markets, cached ~20s to spare the public RPC. */
export async function getActiveMarkets(): Promise<{ markets: PmMarketDTO[]; cachedAt: number }> {
  if (cache && Date.now() - cache.at < TTL_MS) return { markets: cache.data, cachedAt: cache.at };
  if (!inflight) {
    inflight = load()
      .then((data) => {
        cache = { at: Date.now(), data };
        return data;
      })
      .finally(() => {
        inflight = null;
      });
  }
  try {
    const data = await inflight;
    return { markets: data, cachedAt: cache?.at ?? Date.now() };
  } catch (e) {
    if (cache) return { markets: cache.data, cachedAt: cache.at }; // serve stale on RPC hiccups
    throw e;
  }
}
