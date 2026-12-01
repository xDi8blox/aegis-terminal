"use client";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { L2Book, PerpTicker } from "@/lib/types";
import { fmtNum, fmtUsd, perpMetrics, priceDecimals } from "@/lib/payoff";

export interface PerpDraft {
  direction: "long" | "short";
  collateral: number;
  leverage: number;
}

const PRESETS = [1, 2, 5, 10, 15, 20];

export default function OrderTicket({
  ticker,
  book,
  draft,
  onChange,
}: {
  ticker: PerpTicker | null;
  book: L2Book | null;
  draft: PerpDraft;
  onChange: (d: PerpDraft) => void;
}) {
  const entry = ticker?.markPrice ?? 0;
  const maxLev = ticker?.maxLeverage ?? 20;
  const m = perpMetrics({ ...draft, entry });
  const d = priceDecimals(entry);
  const long = draft.direction === "long";

  return (
    <div className="panel flex flex-col">
      <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
        <span className="panel-title">Perp order ticket</span>
        <span className="text-[10.5px] text-muted">Velocity · {ticker?.symbol ?? "—"}</span>
      </div>
      <div className="space-y-3.5 p-3.5">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1">
          <button
            onClick={() => onChange({ ...draft, direction: "long" })}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-[13px] font-semibold transition ${long ? "bg-emerald text-black" : "text-muted hover:text-ink"}`}
          >
            <ArrowUpRight className="h-4 w-4" /> Long
          </button>
          <button
            onClick={() => onChange({ ...draft, direction: "short" })}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-[13px] font-semibold transition ${!long ? "bg-crimson text-black" : "text-muted hover:text-ink"}`}
          >
            <ArrowDownRight className="h-4 w-4" /> Short
          </button>
        </div>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>Collateral</span>
            <span>dUSDT</span>
          </div>
          <div className="flex items-center rounded-lg border border-line-2 bg-bg px-3 focus-within:border-emerald/50">
            <input
              type="number"
              min={1}
              value={draft.collateral}
              onChange={(e) => onChange({ ...draft, collateral: Math.max(0, Number(e.target.value)) })}
              className="num w-full bg-transparent py-2 text-[15px] outline-none"
            />
            <div className="flex gap-1">
              {[50, 100, 250].map((v) => (
                <button key={v} onClick={() => onChange({ ...draft, collateral: v })} className="rounded border border-line px-1.5 py-0.5 text-[10px] text-muted hover:text-ink">
                  {v}
                </button>
              ))}
            </div>
          </div>
        </label>

        <div>
          <div className="mb-1.5 flex justify-between text-[11px]">
            <span className="text-muted">Leverage</span>
            <span className="num font-semibold text-amber">{draft.leverage.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            className="aegis-range"
            min={1}
            max={maxLev}
            step={0.5}
            value={draft.leverage}
            onChange={(e) => onChange({ ...draft, leverage: Number(e.target.value) })}
          />
          <div className="mt-1.5 flex justify-between">
            {PRESETS.filter((p) => p <= maxLev).map((p) => (
              <button key={p} onClick={() => onChange({ ...draft, leverage: p })} className="num text-[10px] text-dim hover:text-ink">
                {p}x
              </button>
            ))}
          </div>
        </div>

        <div className="num space-y-1.5 rounded-lg border border-line bg-bg/60 p-3 text-[12px]">
          <Row k="Entry (mark)" v={`$${fmtNum(entry, d)}`} />
          <Row k="Notional" v={fmtUsd(m.notional)} />
          <Row k="Size" v={`${fmtNum(m.size, ticker?.base === "BTC" ? 5 : ticker?.base === "ETH" ? 4 : 3)} ${ticker?.base ?? ""}`} />
          <Row k="Taker fee (0.02%)" v={fmtUsd(m.fee, 3)} />
          <div className="my-1 h-px bg-line" />
          <Row k="Liquidation (est.)" v={`$${fmtNum(m.liq, d)}`} cls="text-crimson" />
          <Row k="Distance to liq." v={`${m.liqDistPct.toFixed(2)}%`} cls="text-crimson" />
        </div>

        {book && (
          <div className="rounded-lg border border-line bg-bg/60 p-2.5">
            <div className="mb-1.5 flex justify-between text-[10px] tracking-wider text-muted uppercase">
              <span>Velocity L2 (live)</span>
              <span className="num normal-case">spread ${fmtNum(book.spreadQuote, d)}</span>
            </div>
            <div className="num grid grid-cols-2 gap-x-3 text-[11px]">
              <div>
                {book.bids.slice(0, 5).map((l, i) => (
                  <div key={i} className="relative flex justify-between py-px">
                    <span className="text-emerald">{fmtNum(l.price, d)}</span>
                    <span className="text-muted">{fmtNum(l.size, 2)}</span>
                  </div>
                ))}
              </div>
              <div>
                {book.asks.slice(0, 5).map((l, i) => (
                  <div key={i} className="flex justify-between py-px">
                    <span className="text-crimson">{fmtNum(l.price, d)}</span>
                    <span className="text-muted">{fmtNum(l.size, 2)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="flex justify-between">
      <span className="font-sans text-muted">{k}</span>
      <span className={cls}>{v}</span>
    </div>
  );
}
