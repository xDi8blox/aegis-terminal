import { MAINTENANCE_MARGIN, TAKER_FEE } from "./constants";
import { sideWinsAt } from "./event-match";
import type { ParsedEvent } from "./types";

export interface PerpParams {
  direction: "long" | "short";
  collateral: number; // dUSDT
  leverage: number;
  entry: number;
}

export interface HedgeParams {
  side: "yes" | "no";
  cost: number; // mUSDC spent (incl. fee)
  tokens: number; // outcome tokens received; each pays 1 mUSDC if the side wins
  event: ParsedEvent | null; // null → generic event, not price-linked
}

export function perpMetrics(p: PerpParams) {
  const notional = p.collateral * p.leverage;
  const size = p.entry > 0 ? notional / p.entry : 0;
  const fee = notional * TAKER_FEE;
  // Isolated-margin estimate: liquidation when equity hits maintenance on notional.
  const move = 1 / p.leverage - MAINTENANCE_MARGIN;
  const liq = p.direction === "long" ? p.entry * (1 - move) : p.entry * (1 + move);
  return { notional, size, fee, liq: Math.max(liq, 0), liqDistPct: Math.abs(move) * 100 };
}

/** Perp PnL at expiry price P, floored at -collateral (liquidated). */
export function perpPnl(p: PerpParams, price: number): number {
  const { size, liq } = perpMetrics(p);
  const d = p.direction === "long" ? 1 : -1;
  const liquidated = p.direction === "long" ? price <= liq : price >= liq;
  if (liquidated) return -p.collateral;
  return Math.max(d * size * (price - p.entry), -p.collateral);
}

export function hedgePnl(h: HedgeParams, wins: boolean): number {
  return (wins ? h.tokens : 0) - h.cost;
}

export interface PayoffPoint {
  price: number;
  unhedged: number;
  hedgedYes: number; // perp + hedge if Event resolves YES
  hedgedNo: number; // perp + hedge if Event resolves NO
  hedged: number | null; // price-linked realised curve (event outcome implied by P)
}

export function buildPayoff(p: PerpParams, h: HedgeParams | null, lo: number, hi: number, steps = 121): PayoffPoint[] {
  const pts: PayoffPoint[] = [];
  for (let i = 0; i < steps; i++) {
    const price = lo + ((hi - lo) * i) / (steps - 1);
    const u = perpPnl(p, price);
    if (!h) {
      pts.push({ price, unhedged: u, hedgedYes: u, hedgedNo: u, hedged: u });
      continue;
    }
    const yesWins = h.side === "yes";
    const hedgedYes = u + hedgePnl(h, yesWins);
    const hedgedNo = u + hedgePnl(h, !yesWins);
    const hedged = h.event ? u + hedgePnl(h, sideWinsAt(h.side, h.event, price)) : null;
    pts.push({ price, unhedged: u, hedgedYes, hedgedNo, hedged });
  }
  return pts;
}

/**
 * "Liquidation shield": the price at which the combined book has lost exactly what an
 * unhedged liquidation costs (-collateral). Beyond the unhedged liq price the perp is
 * gone, but a winning hedge refunds (tokens - cost), pushing the loss-equivalent
 * point further away. Returned as an effective price for display.
 */
export function shieldPrice(p: PerpParams, h: HedgeParams | null): number | null {
  if (!h) return null;
  const { size, liq } = perpMetrics(p);
  const net = h.tokens - h.cost; // payout when the hedge wins
  if (net <= 0 || size <= 0) return null;
  // Price at which an un-liquidated perp would have lost (collateral + net).
  const extra = (p.collateral + net) / size;
  const eff = p.direction === "long" ? p.entry - extra : p.entry + extra;
  // If the hedge's strike is beyond liq (doesn't pay in time) the shield doesn't apply.
  if (h.event) {
    const paysAtLiq = sideWinsAt(h.side, h.event, liq);
    if (!paysAtLiq) return null;
  }
  return Math.max(eff, 0);
}

/** Suggest a hedge spend so the winning payout refunds `coverage` of the collateral at risk. */
export function suggestHedgeSpend(collateral: number, sidePrice: number, coverage: number, maxPremiumPct = 0.3): number {
  const p = Math.min(Math.max(sidePrice, 0.02), 0.95);
  // tokens ≈ 0.98·S / p ; net = tokens - S = S(0.98/p - 1) ; want net = coverage·C
  const k = 0.98 / p - 1;
  if (k <= 0) return 0;
  // Premium budget: never auto-spend more than maxPremiumPct of collateral on insurance.
  const s = Math.min((coverage * collateral) / k, collateral * maxPremiumPct);
  return Math.max(1, Math.round(s * 100) / 100);
}

export const fmtUsd = (n: number, d = 2) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;

export const fmtNum = (n: number, d = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export const priceDecimals = (p: number) => (p >= 1000 ? 1 : p >= 10 ? 2 : 4);
