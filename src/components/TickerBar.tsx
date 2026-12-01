"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useWallet } from "@solana/wallet-adapter-react";
import { Check, ChevronDown, Copy, Droplets, ExternalLink, KeyRound, Loader2, RefreshCw, X } from "lucide-react";
import { useAegisWallet } from "./wallet/AegisWallet";
import { solscanAccount, type PerpSymbol } from "@/lib/constants";
import { short } from "@/lib/format";
import { fmtNum, priceDecimals } from "@/lib/payoff";
import type { PerpTicker } from "@/lib/types";
import { Rolling } from "./ui/Rolling";
import { LiveDot, SPRING, Segmented } from "./ui/primitives";

export default function TickerBar({
  tickers,
  selected,
  onSelect,
  feedOk,
}: {
  tickers: PerpTicker[] | null;
  selected: PerpSymbol;
  onSelect: (s: PerpSymbol) => void;
  feedOk: boolean;
}) {
  const w = useAegisWallet();
  const adapter = useWallet();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [hideMsg, setHideMsg] = useState<string | null>(null);

  const copy = (s: string) => {
    navigator.clipboard.writeText(s);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const statusTone = w.status === "ready" ? "emerald" : w.status === "funding" || w.status === "loading" ? "amber" : "crimson";
  const rawMsg = w.message ?? (w.status === "needs-sol" ? "This wallet needs devnet SOL for fees." : null);
  // Public devnet RPC throttling surfaces as raw JSON-RPC errors: show a human line instead.
  const msg = !rawMsg
    ? null
    : /429|Too Many Requests|rate.?limit(?!ed\b)/i.test(rawMsg) && !/drip limit/i.test(rawMsg)
      ? "Devnet RPC is busy: retrying automatically."
      : rawMsg.replace(/rate_limited/g, "rate limited, retry in a minute");
  const showMsg = !!msg && hideMsg !== msg;

  // Success / info toasts auto-dismiss; "needs SOL" stays until resolved.
  useEffect(() => {
    if (!msg || w.status === "needs-sol" || w.status === "funding") return;
    const id = setTimeout(() => setHideMsg(msg), 6000);
    return () => clearTimeout(id);
  }, [msg, w.status]);

  return (
    <>
    <header className="panel relative z-30 hidden h-[42px] items-stretch lg:flex">
      {/* wordmark */}
      <div className="flex shrink-0 items-center gap-2.5 border-r border-line pr-4 pl-3.5">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M12 2 3 6v6c0 5 3.8 8.9 9 10 5.2-1.1 9-5 9-10V6l-9-4Z" stroke="#00e676" strokeWidth="1.6" />
          <path d="M12 6.5v11M7.5 12h9" stroke="#00e676" strokeWidth="1.2" opacity=".55" />
        </svg>
        <span className="text-[15px] font-[800] tracking-[0.32em] text-ink">AEGIS</span>
        <LiveDot />
      </div>

      {/* tickers */}
      <div className="flex min-w-0 items-stretch overflow-x-auto scroll-thin">
        {(tickers ?? [null, null, null]).map((t, i) => {
          if (!t)
            return (
              <div key={i} className="flex w-[196px] items-center border-r border-line px-3.5">
                <div className="h-2.5 w-28 animate-pulse bg-line" />
              </div>
            );
          const on = t.symbol === selected;
          const up = t.change24hPct >= 0;
          const d = priceDecimals(t.markPrice);
          return (
            <button
              key={t.symbol}
              onClick={() => onSelect(t.symbol)}
              className={`group relative flex shrink-0 flex-col justify-center border-r border-line px-3.5 text-left transition-colors ${on ? "bg-panel-2" : "hover:bg-panel-2/60"}`}
            >
              <div className="flex items-center gap-2 leading-none">
                <span className={`text-[10px] font-semibold tracking-[0.14em] ${on ? "text-ink" : "text-muted"}`}>{t.symbol}</span>
                <span className="num text-[9.5px] text-dim">{t.maxLeverage}x</span>
              </div>
              <div className="mt-[3px] flex items-center gap-2 leading-none">
                <Rolling value={t.markPrice} format={(n) => `$${fmtNum(n, d)}`} className="text-[13px] font-semibold text-ink" />
                <span className={`num text-[10.5px] ${up ? "text-emerald" : "text-crimson"}`}>
                  {up ? "▲" : "▼"} {Math.abs(t.change24hPct).toFixed(2)}%
                </span>
                <span className="num text-[9.5px] text-dim">
                  F <span className={t.fundingLong <= 0 ? "text-emerald/80" : "text-crimson/80"}>{(t.fundingLong * 100).toFixed(4)}%</span>
                </span>
              </div>
              {on && <motion.span layoutId="ticker-active" transition={SPRING} className="absolute inset-x-0 bottom-0 h-px bg-emerald shadow-[0_0_10px_#00e676]" />}
            </button>
          );
        })}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2 border-l border-line pr-2 pl-3">
        <span className="hidden items-center gap-1.5 border border-line px-2 py-[5px] lg:flex">
          <LiveDot tone={feedOk ? "emerald" : "crimson"} />
          <span className="text-[9.5px] font-semibold tracking-[0.16em] text-ink">DEVNET {feedOk ? "LIVE" : "OFFLINE"}</span>
        </span>

        <Segmented
          id="wallet-mode"
          size="sm"
          className="w-[148px]"
          value={w.mode}
          onChange={(m) => w.setMode(m)}
          options={[
            { value: "burner", label: "Burner", tone: "ink" },
            { value: "adapter", label: "Wallet", tone: "ink" },
          ]}
        />

        {w.publicKey && (
          <div className="flex h-[26px] items-center gap-2.5 border border-line-2 bg-panel-2 px-2.5 text-[10.5px]">
            <LiveDot tone={statusTone} />
            <a href={solscanAccount(w.publicKey.toBase58())} target="_blank" rel="noreferrer" className="num text-ink hover:text-emerald">
              {short(w.publicKey.toBase58())}
            </a>
            <button onClick={() => copy(w.publicKey!.toBase58())} className="text-muted hover:text-ink" title="Copy address">
              {copied ? <Check className="h-3 w-3 text-emerald" /> : <Copy className="h-3 w-3" />}
            </button>
            <span className="h-3 w-px bg-line-2" />
            <Bal k="SOL" v={w.balances?.sol} d={3} warn={!!w.balances && w.balances.sol < 0.003} />
            <Bal k="mUSDC" v={w.balances?.usdc} d={2} />
            <Bal k="dUSDT" v={w.balances?.dusdt} d={0} />
            <motion.button
              whileTap={{ scale: 0.95 }}
              disabled={busy || w.status === "funding"}
              onClick={async () => {
                setBusy(true);
                setHideMsg(null);
                await w.fund().finally(() => setBusy(false));
              }}
              className="flex items-center gap-1 border border-emerald/40 px-1.5 py-px text-[9.5px] font-semibold tracking-[0.12em] text-emerald hover:bg-emerald/10 disabled:opacity-50"
              title="Fund: 1,000 mUSDC (pm-AMM faucet) + 0.015 devnet SOL (AEGIS drip)"
            >
              {busy || w.status === "funding" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Droplets className="h-3 w-3" />} DRIP
            </motion.button>
            <button onClick={() => w.refresh()} className="text-muted hover:text-ink" title="Refresh balances">
              <RefreshCw className="h-3 w-3" />
            </button>
            {w.mode === "burner" && (
              <button onClick={() => setShowKey((s) => !s)} className={showKey ? "text-amber" : "text-muted hover:text-amber"} title="Export / reset burner">
                <KeyRound className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
        {w.mode === "adapter" && <WalletMultiButton />}
      </div>

    </header>

      {/* ───── mobile header (< lg): two compact rows, nothing wider than the viewport ───── */}
      <header className="panel relative z-30 w-full max-w-[100vw] border-b border-line lg:hidden">
        <div className="flex h-11 min-w-0 items-center gap-2 px-3">
          <div className="flex shrink-0 items-center gap-2">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M12 2 3 6v6c0 5 3.8 8.9 9 10 5.2-1.1 9-5 9-10V6l-9-4Z" stroke="#00e676" strokeWidth="1.7" />
              <path d="M12 6.5v11M7.5 12h9" stroke="#00e676" strokeWidth="1.2" opacity=".55" />
            </svg>
            <span className="text-[13px] font-[800] tracking-[0.24em] text-ink">AEGIS</span>
            <span className="hidden min-[400px]:inline-flex">
              <LiveDot tone={feedOk ? "emerald" : "crimson"} />
            </span>
          </div>
          <MarketPill tickers={tickers} selected={selected} onSelect={onSelect} />
          <Segmented
            id="wallet-mode-m"
            size="sm"
            className="ml-auto w-[112px] shrink-0 [&_button]:!text-[9px] [&_button]:!tracking-[0.08em]"
            value={w.mode}
            onChange={(m) => w.setMode(m)}
            options={[
              { value: "burner", label: "Burner", tone: "ink" },
              { value: "adapter", label: "Wallet", tone: "ink" },
            ]}
          />
        </div>
        <div className="flex h-9 min-w-0 items-center gap-2 border-t border-line px-3 text-[10.5px]">
          {w.publicKey ? (
            <>
              <LiveDot tone={statusTone} />
              <a href={solscanAccount(w.publicKey.toBase58())} target="_blank" rel="noreferrer" className="num shrink-0 text-ink">
                {short(w.publicKey.toBase58())}
              </a>
              <span className="h-3 w-px shrink-0 bg-line-2" />
              <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                <Bal k="SOL" v={w.balances?.sol} d={3} warn={!!w.balances && w.balances.sol < 0.003} />
                <Bal k="mUSDC" v={w.balances?.usdc} d={2} />
                <span className="hidden min-[400px]:flex">
                  <Bal k="dUSDT" v={w.balances?.dusdt} d={0} />
                </span>
              </div>
              <motion.button
                whileTap={{ scale: 0.94 }}
                disabled={busy || w.status === "funding"}
                onClick={async () => {
                  setBusy(true);
                  setHideMsg(null);
                  await w.fund().finally(() => setBusy(false));
                }}
                className="flex h-6 shrink-0 items-center gap-1 border border-emerald/40 px-1.5 text-[9.5px] font-semibold tracking-[0.12em] text-emerald active:bg-emerald/10 disabled:opacity-50"
                aria-label="Fund wallet"
              >
                {busy || w.status === "funding" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Droplets className="h-3 w-3" />} DRIP
              </motion.button>
              <button onClick={() => w.refresh()} className="flex h-6 w-5 shrink-0 items-center justify-center text-muted" aria-label="Refresh balances">
                <RefreshCw className="h-3 w-3" />
              </button>
              {w.mode === "burner" && (
                <button onClick={() => setShowKey((s) => !s)} className={`flex h-6 w-5 shrink-0 items-center justify-center ${showKey ? "text-amber" : "text-muted"}`} aria-label="Export / reset burner">
                  <KeyRound className="h-3 w-3" />
                </button>
              )}
            </>
          ) : (
            <span className="lbl">Connect a devnet wallet</span>
          )}
          {w.mode === "adapter" && (
            <div className="ml-auto shrink-0">
              <WalletMultiButton />
            </div>
          )}
        </div>
      </header>

      {/* toasts / popovers under the bar */}
      <div className="pointer-events-none fixed top-[88px] right-3 left-3 z-[60] flex max-w-[calc(100vw-24px)] flex-col items-stretch gap-1.5 sm:left-auto sm:right-4 sm:w-[340px] sm:max-w-sm lg:top-[46px] lg:right-2 lg:w-[326px]">
        <AnimatePresence>
          {showMsg && (
            <motion.div
              key="msg"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className={`pointer-events-auto flex w-full items-start gap-2 border bg-panel-2 px-3 py-2 text-[11px] shadow-[0_12px_40px_-12px_#000] ${w.status === "needs-sol" ? "border-amber/40 text-amber" : "border-line-2 text-[#b8b8c2]"}`}
            >
              <span className="mt-[3px]">
                <LiveDot tone={w.status === "needs-sol" ? "amber" : w.status === "funding" ? "amber" : "emerald"} />
              </span>
              <div className="min-w-0 flex-1 leading-relaxed">
                <span className="line-clamp-4 break-words">{msg}</span>
                {w.status === "needs-sol" && w.publicKey && (
                  <div className="mt-1 flex flex-wrap gap-2">
                    <a
                      href="https://faucet.solana.com"
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => navigator.clipboard.writeText(w.publicKey!.toBase58())}
                      className="flex items-center gap-1 text-ink underline-offset-2 hover:underline"
                    >
                      faucet.solana.com (address copied) <ExternalLink className="h-3 w-3" />
                    </a>
                    {w.mode === "burner" && adapter.publicKey && (
                      <button onClick={() => w.topUpBurnerFromWallet(0.05).catch((e) => alert(e.message))} className="border border-line-2 px-1.5 text-ink hover:bg-white/5">
                        Top up 0.05 SOL from {short(adapter.publicKey.toBase58())}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button onClick={() => setHideMsg(msg)} className="text-muted hover:text-ink">
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          )}
          {showKey && w.mode === "burner" && (
            <motion.div
              key="key"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto flex w-full flex-wrap items-center gap-2 border border-line-2 bg-panel-2 px-3 py-2 text-[10.5px] text-muted"
            >
              <span className="w-full text-amber">Devnet burner. Never send real funds here.</span>
              <button onClick={() => copy(w.exportKey() ?? "")} className="border border-line-2 px-2 py-0.5 hover:text-ink">
                Copy secret key
              </button>
              <button
                onClick={() => {
                  const s = prompt("Paste a base58 devnet secret key");
                  if (s) w.importKey(s);
                }}
                className="border border-line-2 px-2 py-0.5 hover:text-ink"
              >
                Import key
              </button>
              <button onClick={() => confirm("Drop this burner and create a fresh one?") && w.reset()} className="border border-crimson/40 px-2 py-0.5 text-crimson hover:bg-crimson/10">
                New burner
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

function Bal({ k, v, d, warn }: { k: string; v: number | undefined; d: number; warn?: boolean }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className="text-[9px] font-semibold tracking-[0.12em] text-muted">{k}</span>
      {v == null ? <span className="num text-dim">—</span> : <Rolling value={v} format={(n) => fmtNum(n, d)} className={warn ? "text-crimson" : "text-ink"} />}
    </span>
  );
}

/** Mobile market switcher: compact pill + animated dropdown of the three perps. */
function MarketPill({ tickers, selected, onSelect }: { tickers: PerpTicker[] | null; selected: PerpSymbol; onSelect: (s: PerpSymbol) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  const t = tickers?.find((x) => x.symbol === selected) ?? null;
  const up = (t?.change24hPct ?? 0) >= 0;
  return (
    <div ref={ref} className="relative min-w-0">
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 min-w-0 items-center gap-1.5 border border-line-2 bg-panel-2 px-2 whitespace-nowrap"
        aria-expanded={open}
      >
        <span className="text-[9.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-ink">{selected}</span>
        {t ? (
          <Rolling value={t.markPrice} format={(n) => `$${fmtNum(n, priceDecimals(t.markPrice))}`} className="text-[11.5px] font-semibold text-ink" />
        ) : (
          <span className="h-2 w-10 animate-pulse bg-line" />
        )}
        {t && <span className={`num hidden text-[9.5px] min-[430px]:inline ${up ? "text-emerald" : "text-crimson"}`}>{up ? "▲" : "▼"}{Math.abs(t.change24hPct).toFixed(1)}%</span>}
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={SPRING} className="text-muted">
          <ChevronDown className="h-3 w-3" />
        </motion.span>
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scaleY: 0.96 }}
            animate={{ opacity: 1, y: 0, scaleY: 1 }}
            exit={{ opacity: 0, y: -4, scaleY: 0.96 }}
            transition={{ duration: 0.16 }}
            style={{ transformOrigin: "top" }}
            className="absolute top-[34px] left-0 z-50 w-[min(260px,calc(100vw-24px))] border border-line-2 bg-panel-2 shadow-[0_18px_48px_-12px_#000]"
          >
            {(tickers ?? []).map((x) => {
              const on = x.symbol === selected;
              const u = x.change24hPct >= 0;
              return (
                <button
                  key={x.symbol}
                  onClick={() => {
                    onSelect(x.symbol);
                    setOpen(false);
                  }}
                  className={`relative flex w-full items-center justify-between gap-3 border-b border-line px-3 py-2.5 text-left last:border-b-0 ${on ? "bg-panel-3" : "active:bg-panel-3"}`}
                >
                  {on && <motion.span layoutId="mkt-pill-on" transition={SPRING} className="absolute inset-y-0 left-0 w-[2px] bg-emerald shadow-[0_0_10px_#00e676]" />}
                  <span className="flex flex-col">
                    <span className={`text-[10.5px] font-semibold tracking-[0.12em] ${on ? "text-ink" : "text-muted"}`}>{x.symbol}</span>
                    <span className="num text-[9.5px] text-dim">{x.maxLeverage}x · F {(x.fundingLong * 100).toFixed(4)}%</span>
                  </span>
                  <span className="flex flex-col items-end">
                    <span className="num text-[12px] font-semibold text-ink">${fmtNum(x.markPrice, priceDecimals(x.markPrice))}</span>
                    <span className={`num text-[10px] ${u ? "text-emerald" : "text-crimson"}`}>
                      {u ? "▲" : "▼"} {Math.abs(x.change24hPct).toFixed(2)}%
                    </span>
                  </span>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
