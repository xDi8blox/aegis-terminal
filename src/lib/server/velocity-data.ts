import { PERP_MARKETS, VELOCITY } from "../constants";
import type { L2Book, PerpTicker } from "../types";

type RawMarket = Record<string, unknown> & {
  symbol: string;
  marketIndex: number;
  marketType: string;
};

let tickCache: { at: number; data: PerpTicker[] } | null = null;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export async function getTickers(): Promise<PerpTicker[]> {
  if (tickCache && Date.now() - tickCache.at < 4_000) return tickCache.data;
  const res = await fetch(VELOCITY.statsUrl, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`velocity stats ${res.status}`);
  const body = (await res.json()) as { markets: RawMarket[] };
  const out: PerpTicker[] = [];
  for (const cfg of PERP_MARKETS) {
    const m = body.markets.find((x) => x.marketType === "perp" && x.symbol === cfg.symbol);
    if (!m) continue;
    const fr = (m.fundingRate ?? {}) as { long?: string };
    const lim = (m.limits ?? {}) as { leverage?: { max?: number }; amount?: { min?: number } };
    const hi = (m.priceHigh ?? {}) as { fill?: string; oracle?: string };
    const lo = (m.priceLow ?? {}) as { fill?: string; oracle?: string };
    const oi = (m.openInterest ?? {}) as { long?: string; short?: string };
    const fees = (m.fees ?? {}) as { taker?: number };
    out.push({
      symbol: cfg.symbol,
      base: cfg.base,
      marketIndex: cfg.marketIndex,
      markPrice: num(m.markPrice),
      oraclePrice: num(m.oraclePrice),
      lastPrice: num(m.price),
      change24h: num(m.priceChange24h),
      change24hPct: num(m.priceChange24hPercent),
      high24h: num(hi.oracle) || num(hi.fill),
      low24h: num(lo.oracle) || num(lo.fill),
      fundingLong: num(fr.long),
      funding24h: num(m.fundingRate24h),
      maxLeverage: lim.leverage?.max ?? 20,
      minSize: lim.amount?.min ?? 0,
      quoteVolume: num(m.quoteVolume),
      oiLong: num(oi.long),
      oiShort: Math.abs(num(oi.short)),
      takerFee: fees.taker ?? 0.0002,
    });
  }
  tickCache = { at: Date.now(), data: out };
  return out;
}

export async function getL2(marketName: string, depth: number): Promise<L2Book> {
  const url = `${VELOCITY.dlobUrl}?marketName=${encodeURIComponent(marketName)}&depth=${depth}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`velocity dlob ${res.status}`);
  const b = (await res.json()) as {
    bids: { price: string; size: string }[];
    asks: { price: string; size: string }[];
    marketName: string;
    markPrice: string;
    oracle: number;
    spreadQuote: string;
    slot: number;
    ts: number;
  };
  const lvl = (l: { price: string; size: string }) => ({ price: num(l.price) / 1e6, size: num(l.size) / 1e9 });
  return {
    marketName: b.marketName,
    bids: b.bids.map(lvl),
    asks: b.asks.map(lvl),
    markPrice: num(b.markPrice) / 1e6,
    oracle: num(b.oracle) / 1e6,
    spreadQuote: num(b.spreadQuote) / 1e6,
    slot: b.slot,
    ts: b.ts,
  };
}
