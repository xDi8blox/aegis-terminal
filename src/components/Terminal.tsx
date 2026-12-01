"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import TickerBar from "./TickerBar";
import OrderTicket from "./OrderTicket";
import PayoffCanvas, { type ShockKind } from "./PayoffCanvas";
import HedgeMarkets from "./HedgeMarkets";
import HedgeDock from "./HedgeDock";
import CombinedBook from "./CombinedBook";
import { useAegisWallet } from "./wallet/AegisWallet";
import { useL2, useOutcomeHoldings, usePmMarkets, useTickers, useVelocityAccount } from "@/hooks/useMarketData";
import { useHedgeExecution, type TrackedPosition } from "@/hooks/useHedgeExecution";
import { PERP_MARKETS, type PerpSymbol } from "@/lib/constants";
import { rankHedges } from "@/lib/event-match";
import { payoffStats, perpMetrics, suggestHedgeSpend, type HedgeParams } from "@/lib/payoff";
import { quoteDto } from "@/lib/quote";
import type { HedgeDraft, PerpDraft } from "@/lib/drafts";

const TRACK_KEY = "aegis-tracked-v1";
const SHOCKS: ShockKind[] = ["crash", "squeeze", "yes", "no"];

const boot = {
  hidden: { opacity: 0, y: 6 },
  show: (i: number) => ({ opacity: 1, y: 0, transition: { delay: 0.04 + i * 0.06, duration: 0.28, ease: [0.22, 1, 0.36, 1] as const } }),
};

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
  // ?shock=crash|squeeze|yes|no auto-runs the stress test (demo / screenshot hook).
  const [initialShock] = useState<ShockKind | null>(() => {
    const s = new URLSearchParams(window.location.search).get("shock") as ShockKind | null;
    return s && SHOCKS.includes(s) ? s : null;
  });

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
  const stats = payoffStats(perpParams, hedgeParams);

  const onHedgeChange = (d: Partial<HedgeDraft>) => {
    const { market: mk, ...rest } = d;
    if (mk) setPicked({ ctx: ctxKey, market: mk });
    // Freeze the currently-shown side/size when the user takes manual control.
    setHedge((h) => ({ ...h, side, spend, ...rest }));
  };

  const exec = useHedgeExecution({
    ticker,
    perp,
    hedge: effHedge,
    market,
    velocity: velocity.data,
    onVelocityRefresh: velocity.reload,
    onExecuted: (p) => saveTracked([p, ...tracked]),
  });

  /* cursor-tracked hairline sheen: CSS vars on one element, zero React re-renders */
  const root = useRef<HTMLDivElement>(null);
  const onPointerMove = (e: React.PointerEvent) => {
    const el = root.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        onPointerMove={onPointerMove}
        className="hairline-grid grid min-h-screen grid-rows-[42px_auto] gap-px xl:h-screen xl:grid-rows-[42px_minmax(0,1fr)] xl:overflow-hidden"
      >
        <motion.div variants={boot} initial="hidden" animate="show" custom={0} className="min-w-0">
          <TickerBar tickers={tickers.data} selected={symbol} onSelect={setSymbol} feedOk={!tickers.error && !!tickers.data} />
        </motion.div>

        <div className="grid min-h-0 grid-cols-1 gap-px xl:grid-cols-[300px_minmax(0,1fr)_340px]">
          <motion.div variants={boot} initial="hidden" animate="show" custom={1} className="min-h-0">
            <OrderTicket
              ticker={ticker}
              symbol={symbol}
              onSymbol={setSymbol}
              draft={perp}
              onChange={setPerp}
              velocity={velocity.data}
              book={book.data}
              onReview={exec.runPerpOnly}
              busy={exec.busy}
            />
          </motion.div>

          <motion.div
            variants={boot}
            initial="hidden"
            animate="show"
            custom={2}
            className="grid min-h-0 min-w-0 grid-rows-[600px_300px] gap-px xl:grid-rows-[minmax(0,1fr)_224px]"
          >
            {ticker ? (
              <PayoffCanvas
                perp={perpParams}
                hedge={hedgeParams}
                symbol={symbol}
                eventLabel={market?.name ?? null}
                stats={stats}
                initialShock={initialShock}
              />
            ) : (
              <div className="panel flex items-center justify-center">
                <span className="lbl flex items-center gap-2">
                  <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald" /> Streaming Velocity marks…
                </span>
              </div>
            )}
            <CombinedBook
              tracked={tracked.filter((t) => !w.publicKey || t.wallet === w.publicKey.toBase58())}
              onRemove={(id) => saveTracked(tracked.filter((t) => t.id !== id))}
              tickers={tickers.data}
              markets={pm.data}
              holdings={holdings}
              velocity={velocity.data}
              velocityError={velocity.error}
              onVelocityRefresh={velocity.reload}
              book={book.data}
            />
          </motion.div>

          <motion.div variants={boot} initial="hidden" animate="show" custom={3} className="panel flex min-h-0 flex-col max-xl:h-[1000px]">
            <HedgeMarkets
              base={base}
              markets={pm.data}
              ranked={ranked}
              selected={marketPk}
              onPick={(pk) => onHedgeChange({ market: pk, autoSide: true, autoSize: true })}
              error={pm.error}
              loading={pm.loading}
              now={now}
            />
            <HedgeDock
              market={market}
              draft={effHedge}
              onChange={onHedgeChange}
              quote={quote}
              base={base}
              saved={stats.saved}
              lossCut={stats.lossCut}
              exec={exec}
              velocity={velocity.data}
            />
          </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}
