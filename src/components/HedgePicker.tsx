"use client";
import { useMemo, useState } from "react";
import { Clock, Droplet, ExternalLink, Search, Sparkles, Zap } from "lucide-react";
import type { PmMarketDTO } from "@/lib/types";
import type { ScoredMarket } from "@/lib/event-match";
import type { SwapQuote } from "@/lib/pm-amm-helpers";
import { minOutput } from "@/lib/pm-amm-helpers";
import { PM_AMM, solscanAccount } from "@/lib/constants";
import { fmtNum, fmtUsd } from "@/lib/payoff";
import { timeLeft } from "@/lib/format";

export interface HedgeDraft {
  market: string | null;
  side: "yes" | "no";
  autoSide: boolean;
  spend: number;
  autoSize: boolean;
  coverage: number;
}

export default function HedgePicker({
  base,
  markets,
  ranked,
  draft,
  onChange,
  quote,
  error,
  loading,
  now,
}: {
  base: string;
  markets: PmMarketDTO[] | null;
  ranked: ScoredMarket[];
  draft: HedgeDraft;
  onChange: (d: Partial<HedgeDraft>) => void;
  quote: SwapQuote | null;
  error: string | null;
  loading: boolean;
  now: number;
}) {
  const [tab, setTab] = useState<"recommended" | "all">("recommended");
  const [q, setQ] = useState("");
  const selected = markets?.find((m) => m.pubkey === draft.market) ?? null;

  const list = useMemo(() => {
    if (tab === "recommended") return ranked.slice(0, 8).map((r) => ({ m: r.market, r }));
    const needle = q.trim().toLowerCase();
    return (markets ?? [])
      .filter((m) => !needle || m.name.toLowerCase().includes(needle))
      .slice(0, 60)
      .map((m) => ({ m, r: ranked.find((x) => x.market.pubkey === m.pubkey) ?? null }));
  }, [tab, ranked, markets, q]);

  const sidePrice = selected ? (draft.side === "yes" ? selected.priceYes : 1 - selected.priceYes) : 0;
  const tokens = quote ? quote.out / 1e6 : 0;

  return (
    <div className="panel flex flex-col">
      <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
        <span className="panel-title">Event hedge picker</span>
        <span className="flex items-center gap-1.5 text-[10.5px] text-muted">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-cyan" />
          {markets ? `${markets.length} live pm-AMM markets` : loading ? "loading…" : "—"}
        </span>
      </div>

      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5 text-[11px]">
        <button onClick={() => setTab("recommended")} className={`flex items-center gap-1 rounded px-2 py-1 ${tab === "recommended" ? "bg-emerald/10 text-emerald" : "text-muted hover:text-ink"}`}>
          <Sparkles className="h-3 w-3" /> Matched to {base}-PERP
        </button>
        <button onClick={() => setTab("all")} className={`rounded px-2 py-1 ${tab === "all" ? "bg-line text-ink" : "text-muted hover:text-ink"}`}>
          All markets
        </button>
        {tab === "all" && (
          <div className="ml-auto flex items-center gap-1 rounded border border-line px-1.5">
            <Search className="h-3 w-3 text-dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fed, CPI, BTC…" className="w-24 bg-transparent py-0.5 text-[11px] outline-none" />
          </div>
        )}
      </div>

      <div className="scroll-thin max-h-[290px] min-h-[160px] overflow-y-auto">
        {error && <div className="p-3 text-[11px] text-crimson">pm-AMM feed: {error}</div>}
        {!error && list.length === 0 && (
          <div className="p-4 text-[11px] text-muted">
            {loading ? "Reading devnet pm-AMM markets…" : `No live price-linked ${base} markets match this position. Try “All markets”.`}
          </div>
        )}
        {list.map(({ m, r }) => {
          const active = m.pubkey === draft.market;
          return (
            <button
              key={m.pubkey}
              onClick={() => onChange({ market: m.pubkey, autoSide: true, autoSize: true })}
              className={`block w-full border-b border-line/70 px-3 py-2 text-left transition ${active ? "bg-emerald/[0.07]" : "hover:bg-white/[0.02]"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={`line-clamp-2 text-[12px] leading-snug ${active ? "text-ink" : "text-ink/90"}`}>{m.name}</span>
                <span className="num shrink-0 text-[12px] text-cyan">{(m.priceYes * 100).toFixed(1)}%</span>
              </div>
              <div className="mt-1 h-[3px] overflow-hidden rounded bg-amber/30">
                <div className="h-full bg-cyan" style={{ width: `${m.priceYes * 100}%` }} />
              </div>
              <div className="num mt-1 flex items-center gap-3 text-[10px] text-dim">
                <span className="flex items-center gap-1">
                  <Droplet className="h-2.5 w-2.5" />${fmtNum(m.liquidity, 0)}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="h-2.5 w-2.5" />
                  {timeLeft(m.endTs, now)}
                </span>
                {r && (
                  <span className={`rounded px-1 font-sans font-semibold ${r.side === "yes" ? "bg-cyan/10 text-cyan" : "bg-amber/10 text-amber"}`}>
                    hedge: {r.side.toUpperCase()}
                  </span>
                )}
                {m.seededByAegis && <span className="rounded bg-emerald/10 px-1 font-sans text-emerald">AEGIS</span>}
              </div>
            </button>
          );
        })}
      </div>

      {selected ? (
        <div className="space-y-3 border-t border-line p-3.5">
          <div className="flex items-center justify-between text-[11px]">
            <a href={`${PM_AMM.app}/market/${selected.marketId}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-muted hover:text-cyan">
              pm-AMM #{selected.marketId.slice(-6)} <ExternalLink className="h-3 w-3" />
            </a>
            <a href={solscanAccount(selected.pubkey)} target="_blank" rel="noreferrer" className="text-dim hover:text-cyan">
              Solscan
            </a>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1">
            {(["yes", "no"] as const).map((s) => {
              const px = s === "yes" ? selected.priceYes : 1 - selected.priceYes;
              const on = draft.side === s;
              return (
                <button
                  key={s}
                  onClick={() => onChange({ side: s, autoSide: false })}
                  className={`rounded-md px-2 py-1.5 text-left transition ${on ? (s === "yes" ? "bg-cyan/15 ring-1 ring-cyan/40" : "bg-amber/15 ring-1 ring-amber/40") : "hover:bg-white/[0.03]"}`}
                >
                  <div className={`text-[11px] font-semibold ${s === "yes" ? "text-cyan" : "text-amber"}`}>BUY {s.toUpperCase()}</div>
                  <div className="num text-[13px]">{(px * 100).toFixed(1)}¢</div>
                </button>
              );
            })}
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span className="text-muted">Target payout (% of collateral)</span>
              <span className="num text-emerald">{Math.round(draft.coverage * 100)}%</span>
            </div>
            <input type="range" className="aegis-range" min={0.1} max={1.5} step={0.05} value={draft.coverage} onChange={(e) => onChange({ coverage: Number(e.target.value), autoSize: true })} />
          </div>
          <label className="block">
            <div className="mb-1 flex justify-between text-[11px] text-muted">
              <span>Hedge spend {draft.autoSize && <span className="text-emerald">· auto</span>}</span>
              <span>mUSDC</span>
            </div>
            <input
              type="number"
              min={0}
              value={draft.spend}
              onChange={(e) => onChange({ spend: Math.max(0, Number(e.target.value)), autoSize: false })}
              className="num w-full rounded-lg border border-line-2 bg-bg px-3 py-2 text-[14px] outline-none focus:border-emerald/50"
            />
          </label>
          <div className="num space-y-1 rounded-lg border border-line bg-bg/60 p-2.5 text-[11.5px]">
            <QRow k={`${draft.side.toUpperCase()} tokens out`} v={quote ? fmtNum(tokens, 2) : "—"} />
            <QRow k="Fee (2% USDC leg)" v={quote ? fmtUsd(quote.fee / 1e6, 3) : "—"} />
            <QRow k="Avg price / implied" v={quote && tokens > 0 ? `${((draft.spend / tokens) * 100).toFixed(1)}¢ / ${(sidePrice * 100).toFixed(1)}¢` : "—"} />
            <QRow k="Payout if wins" v={quote ? fmtUsd(tokens) : "—"} cls="text-emerald" />
            <QRow k="Min out (1% slip)" v={quote ? fmtNum(minOutput(quote) / 1e6, 2) : "—"} />
          </div>
          <div className="flex items-center gap-1.5 text-[10.5px] text-dim">
            <Zap className="h-3 w-3 text-cyan" /> Exact fee-aware quote (pm-AMM helpers), re-quoted on-chain right before the swap.
          </div>
        </div>
      ) : (
        <div className="border-t border-line p-4 text-[11px] text-muted">Select a market to size the hedge.</div>
      )}
    </div>
  );
}

function QRow({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="flex justify-between">
      <span className="font-sans text-muted">{k}</span>
      <span className={cls}>{v}</span>
    </div>
  );
}
