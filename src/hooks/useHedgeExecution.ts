"use client";
import { useState } from "react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { mapAnchorError } from "@pm-amm/sdk";
import { useAegisWallet } from "@/components/wallet/AegisWallet";
import { useTxFeed } from "@/components/wallet/TxFeed";
import { minOutput, quoteSwap } from "@/lib/pm-amm-helpers";
import { dirFor } from "@/lib/quote";
import { fmtNum, perpMetrics } from "@/lib/payoff";
import type { PerpTicker, PmMarketDTO, VelocityAccountDTO } from "@/lib/types";
import type { PerpDraft, HedgeDraft } from "@/lib/drafts";
import { short } from "@/lib/format";

export type StepState = "idle" | "running" | "done" | "failed" | "skipped";
export interface Step {
  state: StepState;
  detail?: string;
  sigs: { sig: string; label: string }[];
  note?: string;
}

export interface TrackedPosition {
  id: string;
  wallet: string;
  symbol: string;
  base: string;
  marketIndex: number;
  direction: "long" | "short";
  collateral: number;
  leverage: number;
  entry: number;
  ts: number;
  perpSource: "velocity-order" | "paper";
  perpSig?: string;
  hedge?: { market: string; name: string; side: "yes" | "no"; cost: number; tokens: number; sig: string };
}

const errMsg = (e: unknown) => {
  const mapped = mapAnchorError(e);
  if (mapped) return `${mapped.name} (${mapped.code})${mapped.msg ? `: ${mapped.msg}` : ""}`;
  const logs = (e as { logs?: string[]; transactionLogs?: string[] })?.logs ?? (e as { transactionLogs?: string[] })?.transactionLogs ?? [];
  const m = `${e instanceof Error ? e.message : String(e)} ${logs.join(" ")}`;
  if (/insufficient lamports|insufficient funds for rent|0x1\b|Attempt to debit an account but found no record/i.test(m))
    return "Not enough devnet SOL for fees/rent: fund the wallet (faucet.solana.com) and retry.";
  return m.split("\n")[0].slice(0, 220);
};

/** Two-leg orchestration (Velocity perp → pm-AMM swap). Logic unchanged from the MVP; UI-agnostic. */
export function useHedgeExecution({
  ticker,
  perp,
  hedge,
  market,
  velocity,
  onVelocityRefresh,
  onExecuted,
}: {
  ticker: PerpTicker | null;
  perp: PerpDraft;
  hedge: HedgeDraft;
  market: PmMarketDTO | null;
  velocity: VelocityAccountDTO | null;
  onVelocityRefresh: () => void;
  onExecuted: (p: TrackedPosition) => void;
}) {
  const w = useAegisWallet();
  const feed = useTxFeed();
  const [s1, setS1] = useState<Step>({ state: "idle", sigs: [] });
  const [s2, setS2] = useState<Step>({ state: "idle", sigs: [] });
  const [busy, setBusy] = useState(false);

  const entry = ticker?.markPrice ?? 0;
  const m = perpMetrics({ ...perp, entry });
  const step = ticker ? Math.max(ticker.minSize, ticker.base === "BTC" ? 0.0001 : ticker.base === "ETH" ? 0.001 : 0.01) : 0.01;
  const baseAmount = Math.max(step, Math.floor(m.size / step) * step);
  const wallet = w.publicKey?.toBase58() ?? "";

  async function sendBuilt(body: Record<string, unknown>): Promise<{ sig: string; label: string; note?: string }> {
    const res = await fetch("/api/velocity/build", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, authority: wallet }),
    });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error ?? "build failed");
    const sim = j.simulation as { ok: boolean; err: string | null; note?: string; logs: string[] };
    if (!sim.ok) {
      const hint = sim.err?.includes("InvalidAccountForFee") || sim.err?.includes("AccountNotFound") ? "wallet has no devnet SOL for fees" : sim.err;
      throw new Error(`Velocity preflight failed: ${hint}${sim.logs.length ? ` · ${sim.logs.filter((l) => /Error|error|failed/.test(l)).slice(-1)[0] ?? ""}` : ""}`);
    }
    const tx = Transaction.from(Buffer.from(j.tx as string, "base64"));
    const sig = await w.signAndSend(tx);
    feed.push({ sig, label: j.label, leg: "velocity", status: "confirmed", wallet, note: sim.note ?? j.oracleNote });
    return { sig, label: j.label, note: sim.note ?? (j.oracleStale ? j.oracleNote : undefined) };
  }

  const solCheck = async () => {
    // Fresh read + automatic burner top-up (Velocity onboarding rent can eat the first drip).
    const sol = await w.ensureSol(0.003).catch(() => w.balances?.sol ?? 0);
    return sol < 0.003
      ? `Wallet ${short(wallet)} has ${sol.toFixed(4)} devnet SOL: needs ~0.02 SOL for fees/rent. Fund it at faucet.solana.com${w.mode === "burner" ? " or top it up from a connected wallet" : ""}, then retry.`
      : null;
  };

  async function runPerp(): Promise<{ ok: boolean; sig?: string }> {
    const noSol = await solCheck();
    if (noSol) {
      setS1({ state: "failed", sigs: [], detail: noSol, note: "You can still preview the payoff; the hedge leg needs SOL too." });
      return { ok: false };
    }
    setS1({ state: "running", sigs: [], detail: "Building Velocity transaction…" });
    const sigs: Step["sigs"] = [];
    try {
      if (!velocity?.exists) {
        setS1({ state: "running", sigs, detail: "Onboarding: init Velocity account + mint & deposit 1,000 dUSDT…" });
        const r = await sendBuilt({ action: "onboard", amount: 1000 });
        sigs.push(r);
      }
      setS1({ state: "running", sigs: [...sigs], detail: `Placing market ${perp.direction} ${fmtNum(baseAmount, 4)} ${ticker?.base}…` });
      const r = await sendBuilt({ action: "order", marketIndex: ticker?.marketIndex ?? 0, direction: perp.direction, baseAmount });
      sigs.push(r);
      setS1({ state: "done", sigs: [...sigs], note: r.note, detail: r.label });
      onVelocityRefresh();
      return { ok: true, sig: r.sig };
    } catch (e) {
      setS1({ state: "failed", sigs, detail: errMsg(e), note: "You can still hedge: the perp is then tracked as a paper position at the live Velocity mark." });
      return { ok: false };
    }
  }

  async function runHedge(): Promise<{ ok: boolean; sig?: string; cost?: number; tokens?: number }> {
    if (!market || !w.pmClient) {
      setS2({ state: "failed", sigs: [], detail: !market ? "Pick an event market first" : "Wallet not ready" });
      return { ok: false };
    }
    if (!(hedge.spend > 0)) {
      setS2({ state: "failed", sigs: [], detail: "Hedge spend must be > 0" });
      return { ok: false };
    }
    const noSol = await solCheck();
    if (noSol) {
      setS2({ state: "failed", sigs: [], detail: noSol });
      return { ok: false };
    }
    setS2({ state: "running", sigs: [], detail: "Re-quoting against the live on-chain pool…" });
    try {
      const pk = new PublicKey(market.pubkey);
      const fresh = await w.pmClient.fetchMarket(pk);
      if (!fresh) throw new Error("market not found on-chain");
      const amountIn = Math.floor(hedge.spend * 1e6);
      const q = quoteSwap(fresh, dirFor(hedge.side), amountIn);
      const minOut = minOutput(q);
      setS2({ state: "running", sigs: [], detail: `Swapping ${fmtNum(hedge.spend, 2)} mUSDC → ≥${fmtNum(minOut / 1e6, 2)} ${hedge.side.toUpperCase()}…` });
      const sig = await w.pmClient.send.swap(pk, dirFor(hedge.side), amountIn, minOut);
      const label = `pm-AMM: ${hedge.spend} mUSDC → ${fmtNum(q.out / 1e6, 2)} ${hedge.side.toUpperCase()} · ${market.name.slice(0, 40)}`;
      feed.push({ sig, label, leg: "pm-amm", status: "confirmed", wallet });
      setS2({ state: "done", sigs: [{ sig, label }], detail: label });
      w.refresh();
      return { ok: true, sig, cost: hedge.spend, tokens: q.out / 1e6 };
    } catch (e) {
      setS2({ state: "failed", sigs: [], detail: errMsg(e) });
      return { ok: false };
    }
  }

  const track = (perpRes: { ok: boolean; sig?: string } | null, h: { ok: boolean; sig?: string; cost?: number; tokens?: number } | null) => {
    if (!ticker) return;
    onExecuted({
      id: `${Date.now()}`,
      wallet,
      symbol: ticker.symbol,
      base: ticker.base,
      marketIndex: ticker.marketIndex,
      direction: perp.direction,
      collateral: perp.collateral,
      leverage: perp.leverage,
      entry,
      ts: Date.now(),
      perpSource: perpRes?.ok ? "velocity-order" : "paper",
      perpSig: perpRes?.sig,
      hedge:
        h?.ok && market && h.sig
          ? { market: market.pubkey, name: market.name, side: hedge.side, cost: h.cost ?? 0, tokens: h.tokens ?? 0, sig: h.sig }
          : undefined,
    });
  };

  const runBoth = async () => {
    setBusy(true);
    setS2({ state: "idle", sigs: [] });
    const p = await runPerp();
    const h = await runHedge();
    track(p, h);
    setBusy(false);
  };
  const runPerpOnly = async () => {
    setBusy(true);
    setS2({ state: "skipped", sigs: [] });
    const p = await runPerp();
    if (p.ok) track(p, null);
    setBusy(false);
  };
  const runHedgeOnly = async () => {
    setBusy(true);
    setS1({ state: "skipped", sigs: [], detail: "Perp tracked as paper position at live mark" });
    const h = await runHedge();
    if (h.ok) track(null, h);
    setBusy(false);
  };

  const noWallet = !w.publicKey || !w.pmClient;

  return { s1, s2, busy, baseAmount, runBoth, runPerpOnly, runHedgeOnly, noWallet };
}

export type HedgeExecution = ReturnType<typeof useHedgeExecution>;
