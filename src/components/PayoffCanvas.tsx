"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { Activity, X as XIcon, Zap } from "lucide-react";
import { buildPayoff, fmtNum, fmtUsd, hedgePnl, hedgedAt, payoffDomain, perpPnl, priceDecimals, type HedgeParams, type PerpParams, type payoffStats } from "@/lib/payoff";
import { Rolling } from "./ui/Rolling";
import { SPRING } from "./ui/primitives";

const N = 241;
const C = { u: "#ff3b5c", h: "#00e676", yes: "#e8e8ee", no: "#f59e0b", grid: "#121216", axis: "#55555f" };
const M = { l: 62, r: 18, t: 22, b: 28 };
const HEAD = 8; // lo hi ymin ymax entry liq strike shield

export type ShockKind = "crash" | "squeeze" | "yes" | "no";
const SHOCK_LABEL: Record<ShockKind, string> = { crash: "-15% FLASH CRASH", squeeze: "+15% SQUEEZE", yes: "EVENT = YES", no: "EVENT = NO" };

type Stats = ReturnType<typeof payoffStats>;

/* ── tween a numeric vector toward its target (spring-like ease, one rAF loop) ── */
function useTweenVector(target: Float64Array, reduce: boolean) {
  const [disp, setDisp] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    const from = cur.current;
    if (from === target) return;
    if (reduce || from.length !== target.length) {
      cur.current = target;
      const id = requestAnimationFrame(() => setDisp(target));
      return () => cancelAnimationFrame(id);
    }
    const t0 = performance.now();
    const D = 520;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D);
      const e = 1 - Math.pow(1 - k, 4); // easeOutQuart
      const out = new Float64Array(target.length);
      for (let i = 0; i < target.length; i++) {
        const a = from[i];
        const b = target[i];
        out[i] = Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * e : b;
      }
      cur.current = out;
      setDisp(out);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, reduce]);
  return disp;
}

function niceTicks(lo: number, hi: number, n: number) {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= n) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

const compactUsd = (n: number) => {
  if (Math.abs(n) < 1e-9) return "$0";
  const a = Math.abs(n);
  const s = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : a.toFixed(a >= 100 ? 0 : a >= 10 ? 0 : 1);
  return `${n < 0 ? "-" : n > 0 ? "+" : ""}$${s}`;
};

export default function PayoffCanvas({
  perp,
  hedge,
  symbol,
  eventLabel,
  stats,
  initialShock,
}: {
  perp: PerpParams;
  hedge: HedgeParams | null;
  symbol: string;
  eventLabel: string | null;
  stats: Stats;
  initialShock?: ShockKind | null;
}) {
  const reduce = !!useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 420 });
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(320, e.contentRect.width), h: Math.max(220, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const long = perp.direction === "long";
  const d = priceDecimals(perp.entry);
  const ev = hedge?.event ?? null;

  /* ── target vector (keyed on primitives so live re-renders don't restart the morph) ── */
  const key = [perp.direction, perp.collateral, perp.leverage, perp.entry, hedge?.side, hedge?.cost, hedge?.tokens, ev?.strike, ev?.comparator].join("|");
  const target = useMemo(() => {
    const { lo, hi } = payoffDomain(perp, hedge);
    const pts = buildPayoff(perp, hedge, lo, hi, N);
    const lin = pts.map((p) => hedgedAt(perp, hedge, p.price));
    let ymin = Infinity;
    let ymax = -Infinity;
    for (let i = 0; i < N; i++) {
      for (const v of [pts[i].unhedged, pts[i].hedgedYes, pts[i].hedgedNo, lin[i]]) {
        ymin = Math.min(ymin, v);
        ymax = Math.max(ymax, v);
      }
    }
    const pad = (ymax - ymin) * 0.12 || 1;
    const v = new Float64Array(HEAD + N * 4);
    v.set([lo, hi, ymin - pad, ymax + pad, perp.entry, stats.liq, ev?.strike ?? NaN, stats.shield ?? NaN]);
    for (let i = 0; i < N; i++) {
      v[HEAD + i] = pts[i].unhedged;
      v[HEAD + N + i] = pts[i].hedgedYes;
      v[HEAD + 2 * N + i] = pts[i].hedgedNo;
      v[HEAD + 3 * N + i] = lin[i];
    }
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures every input primitive
  }, [key, stats.liq, stats.shield]);
  const V = useTweenVector(target, reduce);

  const [lo, hi, ymin, ymax, xEntry, xLiq, xStrike, xShield] = Array.from(V.subarray(0, HEAD));
  const iw = size.w - M.l - M.r;
  const ih = size.h - M.t - M.b;
  const X = useCallback((p: number) => M.l + ((p - lo) / (hi - lo)) * iw, [lo, hi, iw]);
  const Y = useCallback((v: number) => M.t + ((ymax - v) / (ymax - ymin)) * ih, [ymin, ymax, ih]);
  const priceAt = (i: number) => lo + ((hi - lo) * i) / (N - 1);
  const path = (off: number) => {
    let s = "";
    for (let i = 0; i < N; i++) s += `${i ? "L" : "M"}${X(priceAt(i)).toFixed(1)},${Y(V[HEAD + off * N + i]).toFixed(1)}`;
    return s;
  };
  const band = (above: boolean) => {
    let top = "";
    let bot = "";
    for (let i = 0; i < N; i++) {
      const u = V[HEAD + i];
      const h = V[HEAD + 3 * N + i];
      const a = above ? Math.max(u, h) : u;
      const b = above ? u : Math.min(u, h);
      top += `${i ? "L" : "M"}${X(priceAt(i)).toFixed(1)},${Y(a).toFixed(1)}`;
      bot = `L${X(priceAt(i)).toFixed(1)},${Y(b).toFixed(1)}` + bot;
    }
    return `${top}${bot}Z`;
  };

  /* ── crosshair ── */
  const [hover, setHover] = useState<{ px: number; price: number } | null>(null);
  const mx = useMotionValue(0);
  const sx = useSpring(mx, reduce ? { stiffness: 10000, damping: 1000 } : { stiffness: 700, damping: 50, mass: 0.6 });
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = Math.min(Math.max(e.clientX - r.left, M.l), M.l + iw);
    if (!hover) sx.jump(px);
    mx.set(px);
    setHover({ px, price: lo + ((px - M.l) / iw) * (hi - lo) });
  };

  /* ── shock simulator ── */
  const [shock, setShock] = useState<{ kind: ShockKind; n: number } | null>(initialShock ? { kind: initialShock, n: 1 } : null);
  const [shockPx, setShockPx] = useState<number | null>(null);
  const [liqHit, setLiqHit] = useState(false);
  useEffect(() => {
    if (!shock) return;
    const from = perp.entry;
    const to =
      shock.kind === "crash" ? from * 0.85 : shock.kind === "squeeze" ? from * 1.15 : long ? stats.liq * 0.985 : stats.liq * 1.015;
    const ctrl = animate(from, to, {
      duration: reduce ? 0 : 2.1,
      delay: reduce ? 0 : 0.25,
      ease: [0.65, 0, 0.35, 1],
      onUpdate: (p) => {
        setShockPx(p);
        setLiqHit(long ? p <= stats.liq : p >= stats.liq);
      },
    });
    return () => ctrl.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run per shock trigger only
  }, [shock]);
  const runShock = (kind: ShockKind) => {
    setLiqHit(false);
    setShock((s) => ({ kind, n: (s?.n ?? 0) + 1 }));
  };
  const clearShock = () => {
    setShock(null);
    setShockPx(null);
    setLiqHit(false);
  };

  const scenarioWins = (kind: ShockKind, price: number) => {
    if (!hedge) return false;
    if (kind === "yes") return hedge.side === "yes";
    if (kind === "no") return hedge.side === "no";
    return ev ? hedgedAt(perp, hedge, price) - perpPnl(perp, price) > 0 : true;
  };
  const shockVals =
    shock && shockPx != null
      ? (() => {
          const u = perpPnl(perp, shockPx);
          const h = hedge ? u + hedgePnl(hedge, scenarioWins(shock.kind, shockPx)) : u;
          return { price: shockPx, u, h, saved: h - u };
        })()
      : null;

  const emph = shock?.kind === "yes" ? "yes" : shock?.kind === "no" ? "no" : "linked";
  const xt = niceTicks(lo, hi, Math.max(4, Math.floor(iw / 110)));
  const yt = niceTicks(ymin, ymax, Math.max(3, Math.floor(ih / 70)));

  // zones (pixel space)
  const liqX = X(xLiq);
  const shieldX = Number.isFinite(xShield) ? X(xShield) : null;
  const dangerFrom = long ? M.l : liqX;
  const dangerTo = long ? liqX : M.l + iw;
  const clampX = (x: number) => Math.min(Math.max(x, M.l), M.l + iw);

  const hv = hover
    ? {
        u: perpPnl(perp, hover.price),
        lin: hedgedAt(perp, hedge, hover.price),
        yes: hedge ? perpPnl(perp, hover.price) + hedgePnl(hedge, hedge.side === "yes") : perpPnl(perp, hover.price),
        no: hedge ? perpPnl(perp, hover.price) + hedgePnl(hedge, hedge.side === "no") : perpPnl(perp, hover.price),
      }
    : null;
  const hudLeft = hover ? hover.px > size.w * 0.62 : false;

  const adverse: ShockKind = long ? "crash" : "squeeze";

  return (
    <div className="panel flex h-full min-h-0 flex-col">
      {/* header */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 lg:h-9 lg:flex-nowrap lg:py-0">
        <span className="lbl shrink-0 whitespace-nowrap !text-[#a0a0ac]">Payoff @ Expiry</span>
        <span className="num shrink-0 text-[10.5px] whitespace-nowrap text-ink">({symbol})</span>
        <span className="hidden min-w-0 truncate text-[10.5px] text-muted 2xl:block">{eventLabel ? `hedge · ${eventLabel}` : "no hedge selected"}</span>
        <div className="ml-auto flex max-w-full items-center gap-1 max-lg:-mx-3 max-lg:w-[calc(100%+24px)] max-lg:overflow-x-auto max-lg:px-3 max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden">
          {(["crash", "squeeze", "yes", "no"] as ShockKind[]).map((k) => {
            const on = shock?.kind === k;
            return (
              <motion.button
                key={k}
                whileTap={{ scale: 0.97 }}
                onClick={() => runShock(k)}
                disabled={!hedge && (k === "yes" || k === "no")}
                className={`relative h-6 shrink-0 px-2 text-[9.5px] font-semibold tracking-[0.12em] whitespace-nowrap transition-colors disabled:opacity-30 ${on ? "text-black" : "text-muted hover:text-ink"}`}
              >
                {on && <motion.span layoutId="shock-chip" transition={SPRING} className="absolute inset-0 -z-0 bg-amber" style={{ borderRadius: 1 }} />}
                <span className="relative">{SHOCK_LABEL[k]}</span>
              </motion.button>
            );
          })}
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => runShock(adverse)}
            className="ml-1 flex h-6 shrink-0 items-center gap-1.5 border border-amber/60 whitespace-nowrap max-lg:order-first max-lg:mr-1 max-lg:ml-0 bg-amber/10 px-2.5 text-[9.5px] font-bold tracking-[0.14em] text-amber hover:bg-amber/20"
          >
            <Zap className="h-3 w-3" /> <span className="hidden sm:inline">SIMULATE EVENT </span>SHOCK
          </motion.button>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid shrink-0 grid-cols-3 border-b border-line lg:grid-cols-6">
        <Kpi k="Unhedged worst" v={<Rolling value={stats.worstU} format={(n) => fmtUsd(n)} className="text-crimson" />} sub={`liq @ $${fmtNum(stats.liq, d)}`} />
        <Kpi
          k={stats.linked ? "Hedged worst" : "Hedged · if event pays"}
          v={<Rolling value={stats.worstH} format={(n) => fmtUsd(n)} className={hedge ? "text-ink" : "text-dim"} />}
          sub={hedge ? `${(stats.lossCut * 100).toFixed(1)}% loss cut` : "select a hedge"}
        />
        <Kpi
          k="Worst-case saved"
          v={<Rolling value={stats.saved} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className={stats.saved > 0 ? "text-emerald" : "text-muted"} />}
          sub={hedge ? `for ${fmtUsd(stats.cost)} premium` : "—"}
          hi
        />
        <Kpi
          k="Shield price"
          v={stats.shield ? <Rolling value={stats.shield} format={(n) => `$${fmtNum(n, d)}`} className="text-amber" /> : <span className="num text-dim">—</span>}
          sub={stats.shield ? `${((Math.abs(stats.shield - stats.liq) / perp.entry) * 100).toFixed(2)}% extra buffer` : "hedge doesn't pay by liq"}
        />
        <Kpi k="At liq · event YES" v={<Rolling value={stats.liqYes} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className={stats.liqYes >= 0 ? "text-emerald" : "text-crimson"} />} sub="combined book" />
        <Kpi k="At liq · event NO" v={<Rolling value={stats.liqNo} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className={stats.liqNo >= 0 ? "text-emerald" : "text-crimson"} />} sub="combined book" last />
      </div>

      {/* chart */}
      <div ref={wrap} className="dot-grid relative min-h-0 flex-1 overflow-hidden">
        <svg width={size.w} height={size.h} className="absolute inset-0 block touch-none select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <pattern id="scan-crimson" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="2" height="8" fill="#ff3b5c" opacity="0.16" />
              {!reduce && <animate attributeName="x" from="0" to="8" dur="1.4s" repeatCount="indefinite" />}
            </pattern>
            <pattern id="scan-amber" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="1.5" height="6" fill="#f59e0b" opacity="0.28" />
              {!reduce && <animate attributeName="x" from="0" to="6" dur="0.9s" repeatCount="indefinite" />}
            </pattern>
            <linearGradient id="g-saved" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#00e676" stopOpacity="0.22" />
              <stop offset="1" stopColor="#00e676" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* grid */}
          {yt.map((v) => (
            <g key={`y${v}`}>
              <line x1={M.l} x2={M.l + iw} y1={Y(v)} y2={Y(v)} stroke={v === 0 ? "#2e2e36" : C.grid} />
              <text x={M.l - 8} y={Y(v) + 3} textAnchor="end" className="num" fontSize="10" fill={v === 0 ? "#a0a0ac" : C.axis}>
                {compactUsd(v)}
              </text>
            </g>
          ))}
          {xt.map((v) => (
            <g key={`x${v}`}>
              <line x1={X(v)} x2={X(v)} y1={M.t} y2={M.t + ih} stroke={C.grid} />
              <text x={X(v)} y={M.t + ih + 17} textAnchor="middle" className="num" fontSize="10" fill={C.axis}>
                {fmtNum(v, v >= 1000 ? 0 : 2)}
              </text>
            </g>
          ))}
          <line x1={M.l} x2={M.l + iw} y1={Y(0)} y2={Y(0)} stroke="#34343c" />

          {/* danger + shield zones */}
          {dangerTo > dangerFrom && (
            <g>
              <rect x={clampX(dangerFrom)} y={M.t} width={Math.max(0, clampX(dangerTo) - clampX(dangerFrom))} height={ih} fill="#ff3b5c" opacity="0.035" />
              <rect x={clampX(dangerFrom)} y={M.t} width={Math.max(0, clampX(dangerTo) - clampX(dangerFrom))} height={ih} fill="url(#scan-crimson)" opacity="0.55" />
            </g>
          )}
          {shieldX != null && (
            <g>
              <rect x={clampX(Math.min(liqX, shieldX))} y={M.t} width={Math.abs(clampX(liqX) - clampX(shieldX))} height={ih} fill="#000" />
              <rect x={clampX(Math.min(liqX, shieldX))} y={M.t} width={Math.abs(clampX(liqX) - clampX(shieldX))} height={ih} fill="url(#scan-amber)" />
              <text x={(clampX(liqX) + clampX(shieldX)) / 2} y={M.t + 12} textAnchor="middle" fontSize="9" fontWeight="700" letterSpacing="1.6" fill="#f59e0b">
                SHIELD
              </text>
            </g>
          )}

          {/* saved / premium bands between curves */}
          {hedge && (
            <>
              <path d={band(true)} fill="url(#g-saved)" />
              <path d={band(false)} fill="#ff3b5c" opacity="0.05" />
            </>
          )}

          {/* reference lines */}
          <line x1={X(xEntry)} x2={X(xEntry)} y1={M.t} y2={M.t + ih} stroke="#6b6b78" strokeDasharray="3 4" />
          <text x={X(xEntry) + 5} y={M.t + 12} fontSize="9" fontWeight="600" letterSpacing="1.2" fill="#8a8a96">
            ENTRY ${fmtNum(xEntry, d)}
          </text>
          {Number.isFinite(xStrike) && X(xStrike) > M.l && X(xStrike) < M.l + iw && (
            <g>
              <line x1={X(xStrike)} x2={X(xStrike)} y1={M.t} y2={M.t + ih} stroke="#f59e0b" strokeDasharray="1 3" opacity="0.8" />
              <text x={X(xStrike) + 5} y={M.t + 26} fontSize="9" fontWeight="600" letterSpacing="1.2" fill="#f59e0b">
                STRIKE ${fmtNum(xStrike, d > 2 ? 2 : 0)}
              </text>
            </g>
          )}
          {shieldX != null && <line x1={shieldX} x2={shieldX} y1={M.t} y2={M.t + ih} stroke="#00e676" strokeDasharray="4 3" opacity="0.7" />}

          {/* curves */}
          {hedge && (
            <>
              <motion.path d={path(1)} fill="none" stroke={C.yes} strokeWidth={emph === "yes" ? 2 : 1.1} strokeDasharray="5 4" animate={{ opacity: emph === "yes" ? 1 : emph === "no" ? 0.15 : 0.45 }} />
              <motion.path d={path(2)} fill="none" stroke={C.no} strokeWidth={emph === "no" ? 2 : 1.1} strokeDasharray="5 4" animate={{ opacity: emph === "no" ? 1 : emph === "yes" ? 0.15 : 0.45 }} />
            </>
          )}
          <motion.path
            d={path(0)}
            fill="none"
            stroke={C.u}
            strokeWidth={1.6}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1, opacity: liqHit ? 0.55 : 0.95 }}
            transition={{ pathLength: { duration: reduce ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] } }}
          />
          {hedge && (
            <>
              <motion.path d={path(3)} fill="none" stroke={C.h} strokeWidth={6} opacity={0.12} animate={{ opacity: emph === "linked" ? 0.14 : 0.04 }} />
              <motion.path
                d={path(3)}
                fill="none"
                stroke={C.h}
                strokeWidth={2.2}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1, opacity: emph === "linked" ? 1 : 0.35 }}
                transition={{ pathLength: { duration: reduce ? 0 : 1.1, delay: reduce ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] } }}
              />
            </>
          )}

          {/* liquidation marker */}
          <line x1={liqX} x2={liqX} y1={M.t} y2={M.t + ih} stroke="#ff3b5c" strokeWidth={7} className="liq-glow" opacity={0.3} />
          <line x1={liqX} x2={liqX} y1={M.t} y2={M.t + ih} stroke="#ff3b5c" strokeWidth={1} strokeDasharray="4 3" />
          <path d={`M${liqX - 5},${M.t - 7} L${liqX + 5},${M.t - 7} L${liqX},${M.t} Z`} fill="#ff3b5c" />

          {/* shock cursor */}
          {shockVals && (
            <g>
              <line x1={X(shockVals.price)} x2={X(shockVals.price)} y1={M.t} y2={M.t + ih} stroke="#f59e0b" strokeWidth={1.2} />
              <line x1={X(shockVals.price)} x2={X(shockVals.price)} y1={M.t} y2={M.t + ih} stroke="#f59e0b" strokeWidth={8} opacity={0.12} />
              <circle cx={X(shockVals.price)} cy={Y(shockVals.u)} r={4.5} fill="#000" stroke={C.u} strokeWidth={2} />
              {hedge && <circle cx={X(shockVals.price)} cy={Y(shockVals.h)} r={4.5} fill="#000" stroke={C.h} strokeWidth={2} />}
              {hedge && Math.abs(Y(shockVals.h) - Y(shockVals.u)) > 6 && (
                <line x1={X(shockVals.price)} x2={X(shockVals.price)} y1={Y(shockVals.u)} y2={Y(shockVals.h)} stroke="#00e676" strokeWidth={2.5} opacity={0.6} />
              )}
            </g>
          )}
          <AnimatePresence>
            {liqHit && shock && (
              <motion.circle
                key={`sw${shock.n}`}
                cx={liqX}
                cy={Y(-perp.collateral)}
                fill="none"
                stroke="#ff3b5c"
                strokeWidth={2}
                initial={{ r: 4, opacity: 0.9 }}
                animate={{ r: 70, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
            )}
          </AnimatePresence>

          {/* crosshair */}
          {hover && hv && (
            <>
              <motion.g style={{ x: sx }}>
                <line x1={0} x2={0} y1={M.t} y2={M.t + ih} stroke="#f4f4f6" strokeWidth={1} opacity={0.9} />
                <line x1={0} x2={0} y1={M.t} y2={M.t + ih} stroke="#f4f4f6" strokeWidth={6} opacity={0.05} />
                <rect x={-34} y={M.t + ih + 4} width={68} height={16} fill="#f4f4f6" />
                <text x={0} y={M.t + ih + 15.5} textAnchor="middle" className="num" fontSize="10" fontWeight="700" fill="#000">
                  {fmtNum(hover.price, d)}
                </text>
              </motion.g>
              <circle cx={hover.px} cy={Y(hv.u)} r={3.5} fill="#000" stroke={C.u} strokeWidth={1.8} />
              {hedge && <circle cx={hover.px} cy={Y(hv.lin)} r={3.5} fill="#000" stroke={C.h} strokeWidth={1.8} />}
            </>
          )}
        </svg>

        {/* liquidation tag */}
        <motion.div
          className="pointer-events-none absolute border border-crimson/60 bg-[#1a0509] px-2 py-1 text-center"
          style={{ top: M.t + ih * 0.66, left: 0 }}
          animate={{ x: Math.min(Math.max(liqX - 52, M.l), size.w - 112) }}
          transition={reduce ? { duration: 0 } : SPRING}
        >
          <div className="text-[8.5px] font-bold tracking-[0.18em] text-crimson">LIQUIDATION</div>
          <Rolling value={stats.liq} format={(n) => `$${fmtNum(n, d)}`} className="text-[12px] font-semibold text-crimson" flash={false} />
        </motion.div>

        {/* legend */}
        <div className="pointer-events-none absolute bottom-[34px] grid grid-cols-2 items-center gap-x-3 gap-y-1 border border-line bg-black/80 px-2.5 py-1.5 text-[9px] font-semibold tracking-[0.1em] whitespace-nowrap text-muted max-lg:right-3 lg:flex lg:gap-4 lg:text-[9.5px] lg:tracking-[0.12em]" style={{ left: M.l + 10 }}>
          <Leg c={C.u} t="UNHEDGED" />
          {hedge && <Leg c={C.h} t={ev ? "HEDGED (PERP + EVENT)" : "HEDGED (IF EVENT PAYS)"} short="HEDGED" thick />}
          {hedge && <Leg c={C.yes} t="EVENT = YES" dash />}
          {hedge && <Leg c={C.no} t="EVENT = NO" dash />}
        </div>

        {/* crosshair HUD */}
        <AnimatePresence>
          {hover && hv && (
            <motion.div
              key="hud"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.12 }}
              className="pointer-events-none absolute top-[28px] left-0 w-[214px]"
              style={{ x: sx }}
            >
              <div className={`border border-[#34343c] bg-black/95 shadow-[0_16px_40px_-16px_#000] ${hudLeft ? "-translate-x-[226px]" : "translate-x-[12px]"}`}>
                <div className="flex items-center justify-between border-b border-line px-2.5 py-1.5">
                  <span className="lbl">Underlying price</span>
                  <span className="num text-[12px] font-semibold text-ink">${fmtNum(hover.price, d)}</span>
                </div>
                <div className="space-y-1 px-2.5 py-2 text-[11px]">
                  <HudRow k="Unhedged PnL" v={hv.u} c="text-crimson" />
                  {hedge && <HudRow k={ev ? "Hedged PnL" : "Hedged (pays)"} v={hv.lin} c="text-emerald" />}
                  {hedge && <HudRow k="Hedged · YES" v={hv.yes} c="text-[#e8e8ee]" />}
                  {hedge && <HudRow k="Hedged · NO" v={hv.no} c="text-amber" />}
                  <div className="my-1 h-px bg-line" />
                  <HudRow k="Shield delta" v={hv.lin - hv.u} c={hv.lin - hv.u >= 0 ? "text-emerald" : "text-crimson"} bold />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* stress-test HUD */}
        <AnimatePresence>
          {shock && shockVals && (
            <motion.div
              key="shock"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="absolute top-[28px] w-[280px] border border-amber/50 bg-black/95"
              style={{ left: M.l + 10 }}
            >
              <div className="flex items-center justify-between border-b border-amber/30 bg-amber/10 px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-[9.5px] font-bold tracking-[0.16em] text-amber">
                  <Activity className="h-3 w-3" /> STRESS · {SHOCK_LABEL[shock.kind]}
                </span>
                <button onClick={clearShock} className="text-amber/70 hover:text-amber" aria-label="Close stress test">
                  <XIcon className="h-3 w-3" />
                </button>
              </div>
              <div className="space-y-1 px-2.5 py-2 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-muted">{SYMBOL_BASE(symbol)} price</span>
                  <Rolling value={shockVals.price} format={(n) => `$${fmtNum(n, d)}`} className="font-semibold text-ink" flash={false} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">Unhedged</span>
                  <span className="flex items-center gap-1.5">
                    <AnimatePresence>
                      {liqHit && (
                        <motion.span
                          initial={{ scale: 1.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: "spring", stiffness: 500, damping: 18 }}
                          className="border border-crimson bg-crimson px-1 text-[8.5px] font-bold tracking-[0.14em] text-black"
                        >
                          LIQUIDATED
                        </motion.span>
                      )}
                    </AnimatePresence>
                    <Rolling value={shockVals.u} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className="text-crimson" flash={false} />
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Hedged{shock.kind === "yes" || shock.kind === "no" ? ` (${shock.kind.toUpperCase()})` : ""}</span>
                  <Rolling value={shockVals.h} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className="text-emerald" flash={false} />
                </div>
                <div className="mt-1 flex items-end justify-between border-t border-line pt-1.5">
                  <span className="lbl !text-emerald">PnL saved</span>
                  <Rolling value={shockVals.saved} format={(n) => `${n >= 0 ? "+" : "-"}$${fmtNum(Math.abs(n), 2)}`} className={`text-[17px] font-bold ${shockVals.saved >= 0 ? "text-emerald" : "text-crimson"}`} flash={false} />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="pointer-events-none absolute right-3 bottom-[34px] border border-line bg-black/80 px-2 py-1 text-[9.5px] text-muted max-lg:hidden">
          Payoff per position · {fmtUsd(perp.collateral, 0)} @ {perp.leverage}x · excludes funding
        </div>
      </div>
    </div>
  );
}

const SYMBOL_BASE = (s: string) => s.replace("-PERP", "");

function Kpi({ k, v, sub, hi, last }: { k: string; v: React.ReactNode; sub: string; hi?: boolean; last?: boolean }) {
  return (
    <div className={`relative min-w-0 px-3 py-2 ${last ? "" : "border-r border-line"} ${hi ? "bg-emerald/[0.035]" : ""}`}>
      {hi && <span className="absolute inset-x-0 top-0 h-px bg-emerald/60" />}
      <div className="lbl truncate !text-[9px]">{k}</div>
      <div className="mt-1 text-[15px] leading-none font-semibold">{v}</div>
      <div className="num mt-1 truncate text-[9.5px] text-dim">{sub}</div>
    </div>
  );
}

function Leg({ c, t, short, dash, thick }: { c: string; t: string; short?: string; dash?: boolean; thick?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="18" height="4">
        <line x1="0" x2="18" y1="2" y2="2" stroke={c} strokeWidth={thick ? 2.4 : 1.6} strokeDasharray={dash ? "4 3" : undefined} />
      </svg>
      {short ? (
        <>
          <span className="lg:hidden">{short}</span>
          <span className="max-lg:hidden">{t}</span>
        </>
      ) : (
        t
      )}
    </span>
  );
}

function HudRow({ k, v, c, bold }: { k: string; v: number; c: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{k}</span>
      <span className={`num ${c} ${bold ? "font-bold" : ""}`}>
        {v >= 0 ? "+" : "-"}${fmtNum(Math.abs(v), 2)}
      </span>
    </div>
  );
}
