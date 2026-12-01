"use client";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
import type { PmMarketDTO } from "@/lib/types";
import type { ScoredMarket } from "@/lib/event-match";
import { fmtNum } from "@/lib/payoff";
import { timeLeft } from "@/lib/format";
import { LiveDot, SPRING, Tabs } from "./ui/primitives";

/** Prettify terse machine names like TW:SOL<=69.2:2026-12-02T16:00Z for display (raw name kept in title). */
function displayName(name: string) {
  const m = /^TW:([A-Z]+)(<=|>=|<|>)([\d.]+):(\S+)$/.exec(name);
  if (!m) return name;
  const op = { "<=": "≤", ">=": "≥", "<": "<", ">": ">" }[m[2]] ?? m[2];
  const t = new Date(m[4]);
  const when = Number.isNaN(t.getTime()) ? m[4] : t.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short" });
  return `${m[1]} ${op} $${m[3]} by ${when}`;
}

const compact = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${fmtNum(n, 0)}`);

export default function HedgeMarkets({
  base,
  markets,
  ranked,
  selected,
  onPick,
  error,
  loading,
  now,
}: {
  base: string;
  markets: PmMarketDTO[] | null;
  ranked: ScoredMarket[];
  selected: string | null;
  onPick: (pubkey: string) => void;
  error: string | null;
  loading: boolean;
  now: number;
}) {
  const [tab, setTab] = useState<"matched" | "all">("matched");
  const [q, setQ] = useState("");

  const list = useMemo(() => {
    if (tab === "matched") return ranked.slice(0, 10).map((r) => ({ m: r.market, r }));
    const needle = q.trim().toLowerCase();
    return (markets ?? [])
      .filter((m) => !m.resolved && (!needle || m.name.toLowerCase().includes(needle)))
      .sort((a, b) => Number(b.seededByAegis) - Number(a.seededByAegis) || b.liquidity - a.liquidity)
      .slice(0, 60)
      .map((m) => ({ m, r: ranked.find((x) => x.market.pubkey === m.pubkey) ?? null }));
  }, [tab, ranked, markets, q]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line pl-3">
        <span className="lbl !text-[#a0a0ac]">Live Event Hedge Markets</span>
        <span className="flex items-center gap-1.5 pr-3 text-[9.5px] font-semibold tracking-[0.14em] text-emerald">
          <LiveDot /> {markets ? `${markets.length} LIVE` : loading ? "SYNC…" : "—"}
        </span>
      </div>
      <div className="flex h-8 shrink-0 items-stretch border-b border-line">
        <Tabs
          id="hedge-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "matched", label: `Matched · ${base}`, n: ranked.length },
            { value: "all", label: "All $PREDICT" },
          ]}
        />
        {tab === "all" && (
          <div className="ml-auto flex items-center gap-1 border-l border-line px-2">
            <Search className="h-3 w-3 text-dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fed, BTC…" className="w-20 bg-transparent text-[11px] outline-none placeholder:text-dim" />
          </div>
        )}
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {error && <div className="p-3 text-[11px] text-crimson">pm-AMM feed: {error}</div>}
        {!error && list.length === 0 && (
          <div className="p-4 text-[11px] leading-relaxed text-muted">
            {loading || !markets ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2">
                    <div className="h-2.5 w-4/5 animate-pulse bg-line" />
                    <div className="h-[3px] w-full bg-line" />
                  </div>
                ))}
              </div>
            ) : (
              `No live price-linked ${base} markets match this position. Try "All $PREDICT".`
            )}
          </div>
        )}
        {list.map(({ m, r }, i) => {
          const on = m.pubkey === selected;
          const p = m.priceYes;
          return (
            <motion.button
              key={m.pubkey}
              layout="position"
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: Math.min(i, 10) * 0.03, duration: 0.25 }}
              whileTap={{ scale: 0.995 }}
              onClick={() => onPick(m.pubkey)}
              className={`group relative block w-full border-b border-line px-3 py-2.5 text-left transition-colors ${on ? "bg-panel-3" : "hover:bg-panel-2"}`}
            >
              {on && (
                <motion.span layoutId="hedge-sel" transition={SPRING} className="absolute inset-y-0 left-0 w-[2px] bg-emerald shadow-[0_0_12px_#00e676]" />
              )}
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className={`line-clamp-2 text-[12px] leading-snug font-medium ${on ? "text-ink" : "text-[#d6d6dc]"}`} title={m.name}>
                    {displayName(m.name)}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-muted uppercase">
                    {m.seededByAegis ? <span className="border border-emerald/40 px-1 text-emerald">AEGIS</span> : <span className="border border-line-2 px-1">pm-AMM</span>}
                    {r && <span className={`px-1 ${r.side === "yes" ? "bg-ink/10 text-ink" : "bg-amber/10 text-amber"}`}>HEDGE {r.side.toUpperCase()}</span>}
                    {m.parsed ? <span>{m.parsed.asset} event</span> : <span>macro event</span>}
                  </div>
                </div>
                <div className="num grid shrink-0 grid-cols-[auto_auto] gap-x-2 gap-y-0.5 text-right text-[10px]">
                  <span className="text-dim">LIQ</span>
                  <span className="text-ink">{compact(m.liquidity)}</span>
                  <span className="text-dim">EXP</span>
                  <span className="text-[#b8b8c2]">{timeLeft(m.endTs, now)}</span>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2.5">
                <span className={`num w-[46px] text-[13px] font-semibold ${p >= 0.5 ? "text-emerald" : "text-ink"}`}>{(p * 100).toFixed(1)}%</span>
                <div className="relative h-[4px] flex-1 overflow-hidden bg-[#1c1c22]">
                  <motion.div
                    className="absolute inset-y-0 left-0 bg-emerald"
                    initial={{ width: 0 }}
                    animate={{ width: `${p * 100}%` }}
                    transition={{ type: "spring", stiffness: 120, damping: 22, delay: Math.min(i, 10) * 0.03 }}
                    style={{ boxShadow: on ? "0 0 8px #00e676" : "none" }}
                  />
                </div>
                <span className="num w-8 text-right text-[9.5px] text-dim">YES</span>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
