"use client";
import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { useConnection } from "@solana/wallet-adapter-react";
import type { L2Book, PerpTicker, PmMarketDTO, VelocityAccountDTO } from "@/lib/types";
import { usePoll } from "./usePoll";

export const useTickers = () =>
  usePoll<PerpTicker[]>("/api/velocity/markets", 5_000, (j) => (j as { tickers: PerpTicker[] }).tickers);

export const useL2 = (symbol: string) =>
  usePoll<L2Book>(`/api/velocity/l2?marketName=${symbol}&depth=6`, 5_000, (j) => (j as { book: L2Book }).book);

export const usePmMarkets = () =>
  usePoll<PmMarketDTO[]>("/api/pm/markets", 20_000, (j) => (j as { markets: PmMarketDTO[] }).markets);

export const useVelocityAccount = (pk: PublicKey | null) =>
  usePoll<VelocityAccountDTO>(pk ? `/api/velocity/account?authority=${pk.toBase58()}` : null, 30_000, (j) => (j as { account: VelocityAccountDTO }).account);

export interface OutcomeHolding {
  market: PmMarketDTO;
  side: "yes" | "no";
  amount: number;
  markValue: number;
}

/** YES/NO outcome tokens the wallet holds, matched against live markets (one RPC call). */
export function useOutcomeHoldings(owner: PublicKey | null, markets: PmMarketDTO[] | null, nonce: number) {
  const { connection } = useConnection();
  const [holdings, setHoldings] = useState<OutcomeHolding[]>([]);
  const index = useMemo(() => {
    const m = new Map<string, { market: PmMarketDTO; side: "yes" | "no" }>();
    for (const x of markets ?? []) {
      m.set(x.yesMint, { market: x, side: "yes" });
      m.set(x.noMint, { market: x, side: "no" });
    }
    return m;
  }, [markets]);

  useEffect(() => {
    if (!owner || index.size === 0) return;
    let cancelled = false;
    const run = async () => {
      try {
        const res = await connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID });
        const out: OutcomeHolding[] = [];
        for (const a of res.value) {
          const info = a.account.data.parsed?.info as { mint: string; tokenAmount: { uiAmount: number | null } } | undefined;
          if (!info) continue;
          const hit = index.get(info.mint);
          const amt = Number(info.tokenAmount.uiAmount ?? 0);
          if (!hit || amt <= 0) continue;
          const px = hit.side === "yes" ? hit.market.priceYes : 1 - hit.market.priceYes;
          out.push({ market: hit.market, side: hit.side, amount: amt, markValue: amt * px });
        }
        if (!cancelled) setHoldings(out.sort((a, b) => b.markValue - a.markValue));
      } catch {
        /* rate limited: keep last */
      }
    };
    run();
    const id = setInterval(() => document.visibilityState === "visible" && run(), 25_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [owner, index, connection, nonce]);

  return owner && index.size > 0 ? holdings : [];
}
