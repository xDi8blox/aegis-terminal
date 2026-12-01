"use client";
import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import {
  buildPayoff,
  fmtNum,
  fmtUsd,
  type HedgeParams,
  type PerpParams,
  perpMetrics,
  perpPnl,
  priceDecimals,
  shieldPrice,
} from "@/lib/payoff";
import { sideWinsAt } from "@/lib/event-match";
import { signed } from "@/lib/format";

const C = {
  unhedged: "#ff4d5e",
  hedged: "#10d79a",
  yes: "#3cc8ff",
  no: "#ffb020",
  grid: "#16202a",
  axis: "#4c5868",
};

export default function PayoffChart({
  perp,
  hedge,
  base,
  eventLabel,
}: {
  perp: PerpParams;
  hedge: HedgeParams | null;
  base: string;
  eventLabel: string | null;
}) {
  const m = perpMetrics(perp);
  const shield = shieldPrice(perp, hedge);
  const d = priceDecimals(perp.entry);

  const { data, lo, hi } = useMemo(() => {
    const span = Math.max((m.liqDistPct / 100) * 1.9, 0.06);
    let lo = perp.entry * (1 - span);
    let hi = perp.entry * (1 + span);
    const k = hedge?.event?.strike;
    if (k && k > lo * 0.85 && k < hi * 1.15) {
      lo = Math.min(lo, k * 0.97);
      hi = Math.max(hi, k * 1.03);
    }
    if (shield) {
      lo = Math.min(lo, shield * 0.98);
      hi = Math.max(hi, shield * 1.02);
    }
    return { data: buildPayoff(perp, hedge, Math.max(lo, 0), hi, 161), lo: Math.max(lo, 0), hi };
  }, [perp, hedge, m.liqDistPct, shield]);

  // Outcome breakdown
  const stats = useMemo(() => {
    const worst = (k: "unhedged" | "hedgedYes" | "hedgedNo" | "hedged") =>
      Math.min(...data.map((p) => (p[k] ?? p.unhedged) as number));
    const atLiqU = -perp.collateral;
    const hedgeWinNet = hedge ? hedge.tokens - hedge.cost : 0;
    const liqYes = hedge ? atLiqU + (hedge.side === "yes" ? hedgeWinNet : -hedge.cost) : atLiqU;
    const liqNo = hedge ? atLiqU + (hedge.side === "no" ? hedgeWinNet : -hedge.cost) : atLiqU;
    const atEntry = perpPnl(perp, perp.entry);
    const linkedAtLiq =
      hedge?.event != null ? atLiqU + (sideWinsAt(hedge.side, hedge.event, m.liq) ? hedgeWinNet : -hedge.cost) : null;
    return {
      worstU: worst("unhedged"),
      worstH: hedge?.event ? worst("hedged") : Math.min(worst("hedgedYes"), worst("hedgedNo")),
      liqYes,
      liqNo,
      atEntryYes: atEntry + (hedge ? (hedge.side === "yes" ? hedgeWinNet : -hedge.cost) : 0),
      atEntryNo: atEntry + (hedge ? (hedge.side === "no" ? hedgeWinNet : -hedge.cost) : 0),
      linkedAtLiq,
    };
  }, [data, perp, hedge, m.liq]);

  const lossCut = stats.worstU < 0 ? 1 - stats.worstH / stats.worstU : 0;

  return (
    <div className="panel flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="panel-title">Payoff engine · unhedged vs event-hedged</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-muted">
          <Legend color={C.unhedged} label="Unhedged perp" />
          {hedge && (
            <>
              {hedge.event && <Legend color={C.hedged} label="Hedged (price-linked)" thick />}
              <Legend color={C.yes} label="Hedged · Event = YES" dashed />
              <Legend color={C.no} label="Hedged · Event = NO" dashed />
            </>
          )}
        </div>
      </div>

      <div className="grid-bg relative h-[380px] px-1 pt-3">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 18, right: 22, bottom: 8, left: 6 }}>
            <CartesianGrid stroke={C.grid} strokeDasharray="2 4" />
            <XAxis
              dataKey="price"
              type="number"
              domain={[lo, hi]}
              tick={{ fill: C.axis, fontSize: 10.5, fontFamily: "var(--font-geist-mono)" }}
              tickFormatter={(v: number) => `$${fmtNum(v, d > 2 ? 2 : d === 2 ? 1 : 0)}`}
              stroke={C.grid}
              tickCount={9}
            />
            <YAxis
              tick={{ fill: C.axis, fontSize: 10.5, fontFamily: "var(--font-geist-mono)" }}
              tickFormatter={(v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1)}k` : Math.abs(v).toFixed(0)}`}
              stroke={C.grid}
              width={58}
            />
            {shield && (
              <ReferenceArea
                x1={Math.min(m.liq, shield)}
                x2={Math.max(m.liq, shield)}
                fill="#10d79a"
                fillOpacity={0.07}
                stroke="none"
                label={{ value: "LIQUIDATION SHIELD", fill: "#10d79a", fontSize: 10, position: "insideTop", opacity: 0.9 }}
              />
            )}
            <ReferenceLine y={0} stroke="#2c3a4b" />
            <ReferenceLine x={perp.entry} stroke="#7d8a99" strokeDasharray="3 3" label={{ value: "ENTRY", fill: "#7d8a99", fontSize: 9.5, position: "top" }} />
            <ReferenceLine x={m.liq} stroke={C.unhedged} strokeDasharray="4 3" label={{ value: "UNHEDGED LIQ", fill: C.unhedged, fontSize: 9.5, position: "top" }} />
            {hedge?.event && (
              <ReferenceLine x={hedge.event.strike} stroke={C.no} strokeDasharray="2 2" label={{ value: `STRIKE $${fmtNum(hedge.event.strike, d > 2 ? 2 : 0)}`, fill: C.no, fontSize: 9.5, position: "insideTopRight" }} />
            )}
            {shield && (
              <ReferenceLine x={shield} stroke={C.hedged} strokeDasharray="4 3" label={{ value: "SHIELDED LOSS-EQ.", fill: C.hedged, fontSize: 9.5, position: "insideBottomLeft" }} />
            )}
            <Tooltip content={<Tip d={d} base={base} hasHedge={!!hedge} linked={!!hedge?.event} />} cursor={{ stroke: "#3a4a5d", strokeDasharray: "3 3" }} />
            <Line type="linear" dataKey="unhedged" stroke={C.unhedged} strokeWidth={2} dot={false} isAnimationActive={false} />
            {hedge && <Line type="linear" dataKey="hedgedYes" stroke={C.yes} strokeWidth={1.25} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
            {hedge && <Line type="linear" dataKey="hedgedNo" stroke={C.no} strokeWidth={1.25} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
            {hedge?.event && <Line type="linear" dataKey="hedged" stroke={C.hedged} strokeWidth={2.6} dot={false} isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-2 gap-px border-t border-line bg-line lg:grid-cols-4">
        <Stat label="Unhedged worst case" value={fmtUsd(stats.worstU)} tone="crimson" sub={`liq @ $${fmtNum(m.liq, d)}`} />
        <Stat
          label="Hedged worst case"
          value={hedge ? fmtUsd(stats.worstH) : "—"}
          tone={hedge ? "emerald" : "muted"}
          sub={hedge ? `${lossCut > 0 ? `${(lossCut * 100).toFixed(0)}% less tail loss` : "no tail reduction"}` : "pick an event hedge →"}
        />
        <Stat
          label="If Event = YES"
          value={hedge ? signed(stats.liqYes) : "—"}
          tone={hedge ? (stats.liqYes >= stats.worstU ? "cyan" : "crimson") : "muted"}
          sub={hedge ? `at liq · ${signed(stats.atEntryYes)} at entry` : eventLabel ?? "no hedge"}
        />
        <Stat
          label="If Event = NO"
          value={hedge ? signed(stats.liqNo) : "—"}
          tone={hedge ? (stats.liqNo >= stats.worstU ? "amber" : "crimson") : "muted"}
          sub={hedge ? `at liq · ${signed(stats.atEntryNo)} at entry` : "—"}
        />
      </div>
      {hedge && (
        <div className="flex items-start gap-2 border-t border-line px-3.5 py-2 text-[11px] text-muted">
          {shield ? <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-emerald" /> : <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0 text-amber" />}
          <span>
            {shield ? (
              <>
                The hedge pays <span className="num text-emerald">{fmtUsd(hedge.tokens - hedge.cost)}</span> net if it wins, so the combined book only loses as much as an unhedged
                liquidation once {base} reaches <span className="num text-emerald">${fmtNum(shield, d)}</span> vs{" "}
                <span className="num text-crimson">${fmtNum(m.liq, d)}</span> unhedged. The perp itself still liquidates at its own price: the shield is a{" "}
                <em>loss-equivalent</em> buffer funded by the outcome tokens.
              </>
            ) : hedge.event ? (
              <>This hedge doesn&apos;t pay at the unhedged liquidation price (strike beyond liq or wrong side), so it won&apos;t extend the shield. Pick a strike between liq and entry.</>
            ) : (
              <>Non-price event: YES / NO lines show the combined book under each resolution. The hedge pays independently of {base}&apos;s price.</>
            )}
            {hedge.event && <> Resolution is centralized: the market creator resolves after expiry (no oracle yet).</>}
          </span>
        </div>
      )}
    </div>
  );
}

function Legend({ color, label, dashed, thick }: { color: string; label: string; dashed?: boolean; thick?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="18" height="6">
        <line x1="0" y1="3" x2="18" y2="3" stroke={color} strokeWidth={thick ? 3 : 2} strokeDasharray={dashed ? "4 3" : undefined} />
      </svg>
      {label}
    </span>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: "emerald" | "crimson" | "amber" | "cyan" | "muted" }) {
  const cls = { emerald: "text-emerald", crimson: "text-crimson", amber: "text-amber", cyan: "text-cyan", muted: "text-muted" }[tone];
  return (
    <div className="bg-panel px-3.5 py-2.5">
      <div className="text-[10px] tracking-wider text-muted uppercase">{label}</div>
      <div className={`num mt-0.5 text-[17px] font-medium ${cls}`}>{value}</div>
      <div className="mt-0.5 truncate text-[10.5px] text-dim">{sub}</div>
    </div>
  );
}

interface TipPayload {
  payload: { price: number; unhedged: number; hedgedYes: number; hedgedNo: number; hedged: number | null };
}
function Tip({ active, payload, d, base, hasHedge, linked }: { active?: boolean; payload?: TipPayload[]; d: number; base: string; hasHedge: boolean; linked: boolean }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="num rounded-md border border-line-2 bg-[#0a0e13]/95 px-3 py-2 text-[11px] shadow-xl">
      <div className="mb-1 text-muted">
        {base} @ <span className="text-ink">${fmtNum(p.price, d)}</span>
      </div>
      <TipRow c={C.unhedged} k="Unhedged" v={p.unhedged} />
      {hasHedge && linked && p.hedged != null && <TipRow c={C.hedged} k="Hedged" v={p.hedged} />}
      {hasHedge && <TipRow c={C.yes} k="If YES" v={p.hedgedYes} />}
      {hasHedge && <TipRow c={C.no} k="If NO" v={p.hedgedNo} />}
    </div>
  );
}
function TipRow({ c, k, v }: { c: string; k: string; v: number }) {
  return (
    <div className="flex justify-between gap-6">
      <span style={{ color: c }}>{k}</span>
      <span className={v >= 0 ? "text-emerald" : "text-crimson"}>{signed(v)}</span>
    </div>
  );
}
