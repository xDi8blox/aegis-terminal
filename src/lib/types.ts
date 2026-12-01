import type { BaseAsset, PerpSymbol } from "./constants";

export interface PerpTicker {
  symbol: PerpSymbol;
  base: BaseAsset;
  marketIndex: number;
  markPrice: number;
  oraclePrice: number;
  lastPrice: number;
  change24h: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  /** Hourly funding rate for longs, as a fraction (e.g. -0.00125). */
  fundingLong: number;
  funding24h: number;
  maxLeverage: number;
  minSize: number;
  quoteVolume: number;
  oiLong: number;
  oiShort: number;
  takerFee: number;
}

export interface L2Level {
  price: number;
  size: number;
}

export interface L2Book {
  marketName: string;
  bids: L2Level[];
  asks: L2Level[];
  markPrice: number;
  oracle: number;
  spreadQuote: number;
  slot: number;
  ts: number;
}

export type Comparator = "above" | "below";

export interface ParsedEvent {
  asset: BaseAsset;
  comparator: Comparator;
  strike: number;
}

/** A pm-AMM market as served by /api/pm/markets (already decoded, rescaled to now). */
export interface PmMarketDTO {
  pubkey: string;
  marketId: string;
  name: string;
  authority: string;
  startTs: number;
  endTs: number;
  resolved: boolean;
  winner: "yes" | "no" | null;
  priceYes: number;
  lEff: number;
  /** Pool value in mUSDC (V(P) = L_eff·φ(Φ⁻¹(P)) / 1e6). */
  liquidity: number;
  yesMint: string;
  noMint: string;
  parsed: ParsedEvent | null;
  raw: {
    lZero: string;
    reserveYes: string;
    reserveNo: string;
    lastAccrualTs: number;
    winningSide: number;
  };
  seededByAegis: boolean;
}

export interface VelocityPositionDTO {
  marketIndex: number;
  symbol: string;
  baseAmount: number;
  direction: "long" | "short";
  quoteEntry: number;
  entryPrice: number;
  openOrders: number;
}

export interface VelocityAccountDTO {
  authority: string;
  exists: boolean;
  userAccount?: string;
  dUsdtWallet: number;
  sol: number;
  collateral?: number;
  freeCollateral?: number;
  health?: number;
  leverage?: number;
  positions: VelocityPositionDTO[];
  openOrders: { marketIndex: number; direction: string; baseAmount: number; price: number; orderId: number }[];
  oracleStale: boolean;
  oracleNote?: string;
  error?: string;
}
