"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type TxLeg = "velocity" | "pm-amm" | "faucet" | "transfer";
export interface TxRecord {
  sig: string;
  label: string;
  leg: TxLeg;
  ts: number;
  status: "confirmed" | "failed";
  wallet: string;
  note?: string;
}

const KEY = "aegis-txfeed-v1";
interface Ctx {
  txs: TxRecord[];
  push: (t: Omit<TxRecord, "ts">) => void;
  clear: () => void;
}
const TxCtx = createContext<Ctx | null>(null);

export function TxFeedProvider({ children }: { children: ReactNode }) {
  const [txs, setTxs] = useState<TxRecord[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "[]") as TxRecord[];
    } catch {
      return [];
    }
  });
  const push = useCallback((t: Omit<TxRecord, "ts">) => {
    setTxs((prev) => {
      const next = [{ ...t, ts: Date.now() }, ...prev.filter((p) => p.sig !== t.sig)].slice(0, 60);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    localStorage.removeItem(KEY);
    setTxs([]);
  }, []);
  return <TxCtx.Provider value={{ txs, push, clear }}>{children}</TxCtx.Provider>;
}

export function useTxFeed() {
  const c = useContext(TxCtx);
  if (!c) throw new Error("useTxFeed outside provider");
  return c;
}
