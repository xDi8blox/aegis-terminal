import type { BaseAsset } from "./constants";
import type { Comparator, ParsedEvent, PmMarketDTO } from "./types";

const ASSET_ALIASES: Record<string, BaseAsset> = {
  SOL: "SOL",
  SOLANA: "SOL",
  BTC: "BTC",
  BITCOIN: "BTC",
  ETH: "ETH",
  ETHEREUM: "ETH",
};

const ABOVE = new Set([">", ">=", "above", "over", "holds above", "closes above", "close above"]);

/** Human label for terse machine names like BASIS|SOL|above|72|1796504400. */
export function prettyName(name: string): string {
  const b = name.split("|");
  if (b.length >= 5 && b[0].toUpperCase() === "BASIS") {
    const ts = Number(b[4]);
    const when = Number.isFinite(ts) && ts > 1e9 ? new Date(ts * 1000).toISOString().slice(5, 16).replace("T", " ") + " UTC" : "";
    return `${b[1]} ${b[2]} $${b[3]}${when ? ` at ${when}` : ""}`;
  }
  return name;
}

/** Best-effort parse of "price-linked" event names: SOL > $75, BTC>=77600, BASIS|ETH|above|1600|… */
export function parseEventName(name: string): ParsedEvent | null {
  const basis = name.split("|");
  if (basis.length >= 4 && basis[0].toUpperCase() === "BASIS") {
    const asset = ASSET_ALIASES[basis[1].toUpperCase()];
    const cmp = basis[2].toLowerCase();
    const strike = Number(basis[3]);
    if (asset && Number.isFinite(strike) && (cmp === "above" || cmp === "below")) {
      return { asset, comparator: cmp as Comparator, strike };
    }
  }
  const re =
    /\b(SOL|SOLANA|BTC|BITCOIN|ETH|ETHEREUM)\b[^?|]*?(>=|<=|>|<|holds above|closes? above|closes? below|above|below|over|under)\s*\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k\b)?/i;
  const m = name.match(re);
  if (!m) return null;
  // Range / relative markets ("SOL $73-$76", "ETH outperform SOL") are not single-strike events.
  if (/\$?\d[\d,.]*\s*-\s*\$?\d/.test(name) && !/[<>]/.test(name)) return null;
  const asset = ASSET_ALIASES[m[1].toUpperCase()];
  const word = m[2].toLowerCase();
  let strike = Number(m[3].replace(/,/g, ""));
  if (m[4]) strike *= 1000;
  if (!asset || !Number.isFinite(strike) || strike <= 0) return null;
  const comparator: Comparator = ABOVE.has(word) ? "above" : "below";
  return { asset, comparator, strike };
}

/**
 * Which outcome pays when the perp loses?
 * Long loses when price falls → we want the side that pays if P < K.
 */
export function hedgeSideFor(direction: "long" | "short", ev: ParsedEvent): "yes" | "no" {
  const paysWhenLow = ev.comparator === "above" ? "no" : "yes";
  const paysWhenHigh = ev.comparator === "above" ? "yes" : "no";
  return direction === "long" ? paysWhenLow : paysWhenHigh;
}

/** Does the outcome `side` win at expiry price P? */
export function sideWinsAt(side: "yes" | "no", ev: ParsedEvent, price: number): boolean {
  const yes = ev.comparator === "above" ? price > ev.strike : price < ev.strike;
  return side === "yes" ? yes : !yes;
}

export interface ScoredMarket {
  market: PmMarketDTO;
  score: number;
  side: "yes" | "no";
  sidePrice: number;
  reason: string;
}

/**
 * Rank live pm-AMM markets as hedges for a perp.
 * Ideal: same asset, strike sitting between the liquidation price and entry (the
 * zone where the perp bleeds), cheap hedge side, real liquidity, expiry ≥ 1h.
 */
export function rankHedges(
  markets: PmMarketDTO[],
  asset: BaseAsset,
  direction: "long" | "short",
  entry: number,
  liqPrice: number,
  nowSecs: number,
): ScoredMarket[] {
  const out: ScoredMarket[] = [];
  for (const m of markets) {
    if (m.resolved || m.endTs <= nowSecs + 120) continue;
    const ev = m.parsed;
    if (!ev || ev.asset !== asset) continue;
    const side = hedgeSideFor(direction, ev);
    const sidePrice = side === "yes" ? m.priceYes : 1 - m.priceYes;
    if (sidePrice < 0.01 || sidePrice > 0.97) continue;
    const dist = (ev.strike - entry) / entry; // + above entry, - below
    const lossZone = direction === "long" ? -dist : dist; // >0 means strike is inside the loss zone
    const liqDist = Math.abs(liqPrice - entry) / entry;
    // 1.0 when the strike sits just inside the loss zone, decaying beyond the liquidation distance.
    // Sweet spot: strike ~60% of the way from entry to liquidation (cheap, still pays before liq).
    let zone = 0;
    if (lossZone >= 0 && lossZone <= liqDist * 1.05) zone = 1 - Math.abs(lossZone - liqDist * 0.6) / (liqDist * 0.9 + 0.005);
    else if (lossZone < 0) zone = Math.max(0, 0.3 + lossZone * 10);
    else zone = Math.max(0, 0.25 - (lossZone - liqDist) * 5);
    const hours = (m.endTs - nowSecs) / 3600;
    const time = hours < 1 ? 0.2 : hours <= 24 * 10 ? 1 : 0.6;
    const liq = Math.min(1, Math.log10(1 + m.liquidity) / 3);
    const cheap = sidePrice <= 0.4 ? 1 - Math.abs(sidePrice - 0.2) * 1.5 : Math.max(0, 0.7 - sidePrice);
    const score = zone * 0.45 + cheap * 0.25 + liq * 0.15 + time * 0.15;
    const pct = (Math.abs(dist) * 100).toFixed(1);
    const reason =
      lossZone >= 0
        ? `Strike ${pct}% ${direction === "long" ? "below" : "above"} entry, inside the loss zone`
        : `Strike ${pct}% ${direction === "long" ? "above" : "below"} entry (pays early)`;
    out.push({ market: m, score, side, sidePrice, reason });
  }
  return out.sort((a, b) => b.score - a.score);
}
