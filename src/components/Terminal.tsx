"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Info } from "lucide-react";
import Header from "./Header";
import MarketStrip from "./MarketStrip";
import OrderTicket, { type PerpDraft } from "./OrderTicket";
import PayoffChart from "./PayoffChart";
import HedgePicker, { type HedgeDraft } from "./HedgePicker";
import ExecutionPanel, { type TrackedPosition } from "./ExecutionPanel";
import CombinedBook from "./CombinedBook";
import { useAegisWallet } from "./wallet/AegisWallet";
import { useL2, useOutcomeHoldings, usePmMarkets, useTickers, useVelocityAccount } from "@/hooks/useMarketData";
import { PERP_MARKETS, type PerpSymbol } from "@/lib/constants";
import { rankHedges } from "@/lib/event-match";
import { perpMetrics, suggestHedgeSpend, type HedgeParams } from "@/lib/payoff";
import { quoteDto } from "@/lib/quote";

const TRACK_KEY = "aegis-tracked-v1";

export default function Terminal() {
  const w = useAegisWallet();
  const [symbol, setSymbol] = useState<PerpSymbol>("SOL-PERP");
  const [perp, setPerp] = useState<PerpDraft>({ direction: "long", collateral: 100, leverage: 10 });
  const [hedge, setHedge] = useState<HedgeDraft>({ market: null, side: "no", autoSide: true, spend: 10, autoSize: true, coverage: 0.5 });
  const [tracked, setTracked] = useState<TrackedPosition[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(TRACK_KEY) ?? "[]") as TrackedPosition[];
    } catch {
      return [];
    }
  });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  const tickers = useTickers();
  const book = useL2(symbol);
  const pm = usePmMarkets();
  const velocity = useVelocityAccount(w.publicKey);
  const holdings = useOutcomeHoldings(w.publicKey, pm.data, tracked.length);

  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15_000);
    return () => clearInterval(id);
  }, []);

  const saveTracked = useCallback((next: TrackedPosition[]) => {
    setTracked(next);
    localStorage.setItem(TRACK_KEY, JSON.stringify(next));
  }, []);

  const ticker = tickers.data?.find((t) => t.symbol === symbol) ?? null;
  const base = PERP_MARKETS.find((m) => m.symbol === symbol)!.base;
  const entry = ticker?.markPrice ?? 0;
  const pm0 = perpMetrics({ ...perp, entry });

  const ranked = useMemo(
    () => (pm.data && entry ? rankHedges(pm.data, base, perp.direction, entry, pm0.liq, now) : []),
    [pm.data, base, perp.direction, entry, pm0.liq, now],
  );

  // Hedge selection is derived: the best-ranked market/side/size unless the user overrides it.
  // A manual market pick only sticks for the perp context (symbol + direction) it was made in.
  const ctxKey = `${symbol}:${perp.direction}`;
  const [picked, setPicked] = useState<{ ctx: string; market: string } | null>(null);
  const manualMarket = picked?.ctx === ctxKey ? picked.market : null;
  const marketPk = manualMarket ?? ranked[0]?.market.pubkey ?? null;
  const market = pm.data?.find((m) => m.pubkey === marketPk) ?? null;
  const rankedSel = ranked.find((r) => r.market.pubkey === marketPk);
  const side: "yes" | "no" = hedge.autoSide && rankedSel ? rankedSel.side : hedge.side;
  const sidePx = market ? (side === "yes" ? market.priceYes : 1 - market.priceYes) : 0;
  const spend = hedge.autoSize && market ? suggestHedgeSpend(perp.collateral, sidePx, hedge.coverage) : hedge.spend;
  const effHedge: HedgeDraft = { ...hedge, market: marketPk, side, spend };

  const quote = useMemo(() => (market ? quoteDto(market, side, spend) : null), [market, side, spend]);

  const hedgeParams: HedgeParams | null =
    market && quote && quote.out > 0 ? { side, cost: spend, tokens: quote.out / 1e6, event: market.parsed } : null;

  const perpParams = useMemo(() => ({ ...perp, entry: entry || 1 }), [perp, entry]);

  return (
    <div className="min-h-screen bg-bg">
      <Header feedOk={!tickers.error && !!tickers.data} />
      <main className="mx-auto max-w-[1680px] space-y-3 p-3">
        <MarketStrip tickers={tickers.data} selected={symbol} onSelect={setSymbol} />

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[300px_minmax(0,1fr)_360px]">
          <div className="space-y-3">
            <OrderTicket ticker={ticker} book={book.data} draft={perp} onChange={setPerp} />
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <PayoffChart perp={perpParams} hedge={hedgeParams} base={base} eventLabel={market?.name ?? null} />
            <CombinedBook
              tracked={tracked.filter((t) => !w.publicKey || t.wallet === w.publicKey.toBase58())}
              onRemove={(id) => saveTracked(tracked.filter((t) => t.id !== id))}
              tickers={tickers.data}
              markets={pm.data}
              holdings={holdings}
              velocity={velocity.data}
              velocityError={velocity.error}
              onVelocityRefresh={velocity.reload}
            />
          </div>
          <div className="space-y-3">
            <HedgePicker
              base={base}
              markets={pm.data}
              ranked={ranked}
              draft={effHedge}
              now={now}
              onChange={(d) => {
                const { market: mk, ...rest } = d;
                if (mk) setPicked({ ctx: ctxKey, market: mk });
                // Freeze the currently-shown side/size when the user takes manual control.
                setHedge((h) => ({ ...h, side, spend, ...rest }));
              }}
              quote={quote}
              error={pm.error}
              loading={pm.loading}
            />
            <ExecutionPanel
              ticker={ticker}
              perp={perp}
              hedge={effHedge}
              market={market}
              velocity={velocity.data}
              onVelocityRefresh={velocity.reload}
              onExecuted={(p) => saveTracked([p, ...tracked])}
            />
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 pb-6 text-[10.5px] text-dim">
          <span className="flex items-center gap-1.5">
            <Info className="h-3 w-3" />
            Devnet only. Marks: Velocity public data API (mainnet feed). Perp leg: Velocity devnet (dUSDT). Hedge leg: $PREDICT pm-AMM devnet (mUSDC). pm-AMM
            markets are resolved by their creator after expiry (no oracle). Liquidation prices are isolated-margin estimates.
          </span>
          <a href="https://github.com/sparkfun-labs/pm-amm" target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-ink">
            pm-AMM <ExternalLink className="h-3 w-3" />
          </a>
        </footer>
      </main>
    </div>
  );
}
