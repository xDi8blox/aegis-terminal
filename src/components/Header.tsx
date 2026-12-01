"use client";
import { useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useWallet } from "@solana/wallet-adapter-react";
import { Check, Copy, Droplets, ExternalLink, Flame, KeyRound, RefreshCw, Shield, Wallet } from "lucide-react";
import { useAegisWallet } from "./wallet/AegisWallet";
import { solscanAccount } from "@/lib/constants";
import { short } from "@/lib/format";
import { fmtNum } from "@/lib/payoff";

export default function Header({ feedOk }: { feedOk: boolean }) {
  const w = useAegisWallet();
  const adapter = useWallet();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const copy = (s: string) => {
    navigator.clipboard.writeText(s);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const statusColor =
    w.status === "ready" ? "bg-emerald" : w.status === "funding" || w.status === "loading" ? "bg-amber" : "bg-crimson";

  return (
    <header className="border-b border-line bg-[#070a0e]/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-md border border-emerald/40 bg-emerald/10">
            <Shield className="h-4 w-4 text-emerald" strokeWidth={2.2} />
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-[0.22em]">AEGIS</div>
            <div className="text-[10px] tracking-[0.16em] text-muted uppercase">Event-Hedged Perps Terminal</div>
          </div>
        </div>

        <div className="hidden items-center gap-4 text-[11px] text-muted md:flex">
          <span className="flex items-center gap-1.5 rounded border border-amber/30 bg-amber/10 px-2 py-0.5 font-semibold tracking-wider text-amber">
            SOLANA DEVNET
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`live-dot h-1.5 w-1.5 rounded-full ${feedOk ? "bg-emerald" : "bg-crimson"}`} />
            Velocity feed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan" /> $PREDICT pm-AMM
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line-2 bg-panel p-0.5 text-[11px] font-medium">
            <button
              onClick={() => w.setMode("burner")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${w.mode === "burner" ? "bg-emerald/15 text-emerald" : "text-muted hover:text-ink"}`}
            >
              <Flame className="h-3.5 w-3.5" /> Judge mode (burner)
            </button>
            <button
              onClick={() => w.setMode("adapter")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${w.mode === "adapter" ? "bg-cyan/15 text-cyan" : "text-muted hover:text-ink"}`}
            >
              <Wallet className="h-3.5 w-3.5" /> Wallet
            </button>
          </div>

          {w.publicKey && (
            <div className="flex items-center gap-3 rounded-lg border border-line-2 bg-panel px-3 py-1.5 text-[11px]">
              <span className={`h-1.5 w-1.5 rounded-full ${statusColor}`} title={w.status} />
              <a href={solscanAccount(w.publicKey.toBase58())} target="_blank" rel="noreferrer" className="num text-ink hover:text-cyan">
                {short(w.publicKey.toBase58())}
              </a>
              <button onClick={() => copy(w.publicKey!.toBase58())} className="text-muted hover:text-ink" title="Copy address">
                {copied ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <span className="h-3 w-px bg-line-2" />
              <span className="num">
                <span className="text-muted">SOL </span>
                <span className={w.balances && w.balances.sol < 0.003 ? "text-crimson" : ""}>{w.balances ? fmtNum(w.balances.sol, 3) : "—"}</span>
              </span>
              <span className="num">
                <span className="text-muted">mUSDC </span>
                {w.balances ? fmtNum(w.balances.usdc, 2) : "—"}
              </span>
              <span className="num">
                <span className="text-muted">dUSDT </span>
                {w.balances ? fmtNum(w.balances.dusdt, 2) : "—"}
              </span>
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await w.fund().finally(() => setBusy(false));
                }}
                className="flex items-center gap-1 rounded border border-line-2 px-1.5 py-0.5 text-muted hover:border-emerald/50 hover:text-emerald disabled:opacity-50"
                title="Fund: 1,000 mUSDC (pm-AMM faucet) + 0.015 devnet SOL (AEGIS drip)"
              >
                <Droplets className="h-3 w-3" /> Faucet
              </button>
              <button onClick={() => w.refresh()} className="text-muted hover:text-ink" title="Refresh balances">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              {w.mode === "burner" && (
                <button onClick={() => setShowKey((s) => !s)} className="text-muted hover:text-amber" title="Export / reset burner">
                  <KeyRound className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          <WalletMultiButton />
        </div>
      </div>

      {(w.message || w.status === "needs-sol") && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-panel/60 px-4 py-1.5 text-[11px] text-muted">
          <span className={w.status === "needs-sol" ? "text-amber" : "text-muted"}>{w.message ?? "This wallet needs devnet SOL for fees."}</span>
          {w.status === "needs-sol" && w.publicKey && (
            <>
              <a
                href="https://faucet.solana.com"
                target="_blank"
                rel="noreferrer"
                onClick={() => navigator.clipboard.writeText(w.publicKey!.toBase58())}
                className="flex items-center gap-1 text-cyan hover:underline"
              >
                faucet.solana.com (address copied) <ExternalLink className="h-3 w-3" />
              </a>
              {w.mode === "burner" && adapter.publicKey && (
                <button
                  onClick={() => w.topUpBurnerFromWallet(0.05).catch((e) => alert(e.message))}
                  className="rounded border border-cyan/40 px-2 py-0.5 text-cyan hover:bg-cyan/10"
                >
                  Top up burner with 0.05 SOL from {short(adapter.publicKey.toBase58())}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {showKey && w.mode === "burner" && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-panel/60 px-4 py-2 text-[11px] text-muted">
          <span className="text-amber">Devnet burner. Never send real funds here.</span>
          <button onClick={() => copy(w.exportKey() ?? "")} className="rounded border border-line-2 px-2 py-0.5 hover:text-ink">
            Copy secret key (import into Phantom)
          </button>
          <button
            onClick={() => {
              const s = prompt("Paste a base58 devnet secret key");
              if (s) w.importKey(s);
            }}
            className="rounded border border-line-2 px-2 py-0.5 hover:text-ink"
          >
            Import key
          </button>
          <button
            onClick={() => confirm("Drop this burner and create a fresh one?") && w.reset()}
            className="rounded border border-crimson/40 px-2 py-0.5 text-crimson hover:bg-crimson/10"
          >
            New burner
          </button>
        </div>
      )}
    </header>
  );
}
