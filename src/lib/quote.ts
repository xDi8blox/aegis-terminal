import { BN } from "@anchor-lang/core";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { quoteSwap, type SwapQuote } from "./pm-amm-helpers";
import type { PmMarketDTO } from "./types";

/** Rebuild the fields `quoteSwap` / `marketState` read, from the server DTO (no RPC). */
export function dtoToMarketAccount(m: PmMarketDTO): MarketAccount {
  return {
    endTs: new BN(m.endTs),
    lZero: new BN(m.raw.lZero),
    reserveYes: new BN(m.raw.reserveYes),
    reserveNo: new BN(m.raw.reserveNo),
    lastAccrualTs: new BN(m.raw.lastAccrualTs),
    winningSide: m.raw.winningSide,
    resolved: m.resolved,
  } as unknown as MarketAccount;
}

export const dirFor = (side: "yes" | "no"): SwapDirection => (side === "yes" ? "usdcToYes" : "usdcToNo");

export function quoteDto(m: PmMarketDTO, side: "yes" | "no", spendUsdc: number): SwapQuote | null {
  if (!(spendUsdc > 0)) return null;
  try {
    return quoteSwap(dtoToMarketAccount(m), dirFor(side), Math.floor(spendUsdc * 1e6));
  } catch {
    return null;
  }
}
