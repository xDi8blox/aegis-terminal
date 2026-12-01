"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ExternalLink, Loader2, ShieldCheck, TriangleAlert, X } from "lucide-react";
import type { PmMarketDTO, VelocityAccountDTO } from "@/lib/types";
import type { SwapQuote } from "@/lib/pm-amm-helpers";
import { minOutput } from "@/lib/pm-amm-helpers";
import { PM_AMM, solscanAccount, solscanTx } from "@/lib/constants";
import { fmtNum, fmtUsd } from "@/lib/payoff";
import { short } from "@/lib/format";
import type { HedgeDraft } from "@/lib/drafts";
import type { HedgeExecution, Step } from "@/hooks/useHedgeExecution";
import { Rolling } from "./ui/Rolling";
import { Press, Segmented } from "./ui/primitives";
import { useAegisWallet } from "./wallet/AegisWallet";

export default function HedgeDock({
  market,
  draft,
  onChange,
  quote,
  base,
  saved,
  lossCut,
  exec,
  velocity,
}: {
  market: PmMarketDTO | null;
  draft: HedgeDraft;
  onChange: (d: Partial<HedgeDraft>) => void;
  quote: SwapQuote | null;
  base: string;
  saved: number;
  lossCut: number;
  exec: HedgeExecution;
  velocity: VelocityAccountDTO | null;
}) {
  const w = useAegisWallet();
  const tokens = quote ? quote.out / 1e6 : 0;
  const sidePx = market ? (draft.side === "yes" ? market.priceYes : 1 - market.priceYes) : 0;
  const avg = quote && tokens > 0 ? draft.spend / tokens : 0;
  const { s1, s2, busy } = exec;
  const confirmed = s2.state === "done";
  const stage = s2.state === "done" ? 3 : s2.state === "running" || s1.state === "done" || s1.state === "skipped" || s1.state === "failed" ? (s2.state === "idle" ? 1 : 2) : s1.state === "running" ? 1 : 0;
  const sigs = [...s1.sigs, ...s2.sigs];
  const errStep = [s1, s2].find((s) => s.state === "failed");
  const liveStep = s2.state === "running" ? s2 : s1.state === "running" ? s1 : null;

  return (
    <div className="shrink-0 border-t border-line bg-panel-2">
      <div className="flex h-8 items-center justify-between border-b border-line px-3">
        <span className="lbl !text-[#a0a0ac]">Hedge Quote · Execute</span>
        {market && (
          <span className="flex items-center gap-2 text-[9.5px] text-dim">
            <a href={`${PM_AMM.app}/market/${market.marketId}`} target="_blank" rel="noreferrer" className="num hover:text-ink">
              #{market.marketId.slice(-6)}
            </a>
            <a href={solscanAccount(market.pubkey)} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 hover:text-ink">
              SOLSCAN <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </span>
        )}
      </div>

      {!market ? (
        <div className="p-4 text-[11px] text-muted">Select an event market above to size the hedge.</div>
      ) : (
        <div className="space-y-2.5 p-3">
          <div className="grid grid-cols-[1fr_118px] gap-2">
            <Segmented
              id="hedge-side"
              size="sm"
              value={draft.side}
              onChange={(s) => onChange({ side: s, autoSide: false })}
              options={[
                { value: "yes", label: <>YES <span className="num opacity-70">{(market.priceYes * 100).toFixed(1)}¢</span></>, tone: "emerald" },
                { value: "no", label: <>NO <span className="num opacity-70">{((1 - market.priceYes) * 100).toFixed(1)}¢</span></>, tone: "crimson" },
              ]}
            />
            <div className="flex h-[30px] items-center border border-line-2 bg-black px-2 focus-within:border-[#4a4a56]">
              <input
                type="number"
                min={0}
                aria-label="Hedge spend"
                value={draft.spend}
                onChange={(e) => onChange({ spend: Math.max(0, Number(e.target.value)), autoSize: false })}
                className="num w-full bg-transparent text-[12px] text-ink outline-none"
              />
              <span className="text-[8.5px] font-semibold tracking-[0.1em] text-muted">{draft.autoSize ? "AUTO" : "mUSDC"}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="lbl shrink-0 !text-[9px]">Cover</span>
            <div className="relative h-4 flex-1">
              <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-line-2" />
              <motion.div
                className="absolute top-1/2 left-0 h-[2px] -translate-y-1/2 bg-amber"
                animate={{ width: `${((draft.coverage - 0.1) / 1.4) * 100}%` }}
                transition={{ type: "spring", stiffness: 700, damping: 45 }}
              />
              <motion.div
                className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 bg-amber"
                animate={{ left: `calc(${((draft.coverage - 0.1) / 1.4) * 100}% - ${((draft.coverage - 0.1) / 1.4) * 10}px)` }}
                transition={{ type: "spring", stiffness: 700, damping: 45 }}
                style={{ boxShadow: "0 0 10px #f59e0b88" }}
              />
              <input aria-label="Target payout" type="range" className="ghost-range" min={0.1} max={1.5} step={0.05} value={draft.coverage} onChange={(e) => onChange({ coverage: Number(e.target.value), autoSize: true })} />
            </div>
            <span className="num w-[92px] shrink-0 text-right text-[10px] text-amber">{Math.round(draft.coverage * 100)}% of collat.</span>
          </div>

          <div className="grid grid-cols-3 border border-line bg-black">
            <Q k={`${draft.side.toUpperCase()} out`} v={<Rolling value={tokens} format={(n) => fmtNum(n, 2)} />} />
            <Q k="Implied" v={<Rolling value={sidePx * 100} format={(n) => `${n.toFixed(1)}%`} />} />
            <Q k="Avg px" v={<Rolling value={avg * 100} format={(n) => `${n.toFixed(1)}¢`} />} last />
            <Q k="Fee (2%)" v={<Rolling value={quote ? quote.fee / 1e6 : 0} format={(n) => fmtUsd(n, 3)} className="text-muted" />} top />
            <Q k="Payout if wins" v={<Rolling value={tokens} format={(n) => fmtUsd(n)} className="text-emerald" />} top />
            <Q k="Min out 1%" v={<Rolling value={quote ? minOutput(quote) / 1e6 : 0} format={(n) => fmtNum(n, 2)} className="text-muted" />} top last />
          </div>

          <div className="flex items-center justify-between border border-emerald/25 bg-emerald/[0.05] px-2.5 py-1.5">
            <span className="flex items-center gap-1.5 text-[9.5px] font-semibold tracking-[0.14em] text-emerald">
              <ShieldCheck className="h-3.5 w-3.5" /> WORST-CASE LOSS SAVED
            </span>
            <span className="flex items-baseline gap-2">
              <Rolling value={saved} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className="text-[15px] font-bold text-emerald" />
              <span className="num text-[10px] text-emerald/70">{(lossCut * 100).toFixed(0)}%</span>
            </span>
          </div>

          {/* step progress */}
          <div>
            <div className="grid grid-cols-3 gap-px">
              <StepSeg n={1} label="Velocity perp" step={s1} active={stage >= 1} />
              <StepSeg n={2} label="pm-AMM swap" step={s2} active={stage >= 2} />
              <StepSeg n={3} label="Solscan" step={{ state: confirmed ? "done" : "idle", sigs: [] }} active={confirmed} />
            </div>
            <AnimatePresence mode="wait">
              {(liveStep || errStep || sigs.length > 0) && (
                <motion.div key={`${s1.state}${s2.state}`} initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-1.5 space-y-1 text-[10px] leading-snug">
                  {liveStep?.detail && <div className="text-[#b8b8c2]">{liveStep.detail}</div>}
                  {errStep?.detail && <div className="line-clamp-3 text-crimson">{errStep.detail}</div>}
                  {(errStep?.note || s1.note) && <div className="line-clamp-2 text-amber/80">{errStep?.note ?? s1.note}</div>}
                  {sigs.length > 0 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {sigs.map((s) => (
                        <a key={s.sig} href={solscanTx(s.sig)} target="_blank" rel="noreferrer" className="num flex items-center gap-1 text-emerald hover:underline">
                          {short(s.sig, 5)} <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="relative">
            <AnimatePresence>
              {confirmed && (
                <motion.span
                  key={s2.sigs[0]?.sig}
                  className="pointer-events-none absolute inset-0 border-2 border-emerald"
                  initial={{ opacity: 0.9, scale: 1 }}
                  animate={{ opacity: 0, scale: 1.12 }}
                  transition={{ duration: 0.9, ease: "easeOut" }}
                />
              )}
            </AnimatePresence>
            <Press
              disabled={busy || exec.noWallet || !market}
              onClick={exec.runBoth}
              className={`relative flex h-10 w-full items-center justify-center gap-2 overflow-hidden text-[11.5px] font-bold tracking-[0.16em] uppercase disabled:cursor-not-allowed disabled:opacity-40 ${confirmed ? "bg-emerald text-black" : "bg-crimson text-black"}`}
              style={{ borderRadius: 1, boxShadow: confirmed ? "0 0 28px -8px #00e676" : "0 0 28px -8px #ff3b5c" }}
            >
              {busy && <span className="shimmer absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent" />}
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : confirmed ? <Check className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
              {busy ? "Executing…" : confirmed ? "Hedged · confirmed on-chain" : "Execute Hedge (1 Click)"}
            </Press>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Press disabled={busy || exec.noWallet} onClick={exec.runPerpOnly} className="h-7 border border-line-2 text-[9.5px] font-semibold tracking-[0.12em] text-muted uppercase hover:text-ink disabled:opacity-40">
              Perp leg only
            </Press>
            <Press disabled={busy || exec.noWallet || !market} onClick={exec.runHedgeOnly} className="h-7 border border-line-2 text-[9.5px] font-semibold tracking-[0.12em] text-[#d6d6dc] uppercase hover:border-emerald/50 hover:text-emerald disabled:opacity-40">
              Hedge only · real swap
            </Press>
          </div>
          <p className="flex gap-1.5 text-[9.5px] leading-relaxed text-dim">
            {velocity?.oracleStale ? <TriangleAlert className="mt-px h-3 w-3 shrink-0 text-amber/70" /> : null}
            <span>
              {velocity?.oracleStale ? "Velocity devnet oracle is stale: perp orders land but may rest unfilled. " : ""}2 sequential devnet txs from one wallet
              {w.mode === "burner" ? " (burner signs silently)" : " (two prompts)"} · {fmtNum(exec.baseAmount, 4)} {base} perp + {fmtUsd(draft.spend)} mUSDC hedge.
            </span>
          </p>
        </div>
      )}
    </div>
  );
}

function Q({ k, v, last, top }: { k: string; v: React.ReactNode; last?: boolean; top?: boolean }) {
  return (
    <div className={`px-2 py-1.5 ${last ? "" : "border-r border-line"} ${top ? "border-t border-line" : ""}`}>
      <div className="text-[8.5px] font-semibold tracking-[0.12em] text-muted uppercase">{k}</div>
      <div className="mt-0.5 text-[12px] text-ink">{v}</div>
    </div>
  );
}

function StepSeg({ n, label, step, active }: { n: number; label: string; step: Step; active: boolean }) {
  const st = step.state;
  const tone = st === "done" ? "bg-emerald" : st === "failed" ? "bg-crimson" : st === "running" ? "bg-amber" : st === "skipped" ? "bg-[#3a3a44]" : "bg-[#1c1c22]";
  return (
    <div className="min-w-0">
      <div className="relative h-[3px] overflow-hidden bg-[#1c1c22]">
        <motion.div className={`absolute inset-y-0 left-0 ${tone}`} initial={false} animate={{ width: st === "idle" ? "0%" : st === "running" ? "60%" : "100%" }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
        {st === "running" && <span className="shimmer absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent" />}
      </div>
      <div className={`mt-1 flex items-center gap-1 truncate text-[9px] font-semibold tracking-[0.1em] uppercase ${st === "done" ? "text-emerald" : st === "failed" ? "text-crimson" : st === "running" ? "text-amber" : active ? "text-ink" : "text-dim"}`}>
        {st === "running" ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : st === "done" ? <Check className="h-2.5 w-2.5" /> : st === "failed" ? <X className="h-2.5 w-2.5" /> : <span className="num">{n}</span>}
        {label}
      </div>
    </div>
  );
}
