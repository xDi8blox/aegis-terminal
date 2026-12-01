"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Transaction } from "@solana/web3.js";
import { ExternalLink, Loader2, Trash2 } from "lucide-react";
import type { L2Book, PerpTicker, PmMarketDTO, VelocityAccountDTO } from "@/lib/types";
import type { OutcomeHolding } from "@/hooks/useMarketData";
import type { TrackedPosition } from "@/hooks/useHedgeExecution";
import { useTxFeed } from "./wallet/TxFeed";
import { useAegisWallet } from "./wallet/AegisWallet";
import { PM_AMM, solscanAccount, solscanTx } from "@/lib/constants";
import { fmtNum, fmtUsd, perpMetrics, perpPnl, priceDecimals } from "@/lib/payoff";
import { ago, short, signed } from "@/lib/format";
import { Tabs } from "./ui/primitives";

type Tab = "book" | "l2" | "feed" | "velocity" | "tokens";

const rowIn = { initial: { opacity: 0, x: -6 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0 }, transition: { duration: 0.22 } };

export default function CombinedBook({
  tracked,
  onRemove,
  tickers,
  markets,
  holdings,
  velocity,
  velocityError,
  onVelocityRefresh,
  book,
}: {
  tracked: TrackedPosition[];
  onRemove: (id: string) => void;
  tickers: PerpTicker[] | null;
  markets: PmMarketDTO[] | null;
  holdings: OutcomeHolding[];
  velocity: VelocityAccountDTO | null;
  velocityError: string | null;
  onVelocityRefresh: () => void;
  book: L2Book | null;
}) {
  const [tab, setTab] = useState<Tab>("book");
  const { txs, clear } = useTxFeed();
  const tabs: { value: Tab; label: string; n?: number }[] = [
    { value: "book", label: "Positions", n: tracked.length },
    { value: "l2", label: "Live L2 Book" },
    { value: "feed", label: "On-Chain Tx Feed", n: txs.length },
    { value: "tokens", label: "Outcome Tokens", n: holdings.length },
    { value: "velocity", label: "Velocity Acct", n: velocity?.positions.length },
  ];
  const mark = (sym: string) => tickers?.find((t) => t.symbol === sym)?.markPrice ?? 0;

  return (
    <div className="panel flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-stretch overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Tabs id="ledger" tabs={tabs} value={tab} onChange={setTab} />
        {tab === "feed" && txs.length > 0 && (
          <button onClick={clear} className="mr-3 ml-auto text-[9.5px] font-semibold tracking-[0.12em] text-dim uppercase hover:text-crimson">
            clear
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="scroll-thin min-h-0 flex-1 overflow-auto">
          {tab === "book" && <BookTable tracked={tracked} mark={mark} markets={markets} onRemove={onRemove} />}
          {tab === "l2" && <L2Table book={book} />}
          {tab === "velocity" && <VelocityTab v={velocity} error={velocityError} mark={mark} onRefresh={onVelocityRefresh} />}
          {tab === "tokens" && <TokensTable holdings={holdings} />}
          {tab === "feed" && (
            <table className="w-full text-[11px]">
              <tbody>
                {txs.length === 0 && (
                  <tr>
                    <td className="p-4 text-muted">No transactions yet. Every confirmed devnet signature lands here with a Solscan link.</td>
                  </tr>
                )}
                <AnimatePresence initial={false}>
                  {txs.map((t) => (
                    <motion.tr key={t.sig} {...rowIn} className="border-b border-line hover:bg-panel-2">
                      <td className="w-[86px] px-3 py-1.5">
                        <span
                          className={`px-1.5 py-px text-[9px] font-bold tracking-[0.14em] uppercase ${
                            t.leg === "velocity" ? "bg-crimson/10 text-crimson" : t.leg === "pm-amm" ? "bg-emerald/10 text-emerald" : "bg-line text-muted"
                          }`}
                        >
                          {t.leg}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-[#d6d6dc]">
                        {t.label}
                        {t.note && <div className="line-clamp-1 text-[10px] text-amber/80">{t.note}</div>}
                      </td>
                      <td className="num px-2 py-1.5 whitespace-nowrap text-muted">{ago(t.ts)}</td>
                      <td className="px-3 py-1.5 text-right">
                        <a href={solscanTx(t.sig)} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-emerald hover:underline">
                          {short(t.sig, 5)} <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function L2Table({ book }: { book: L2Book | null }) {
  if (!book) return <div className="flex items-center gap-2 p-4 text-[11px] text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Streaming Velocity L2…</div>;
  const d = priceDecimals(book.markPrice);
  const max = Math.max(...book.bids.map((l) => l.size), ...book.asks.map((l) => l.size), 1e-9);
  const rows = Math.max(book.bids.length, book.asks.length);
  return (
    <div className="num grid grid-cols-[1fr_auto_1fr] text-[11px]">
      <div>
        <div className="flex justify-between border-b border-line px-3 py-1 text-[9px] font-semibold tracking-[0.14em] text-dim">
          <span>SIZE</span>
          <span>BID</span>
        </div>
        {Array.from({ length: rows }).map((_, i) => {
          const l = book.bids[i];
          return (
            <div key={i} className="relative flex h-[22px] items-center justify-between px-3">
              {l && <motion.span className="absolute inset-y-[3px] right-0 bg-emerald/10" animate={{ width: `${(l.size / max) * 100}%` }} transition={{ type: "spring", stiffness: 200, damping: 26 }} />}
              <span className="relative text-muted">{l ? fmtNum(l.size, 2) : ""}</span>
              <span className="relative text-emerald">{l ? fmtNum(l.price, d) : ""}</span>
            </div>
          );
        })}
      </div>
      <div className="flex w-[150px] flex-col items-center justify-center border-x border-line px-3 text-center">
        <div className="lbl !text-[9px]">Mark</div>
        <div className="mt-1 text-[16px] font-semibold text-ink">${fmtNum(book.markPrice, d)}</div>
        <div className="mt-1 text-[10px] text-muted">spread ${fmtNum(book.spreadQuote, d)}</div>
        <div className="mt-0.5 text-[9.5px] text-dim">slot {book.slot.toLocaleString()}</div>
      </div>
      <div>
        <div className="flex justify-between border-b border-line px-3 py-1 text-[9px] font-semibold tracking-[0.14em] text-dim">
          <span>ASK</span>
          <span>SIZE</span>
        </div>
        {Array.from({ length: rows }).map((_, i) => {
          const l = book.asks[i];
          return (
            <div key={i} className="relative flex h-[22px] items-center justify-between px-3">
              {l && <motion.span className="absolute inset-y-[3px] left-0 bg-crimson/10" animate={{ width: `${(l.size / max) * 100}%` }} transition={{ type: "spring", stiffness: 200, damping: 26 }} />}
              <span className="relative text-crimson">{l ? fmtNum(l.price, d) : ""}</span>
              <span className="relative text-muted">{l ? fmtNum(l.size, 2) : ""}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const TH = ({ children, right }: { children: React.ReactNode; right?: boolean }) => (
  <th className={`px-3 py-1.5 text-[10px] font-medium tracking-wider text-dim uppercase ${right ? "text-right" : "text-left"}`}>{children}</th>
);

function BookTable({
  tracked,
  mark,
  markets,
  onRemove,
}: {
  tracked: TrackedPosition[];
  mark: (s: string) => number;
  markets: PmMarketDTO[] | null;
  onRemove: (id: string) => void;
}) {
  if (tracked.length === 0)
    return <div className="p-4 text-[11px] text-muted">Execute a hedged position to see the combined perp + outcome-token book with live net PnL under each resolution.</div>;
  return (
    <table className="w-full text-[11px]">
      <thead className="sticky top-0 z-10 bg-panel">
        <tr className="border-b border-line">
          <TH>Perp</TH>
          <TH right>Entry / Mark</TH>
          <TH right>Perp uPnL</TH>
          <TH>Hedge</TH>
          <TH right>Hedge MTM</TH>
          <TH right>Net · hedge wins</TH>
          <TH right>Net · hedge loses</TH>
          <TH> </TH>
        </tr>
      </thead>
      <tbody className="num">
        {tracked.map((t) => {
          const mk = mark(t.symbol) || t.entry;
          const d = priceDecimals(t.entry);
          const params = { direction: t.direction, collateral: t.collateral, leverage: t.leverage, entry: t.entry };
          const u = perpPnl(params, mk);
          const liq = perpMetrics(params).liq;
          const live = t.hedge ? markets?.find((m) => m.pubkey === t.hedge!.market) : null;
          const sidePx = live ? (t.hedge!.side === "yes" ? live.priceYes : 1 - live.priceYes) : null;
          const mtm = t.hedge && sidePx != null ? t.hedge.tokens * sidePx - t.hedge.cost : null;
          const win = t.hedge ? u + t.hedge.tokens - t.hedge.cost : u;
          const lose = t.hedge ? u - t.hedge.cost : u;
          return (
            <motion.tr key={t.id} {...rowIn} className="border-b border-line align-top hover:bg-panel-2">
              <td className="px-3 py-2 font-sans">
                <div className="flex items-center gap-1.5">
                  <span className={t.direction === "long" ? "text-emerald" : "text-crimson"}>{t.direction.toUpperCase()}</span>
                  <span>{t.symbol}</span>
                  <span className="num text-muted">{t.leverage}x</span>
                </div>
                <div className="text-[10px] text-dim">
                  {t.perpSource === "velocity-order" && t.perpSig ? (
                    <a href={solscanTx(t.perpSig)} target="_blank" rel="noreferrer" className="text-emerald hover:underline">
                      Velocity devnet order ↗
                    </a>
                  ) : (
                    "paper · live Velocity mark"
                  )}{" "}
                  · {fmtUsd(t.collateral, 0)} · liq ${fmtNum(liq, d)}
                </div>
              </td>
              <td className="px-3 py-2 text-right">
                ${fmtNum(t.entry, d)}
                <div className="text-[10px] text-muted">${fmtNum(mk, d)}</div>
              </td>
              <td className={`px-3 py-2 text-right ${u >= 0 ? "text-emerald" : "text-crimson"}`}>{signed(u)}</td>
              <td className="max-w-[220px] px-3 py-2 font-sans">
                {t.hedge ? (
                  <>
                    <span className={t.hedge.side === "yes" ? "text-emerald" : "text-amber"}>
                      {fmtNum(t.hedge.tokens, 2)} {t.hedge.side.toUpperCase()}
                    </span>{" "}
                    <span className="text-dim">for {fmtUsd(t.hedge.cost)}</span>
                    <div className="truncate text-[10px] text-muted" title={t.hedge.name}>
                      <a href={solscanTx(t.hedge.sig)} target="_blank" rel="noreferrer" className="text-emerald hover:underline">
                        ↗
                      </a>{" "}
                      {t.hedge.name}
                    </div>
                  </>
                ) : (
                  <span className="text-dim">unhedged</span>
                )}
              </td>
              <td className={`px-3 py-2 text-right ${mtm == null ? "text-dim" : mtm >= 0 ? "text-emerald" : "text-crimson"}`}>{mtm == null ? "—" : signed(mtm)}</td>
              <td className="px-3 py-2 text-right">
                <Pill label={t.hedge ? `${t.hedge.side.toUpperCase()} RESOLVES` : "—"} v={win} />
              </td>
              <td className="px-3 py-2 text-right">
                <Pill label={t.hedge ? `${t.hedge.side === "yes" ? "NO" : "YES"} RESOLVES` : "—"} v={lose} />
              </td>
              <td className="px-2 py-2">
                <button onClick={() => onRemove(t.id)} className="text-dim hover:text-crimson" title="Remove from book (does not close on-chain)">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </motion.tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TokensTable({ holdings }: { holdings: OutcomeHolding[] }) {
  if (holdings.length === 0) return <div className="p-4 text-[11px] text-muted">No YES/NO outcome tokens in this wallet yet (read live from chain).</div>;
  return (
    <table className="w-full text-[11px]">
      <thead className="sticky top-0 z-10 bg-panel">
        <tr className="border-b border-line">
          <TH>Market</TH>
          <TH>Side</TH>
          <TH right>Tokens</TH>
          <TH right>Price</TH>
          <TH right>Mark value</TH>
          <TH right>Pays if wins</TH>
        </tr>
      </thead>
      <tbody className="num">
        {holdings.map((h) => {
          const px = h.side === "yes" ? h.market.priceYes : 1 - h.market.priceYes;
          return (
            <tr key={`${h.market.pubkey}-${h.side}`} className="border-b border-line">
              <td className="max-w-[320px] truncate px-3 py-1.5 font-sans">
                <a href={`${PM_AMM.app}/market/${h.market.marketId}`} target="_blank" rel="noreferrer" className="hover:text-emerald">
                  {h.market.name}
                </a>
              </td>
              <td className={`px-3 py-1.5 font-sans font-semibold ${h.side === "yes" ? "text-emerald" : "text-amber"}`}>{h.side.toUpperCase()}</td>
              <td className="px-3 py-1.5 text-right">{fmtNum(h.amount, 2)}</td>
              <td className="px-3 py-1.5 text-right">{(px * 100).toFixed(1)}¢</td>
              <td className="px-3 py-1.5 text-right">{fmtUsd(h.markValue)}</td>
              <td className="px-3 py-1.5 text-right text-emerald">{fmtUsd(h.amount)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function VelocityTab({ v, error, mark, onRefresh }: { v: VelocityAccountDTO | null; error: string | null; mark: (s: string) => number; onRefresh: () => void }) {
  const w = useAegisWallet();
  const feed = useTxFeed();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const act = async (body: Record<string, unknown>, key: string) => {
    if (!w.publicKey) return;
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/velocity/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, authority: w.publicKey.toBase58() }),
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error);
      if (!j.simulation.ok) throw new Error(`preflight: ${j.simulation.err}`);
      const sig = await w.signAndSend(Transaction.from(Buffer.from(j.tx, "base64")));
      feed.push({ sig, label: j.label, leg: "velocity", status: "confirmed", wallet: w.publicKey.toBase58(), note: j.simulation.note });
      setMsg(`Confirmed: ${j.label}`);
      onRefresh();
      w.refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg(/InvalidAccountForFee|AccountNotFound|insufficient/i.test(m) ? "Needs devnet SOL for fees (faucet.solana.com)." : m.slice(0, 200));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <div className="p-4 text-[11px] text-crimson">Velocity account read failed: {error}</div>;
  if (!v) return <div className="flex items-center gap-2 p-4 text-[11px] text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading Velocity devnet account…</div>;
  return (
    <div className="space-y-3 p-3.5 text-[11px]">
      <div className="num grid grid-cols-2 gap-3 sm:grid-cols-5">
        <KV k="Account" v={v.exists ? short(v.userAccount ?? "", 4) : "not initialized"} href={v.exists && v.userAccount ? solscanAccount(v.userAccount) : undefined} />
        <KV k="Collateral" v={v.collateral != null ? fmtUsd(v.collateral) : "—"} />
        <KV k="Free collateral" v={v.freeCollateral != null ? fmtUsd(v.freeCollateral) : "—"} />
        <KV k="Health" v={v.health != null ? `${v.health}%` : "—"} />
        <KV k="dUSDT in wallet" v={fmtNum(v.dUsdtWallet, 2)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button disabled={!!busy} onClick={() => act({ action: "onboard", amount: 1000 }, "onboard")} className="border border-emerald/40 px-2.5 py-1 text-emerald hover:bg-emerald/10 disabled:opacity-40">
          {busy === "onboard" ? "…" : v.exists ? "Mint + deposit 1,000 dUSDT" : "Init account + mint/deposit 1,000 dUSDT"}
        </button>
        {v.openOrders.length > 0 && (
          <button disabled={!!busy} onClick={() => act({ action: "cancel" }, "cancel")} className="border border-line-2 px-2.5 py-1 text-muted hover:text-ink disabled:opacity-40">
            {busy === "cancel" ? "…" : `Cancel ${v.openOrders.length} open order(s)`}
          </button>
        )}
        <button onClick={onRefresh} className="border border-line-2 px-2.5 py-1 text-muted hover:text-ink">
          Refresh
        </button>
      </div>
      {msg && <div className="text-[11px] text-amber">{msg}</div>}
      {v.positions.length > 0 && (
        <table className="num w-full">
          <thead>
            <tr className="border-b border-line">
              <TH>Market</TH>
              <TH right>Size</TH>
              <TH right>Entry</TH>
              <TH right>Mark</TH>
              <TH right>uPnL</TH>
              <TH> </TH>
            </tr>
          </thead>
          <tbody>
            {v.positions.map((p) => {
              const mk = mark(p.symbol);
              const u = (p.direction === "long" ? 1 : -1) * p.baseAmount * (mk - p.entryPrice);
              return (
                <tr key={p.marketIndex} className="border-b border-line">
                  <td className="px-3 py-1.5 font-sans">
                    <span className={p.direction === "long" ? "text-emerald" : "text-crimson"}>{p.direction.toUpperCase()}</span> {p.symbol}
                  </td>
                  <td className="px-3 py-1.5 text-right">{fmtNum(p.baseAmount, 4)}</td>
                  <td className="px-3 py-1.5 text-right">${fmtNum(p.entryPrice, 2)}</td>
                  <td className="px-3 py-1.5 text-right">${fmtNum(mk, 2)}</td>
                  <td className={`px-3 py-1.5 text-right ${u >= 0 ? "text-emerald" : "text-crimson"}`}>{signed(u)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <button disabled={!!busy} onClick={() => act({ action: "close", marketIndex: p.marketIndex }, `close${p.marketIndex}`)} className="border border-crimson/40 px-2 py-0.5 font-sans text-crimson hover:bg-crimson/10">
                      Close
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {v.openOrders.length > 0 && (
        <div className="text-[11px] text-muted">
          Open orders:{" "}
          {v.openOrders.map((o) => (
            <span key={o.orderId} className="num mr-2">
              #{o.orderId} {o.direction} {fmtNum(o.baseAmount, 4)}
            </span>
          ))}
        </div>
      )}
      {v.oracleStale && <div className="text-[10.5px] leading-relaxed text-amber/80">{v.oracleNote}</div>}
    </div>
  );
}

function KV({ k, v, href }: { k: string; v: string; href?: string }) {
  return (
    <div>
      <div className="font-sans text-[10px] tracking-wider text-dim uppercase">{k}</div>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="text-emerald hover:underline">
          {v}
        </a>
      ) : (
        <div>{v}</div>
      )}
    </div>
  );
}

function Pill({ label, v }: { label: string; v: number }) {
  return (
    <span className={`inline-flex items-center gap-1.5 border px-1.5 py-px ${v >= 0 ? "border-emerald/30 bg-emerald/[0.06] text-emerald" : "border-crimson/30 bg-crimson/[0.06] text-crimson"}`}>
      <span className="font-sans text-[8.5px] font-bold tracking-[0.12em] opacity-70">{label}</span>
      {signed(v)}
    </span>
  );
}
