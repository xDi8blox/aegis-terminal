"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { BookOpen, CandlestickChart, LineChart, Shield } from "lucide-react";
import TickerBar from "./TickerBar";
import OrderTicket from "./OrderTicket";
import PayoffCanvas, { type ShockKind } from "./PayoffCanvas";
import HedgeMarkets from "./HedgeMarkets";
import HedgeDock from "./HedgeDock";
import CombinedBook from "./CombinedBook";
import { useAegisWallet } from "./wallet/AegisWallet";
import { SPRING } from "./ui/primitives";
import { useL2, useOutcomeHoldings, usePmMarkets, useTickers, useVelocityAccount } from "@/hooks/useMarketData";
import { useHedgeExecution, type TrackedPosition } from "@/hooks/useHedgeExecution";
import { PERP_MARKETS, type PerpSymbol } from "@/lib/constants";
import { rankHedges } from "@/lib/event-match";
import { payoffStats, perpMetrics, suggestHedgeSpend, type HedgeParams } from "@/lib/payoff";
import { quoteDto } from "@/lib/quote";
import type { HedgeDraft, PerpDraft } from "@/lib/drafts";

const TRACK_KEY = "aegis-tracked-v1";
const SHOCKS: ShockKind[] = ["crash", "squeeze", "yes", "no"];

type MobileTab = "chart" | "trade" | "hedge" | "book";
const MOBILE_TABS: { value: MobileTab; label: string; Icon: typeof LineChart }[] = [
  { value: "chart", label: "Chart", Icon: LineChart },
  { value: "trade", label: "Trade", Icon: CandlestickChart },
  { value: "hedge", label: "Hedge", Icon: Shield },
  { value: "book", label: "Book", Icon: BookOpen },
];
const DESKTOP_QUERY = "(min-width: 1024px)";

/** true at >= 1024px (lg). Client-only tree, so matchMedia is safe at init. */
function useIsDesktop() {
  const [v, setV] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const on = () => setV(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return v;
}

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

  const isDesktop = useIsDesktop();
  const [tab, setTab] = useState<MobileTab>("chart");
  const [tabDir, setTabDir] = useState(1);
  const [shockUsed, setShockUsed] = useState(false);
  const goTab = (t: MobileTab) => {
    const a = MOBILE_TABS.findIndex((x) => x.value === tab);
    const b = MOBILE_TABS.findIndex((x) => x.value === t);
    setTabDir(b >= a ? 1 : -1);
    if (tab === "chart" && t !== "chart") setShockUsed(true);
    setTab(t);
    window.scrollTo({ top: 0 });
  };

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

  const orderTicket = (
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
  );
  const payoffPanel = (
ticker ? (
      <PayoffCanvas
        perp={perpParams}
        hedge={hedgeParams}
        symbol={symbol}
        eventLabel={market?.name ?? null}
        stats={stats}
        initialShock={shockUsed ? null : initialShock}
      />
    ) : (
      <div className="panel flex items-center justify-center">
        <span className="lbl flex items-center gap-2">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald" /> Streaming Velocity marks…
        </span>
      </div>
    )
  );
  const bookPanel = (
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
  );
  const hedgeMarkets = (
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
  );
  const hedgeDock = (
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
  );

  if (!isDesktop) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="flex min-h-[100dvh] w-full max-w-[100vw] flex-col overflow-x-hidden bg-black">
          <div className="sticky top-0 z-40 w-full">
            <TickerBar tickers={tickers.data} selected={symbol} onSelect={setSymbol} feedOk={!tickers.error && !!tickers.data} />
          </div>
          <main className="relative w-full min-w-0 flex-1 overflow-x-hidden pb-[calc(60px+env(safe-area-inset-bottom))]">
            <AnimatePresence mode="wait" initial={false} custom={tabDir}>
              <motion.div
                key={tab}
                custom={tabDir}
                initial={{ opacity: 0, x: tabDir * 28, filter: "blur(4px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: tabDir * -28, filter: "blur(4px)" }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="w-full min-w-0"
              >
                {tab === "chart" && <div className="h-[calc(100dvh-80px-60px-env(safe-area-inset-bottom))] min-h-[560px] w-full min-w-0">{payoffPanel}</div>}
                {tab === "trade" && <div className="w-full min-w-0">{orderTicket}</div>}
                {tab === "hedge" && (
                  <div className="panel flex w-full min-w-0 flex-col">
                    <div className="flex h-[46dvh] min-h-[300px] flex-col border-b border-line">{hedgeMarkets}</div>
                    {hedgeDock}
                  </div>
                )}
                {tab === "book" && <div className="h-[calc(100dvh-80px-60px-env(safe-area-inset-bottom))] min-h-[480px] w-full min-w-0">{bookPanel}</div>}
              </motion.div>
            </AnimatePresence>
          </main>
          <MobileNav tab={tab} onTab={goTab} badge={tracked.length} hedgeOn={!!hedgeParams} />
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        onPointerMove={onPointerMove}
        className="hairline-grid grid h-screen w-full max-w-[100vw] grid-rows-[42px_minmax(0,1fr)] gap-px overflow-hidden"
      >
        <motion.div variants={boot} initial="hidden" animate="show" custom={0} className="min-w-0">
          <TickerBar tickers={tickers.data} selected={symbol} onSelect={setSymbol} feedOk={!tickers.error && !!tickers.data} />
        </motion.div>

        <div className="grid min-h-0 grid-cols-[272px_minmax(0,1fr)_304px] gap-px xl:grid-cols-[300px_minmax(0,1fr)_340px]">
          <motion.div variants={boot} initial="hidden" animate="show" custom={1} className="min-h-0 min-w-0">
            {orderTicket}
          </motion.div>

          <motion.div
            variants={boot}
            initial="hidden"
            animate="show"
            custom={2}
            className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_224px] gap-px"
          >
            {payoffPanel}
            {bookPanel}
          </motion.div>

          <motion.div variants={boot} initial="hidden" animate="show" custom={3} className="panel flex min-h-0 min-w-0 flex-col">
            {hedgeMarkets}
            {hedgeDock}
          </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}

/** Obsidian Pro mobile tab bar: hairline top, spring-sliding emerald indicator, haptic-style press. */
function MobileNav({ tab, onTab, badge, hedgeOn }: { tab: MobileTab; onTab: (t: MobileTab) => void; badge: number; hedgeOn: boolean }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 w-full max-w-[100vw] border-t border-line bg-black/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
      <div className="grid h-[60px] grid-cols-4">
        {MOBILE_TABS.map(({ value, label, Icon }) => {
          const on = value === tab;
          return (
            <motion.button
              key={value}
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => onTab(value)}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${on ? "text-emerald" : "text-muted active:text-ink"}`}
              aria-current={on ? "page" : undefined}
            >
              {on && (
                <>
                  <motion.span layoutId="mnav-bar" transition={SPRING} className="absolute inset-x-5 top-0 h-[2px] bg-emerald shadow-[0_0_14px_#00e676]" />
                  <motion.span layoutId="mnav-glow" transition={SPRING} className="absolute inset-0 bg-[radial-gradient(60%_80%_at_50%_0%,rgba(0,230,118,0.12),transparent_70%)]" />
                </>
              )}
              <span className="relative">
                <Icon className="h-[18px] w-[18px]" strokeWidth={on ? 2.1 : 1.6} />
                {value === "book" && badge > 0 && (
                  <span className="num absolute -top-1.5 -right-2.5 bg-emerald px-1 text-[8.5px] leading-[12px] font-bold text-black">{badge}</span>
                )}
                {value === "hedge" && hedgeOn && <span className="absolute -top-0.5 -right-1 h-1.5 w-1.5 rounded-full bg-amber shadow-[0_0_8px_#f59e0b]" />}
              </span>
              <span className="relative text-[9.5px] font-semibold tracking-[0.16em] uppercase">{label}</span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
