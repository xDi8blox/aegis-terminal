"use client";
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Loader2 } from "lucide-react";
import type { L2Book, PerpTicker, VelocityAccountDTO } from "@/lib/types";
import { PERP_MARKETS, type PerpSymbol } from "@/lib/constants";
import { fmtNum, fmtUsd, perpMetrics, priceDecimals } from "@/lib/payoff";
import type { PerpDraft } from "@/lib/drafts";
import { Rolling } from "./ui/Rolling";
import { PanelHead, Press, Segmented } from "./ui/primitives";
import { useAegisWallet } from "./wallet/AegisWallet";

const DETENTS = [1, 2, 5, 10, 15, 20];

export default function OrderTicket({
  ticker,
  symbol,
  onSymbol,
  draft,
  onChange,
  velocity,
  book,
  onReview,
  busy,
}: {
  ticker: PerpTicker | null;
  symbol: PerpSymbol;
  onSymbol: (s: PerpSymbol) => void;
  draft: PerpDraft;
  onChange: (d: PerpDraft) => void;
  velocity: VelocityAccountDTO | null;
  book: L2Book | null;
  onReview: () => void;
  busy: boolean;
}) {
  const w = useAegisWallet();
  const entry = ticker?.markPrice ?? 0;
  const maxLev = Math.min(ticker?.maxLeverage ?? 20, 20);
  const m = perpMetrics({ ...draft, entry });
  const d = priceDecimals(entry);
  const long = draft.direction === "long";
  const base = ticker?.base ?? "";
  const sizeD = base === "BTC" ? 5 : base === "ETH" ? 4 : 3;
  // Funding impact per 8h: fundingLong is the hourly rate paid by longs (+ = longs pay).
  const funding8h = ticker ? -(long ? 1 : -1) * m.notional * ticker.fundingLong * 8 : 0;
  const avail = Math.max(velocity?.freeCollateral ?? 0, w.balances?.dusdt ?? 0, velocity?.exists ? 0 : 1000);
  const pctLev = (draft.leverage - 1) / Math.max(1, maxLev - 1);
  const setLev = (raw: number) => {
    const snap = DETENTS.find((x) => x <= maxLev && Math.abs(x - raw) <= 0.35);
    onChange({ ...draft, leverage: snap ?? Math.round(raw * 2) / 2 });
  };

  return (
    <div className="panel flex h-full min-h-0 flex-col">
      <PanelHead title="Order Ticket" right={<span className="num text-[10px] text-muted">VELOCITY · ISOLATED</span>} />
      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3">
        <Field label="Market">
          <Segmented
            id="mkt"
            value={symbol}
            onChange={onSymbol}
            options={PERP_MARKETS.map((p) => ({ value: p.symbol, label: p.base, tone: "ink" as const }))}
          />
        </Field>

        <Segmented
          id="dir"
          value={draft.direction}
          onChange={(v) => onChange({ ...draft, direction: v })}
          options={[
            { value: "long", label: <><ArrowUpRight className="h-3.5 w-3.5" />Long</>, tone: "emerald" },
            { value: "short", label: <><ArrowDownRight className="h-3.5 w-3.5" />Short</>, tone: "crimson" },
          ]}
        />

        {/* leverage */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="lbl">Leverage</span>
            <Rolling value={draft.leverage} format={(n) => `${n % 1 ? n.toFixed(1) : n.toFixed(0)}x`} className={`text-[13px] font-semibold ${long ? "text-emerald" : "text-crimson"}`} flash={false} />
          </div>
          <div className="relative h-5">
            <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-line-2" />
            <motion.div
              className={`absolute left-0 top-1/2 h-[3px] -translate-y-1/2 ${long ? "bg-emerald" : "bg-crimson"}`}
              style={{ boxShadow: long ? "0 0 10px #00e67680" : "0 0 10px #ff3b5c80" }}
              animate={{ width: `${pctLev * 100}%` }}
              transition={{ type: "spring", stiffness: 700, damping: 45 }}
            />
            {DETENTS.filter((x) => x <= maxLev).map((x) => {
              const p = (x - 1) / Math.max(1, maxLev - 1);
              return (
                <span
                  key={x}
                  className={`absolute top-1/2 h-[9px] w-px -translate-y-1/2 ${draft.leverage >= x ? (long ? "bg-emerald" : "bg-crimson") : "bg-[#3a3a44]"}`}
                  style={{ left: `calc(${p * 100}% - ${p}px)` }}
                />
              );
            })}
            <motion.div
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 border-2 border-black bg-ink"
              style={{ borderRadius: 1, boxShadow: `0 0 0 1px ${long ? "#00e676" : "#ff3b5c"}, 0 0 14px ${long ? "#00e67688" : "#ff3b5c88"}` }}
              animate={{ left: `calc(${pctLev * 100}% - ${pctLev * 14}px)` }}
              transition={{ type: "spring", stiffness: 700, damping: 45 }}
            />
            <input
              aria-label="Leverage"
              type="range"
              className="ghost-range"
              min={1}
              max={maxLev}
              step={0.5}
              value={draft.leverage}
              onChange={(e) => setLev(Number(e.target.value))}
            />
          </div>
          <div className="relative mt-1.5 h-3">
            {DETENTS.filter((x) => x <= maxLev).map((x) => {
              const p = (x - 1) / Math.max(1, maxLev - 1);
              return (
                <button
                  key={x}
                  onClick={() => onChange({ ...draft, leverage: x })}
                  className={`num absolute -translate-x-1/2 text-[9.5px] ${draft.leverage === x ? "text-ink" : "text-dim hover:text-ink"}`}
                  style={{ left: `calc(${p * 100}% + ${(0.5 - p) * 8}px)` }}
                >
                  {x}x
                </button>
              );
            })}
          </div>
        </div>

        <Field label="Collateral" right={<span className="num text-[9.5px] text-dim">AVAIL {fmtNum(avail, 0)} dUSDT</span>}>
          <div className="flex h-10 items-center border border-line-2 bg-black px-3 transition-colors focus-within:border-[#4a4a56]">
            <span className="num mr-1 text-[15px] text-muted">$</span>
            <input
              type="number"
              min={1}
              value={draft.collateral}
              onChange={(e) => onChange({ ...draft, collateral: Math.max(0, Number(e.target.value)) })}
              className="num w-full bg-transparent text-[16px] font-medium text-ink outline-none"
            />
            <span className="text-[9.5px] font-semibold tracking-[0.12em] text-muted">dUSDT</span>
          </div>
          <div className="mt-1.5 grid grid-cols-4 gap-1">
            {[0.1, 0.25, 0.5, 1].map((f) => {
              const v = Math.max(1, Math.floor(avail * f));
              const on = draft.collateral === v;
              return (
                <Press
                  key={f}
                  onClick={() => onChange({ ...draft, collateral: v })}
                  className={`num h-6 border text-[10px] transition-colors ${on ? "border-[#4a4a56] bg-panel-3 text-ink" : "border-line text-muted hover:text-ink"}`}
                >
                  {f === 1 ? "MAX" : `${f * 100}%`}
                </Press>
              );
            })}
          </div>
        </Field>

        <div className="border border-line bg-black/60">
          <Metric k="Position size" v={<Rolling value={m.size} format={(n) => `${fmtNum(n, sizeD)} ${base}`} />} />
          <Metric k="Notional" v={<Rolling value={m.notional} format={(n) => fmtUsd(n)} />} />
          <Metric k="Entry (mark)" v={<Rolling value={entry} format={(n) => `$${fmtNum(n, d)}`} />} />
          <Metric
            k="Est. liq price"
            v={<Rolling value={m.liq} format={(n) => `$${fmtNum(n, d)}`} className="text-crimson" />}
            sub={<span className="num text-crimson/70">{m.liqDistPct.toFixed(2)}% away</span>}
          />
          <Metric
            k="Funding impact (8h)"
            v={<Rolling value={funding8h} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className={funding8h >= 0 ? "text-emerald" : "text-crimson"} />}
          />
          <Metric k="Taker fee 0.02%" v={<Rolling value={m.fee} format={(n) => fmtUsd(n, 3)} className="text-muted" />} last />
        </div>

        {book && <MiniDepth book={book} d={d} />}

        <div className="mt-auto space-y-2">
          <Press
            disabled={busy || !w.publicKey}
            onClick={onReview}
            className={`relative flex h-10 w-full items-center justify-center gap-2 overflow-hidden text-[11.5px] font-bold tracking-[0.16em] text-black uppercase disabled:opacity-40 ${long ? "bg-emerald" : "bg-crimson"}`}
            style={{ borderRadius: 1, boxShadow: long ? "0 0 24px -8px #00e676" : "0 0 24px -8px #ff3b5c" }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {long ? "Open Long" : "Open Short"} {draft.leverage}x · perp leg
          </Press>
          {velocity && (
            <div className="num flex justify-between text-[9.5px] text-dim">
              <span>VELOCITY ACCT {velocity.exists ? "ACTIVE" : "NEW"}</span>
              <span>
                {velocity.collateral != null ? `COLL ${fmtUsd(velocity.collateral, 0)}` : "1,000 dUSDT ON ONBOARD"}
                {velocity.health != null ? ` · HEALTH ${velocity.health}%` : ""}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, right, children }: { label: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="lbl">{label}</span>
        {right}
      </div>
      {children}
    </div>
  );
}

function Metric({ k, v, sub, last }: { k: string; v: React.ReactNode; sub?: React.ReactNode; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between px-2.5 py-[7px] ${last ? "" : "border-b border-line"}`}>
      <span className="text-[10px] font-medium tracking-[0.1em] text-muted uppercase">{k}</span>
      <span className="flex flex-col items-end text-[12px] leading-tight text-ink">
        {v}
        {sub && <span className="text-[9.5px]">{sub}</span>}
      </span>
    </div>
  );
}

function MiniDepth({ book, d }: { book: L2Book; d: number }) {
  const asks = book.asks.slice(0, 5).reverse();
  const bids = book.bids.slice(0, 5);
  const max = Math.max(...asks.map((l) => l.size), ...bids.map((l) => l.size), 1e-9);
  const Row = ({ p, sz, side }: { p: number; sz: number; side: "bid" | "ask" }) => (
    <div className="relative flex h-[19px] items-center justify-between px-2.5">
      <motion.span
        className={`absolute inset-y-[2px] right-0 ${side === "bid" ? "bg-emerald/10" : "bg-crimson/10"}`}
        animate={{ width: `${(sz / max) * 100}%` }}
        transition={{ type: "spring", stiffness: 200, damping: 26 }}
      />
      <span className={`relative ${side === "bid" ? "text-emerald" : "text-crimson"}`}>{fmtNum(p, d)}</span>
      <span className="relative text-muted">{fmtNum(sz, 2)}</span>
    </div>
  );
  return (
    <div className="border border-line bg-black/60">
      <div className="flex items-center justify-between border-b border-line px-2.5 py-1.5">
        <span className="lbl !text-[9px]">Velocity L2 · live</span>
        <span className="num text-[9.5px] text-dim">SPREAD ${fmtNum(book.spreadQuote, d)}</span>
      </div>
      <div className="num py-1 text-[10.5px]">
        {asks.map((l, i) => (
          <Row key={`a${i}`} p={l.price} sz={l.size} side="ask" />
        ))}
        <div className="my-0.5 flex items-center justify-between border-y border-line bg-panel-2 px-2.5 py-1">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-muted">MARK</span>
          <Rolling value={book.markPrice} format={(n) => `$${fmtNum(n, d)}`} className="text-[12px] font-semibold text-ink" />
        </div>
        {bids.map((l, i) => (
          <Row key={`b${i}`} p={l.price} sz={l.size} side="bid" />
        ))}
      </div>
    </div>
  );
}
