"use client";
import type { PerpSymbol } from "@/lib/constants";
import type { PerpTicker } from "@/lib/types";
import { fmtNum, priceDecimals } from "@/lib/payoff";

export default function MarketStrip({
  tickers,
  selected,
  onSelect,
}: {
  tickers: PerpTicker[] | null;
  selected: PerpSymbol;
  onSelect: (s: PerpSymbol) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {(tickers ?? [null, null, null]).map((t, i) => {
        if (!t)
          return <div key={i} className="panel h-[74px] animate-pulse" />;
        const active = t.symbol === selected;
        const up = t.change24hPct >= 0;
        const d = priceDecimals(t.markPrice);
        return (
          <button
            key={t.symbol}
            onClick={() => onSelect(t.symbol)}
            className={`panel group px-3.5 py-2.5 text-left transition ${active ? "!border-emerald/50 shadow-[0_0_0_1px_rgba(16,215,154,0.15),0_8px_30px_-12px_rgba(16,215,154,0.35)]" : "hover:!border-line-2"}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold tracking-wide">{t.symbol}</span>
                <span className="rounded bg-line px-1.5 py-px text-[10px] text-muted">{t.maxLeverage}x</span>
              </div>
              <span className={`num text-[12px] ${up ? "text-emerald" : "text-crimson"}`}>
                {up ? "+" : ""}
                {t.change24hPct.toFixed(2)}%
              </span>
            </div>
            <div className="mt-1 flex items-end justify-between gap-2">
              <span className="num text-[20px] font-medium leading-none">${fmtNum(t.markPrice, d)}</span>
              <div className="num text-right text-[10.5px] leading-tight text-muted">
                <div>
                  Fund/h <span className={t.fundingLong <= 0 ? "text-emerald" : "text-crimson"}>{(t.fundingLong * 100).toFixed(4)}%</span>
                </div>
                <div>
                  OI {fmtNum(t.oiLong, t.base === "BTC" ? 2 : 0)} / {fmtNum(t.oiShort, t.base === "BTC" ? 2 : 0)}
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
