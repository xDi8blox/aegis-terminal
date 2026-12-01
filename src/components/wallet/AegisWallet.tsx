"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { PM_AMM, RPC_URL } from "@/lib/constants";
import {
  type Balances,
  createBurnerClient,
  exportBurner,
  getBalances,
  importBurner,
  loadOrCreateBurner,
  requestPmFaucet,
  requestSolDrip,
  resetBurner,
  tryAirdrop,
  waitForSol,
} from "@/lib/burner";
import { useTxFeed } from "./TxFeed";

export type WalletMode = "burner" | "adapter";
export type WalletStatus = "loading" | "funding" | "ready" | "needs-sol" | "error" | "disconnected";

interface Ctx {
  mode: WalletMode;
  setMode: (m: WalletMode) => void;
  publicKey: PublicKey | null;
  burnerPubkey: PublicKey | null;
  pmClient: PmAmmClient | null;
  balances: Balances | null;
  status: WalletStatus;
  message: string | null;
  refresh: () => Promise<void>;
  fund: () => Promise<void>;
  /** Fresh SOL read; in burner mode, drips more SOL first when below `minSol`. Returns the SOL balance. */
  ensureSol: (minSol: number) => Promise<number>;
  signAndSend: (tx: Transaction) => Promise<string>;
  topUpBurnerFromWallet: (sol: number) => Promise<string>;
  exportKey: () => string | null;
  importKey: (secret: string) => void;
  reset: () => void;
}

const WalletCtx = createContext<Ctx | null>(null);
const MODE_KEY = "aegis-wallet-mode";
const MIN_SOL = 0.003;

export function AegisWalletProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const adapter = useWallet();
  const anchorWallet = useAnchorWallet();
  const feed = useTxFeed();
  // Client-only component (rendered with ssr:false), so localStorage is available at init.
  const [mode, setModeState] = useState<WalletMode>(() => (localStorage.getItem(MODE_KEY) === "adapter" ? "adapter" : "burner"));
  const [burner, setBurner] = useState<Keypair | null>(() => loadOrCreateBurner());
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<WalletStatus>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const fundedOnce = useRef<string | null>(null);
  const lastAutoTopUp = useRef(0);
  const fundRef = useRef<(() => Promise<void>) | null>(null);

  const setMode = useCallback((m: WalletMode) => {
    localStorage.setItem(MODE_KEY, m);
    setModeState(m);
  }, []);

  const burnerPubkey = useMemo(() => burner?.publicKey ?? null, [burner]);
  const publicKey = mode === "burner" ? burnerPubkey : (adapter.publicKey ?? null);

  const pmClient = useMemo(() => {
    if (mode === "burner") return burner ? createBurnerClient(connection, burner) : null;
    if (!anchorWallet) return null;
    const provider = new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, PM_AMM.programId, PM_AMM.usdcMint);
  }, [mode, burner, anchorWallet, connection]);

  const refresh = useCallback(async () => {
    if (!publicKey) {
      setBalances(null);
      setStatus(mode === "adapter" ? "disconnected" : "loading");
      return;
    }
    try {
      const b = await getBalances(connection, publicKey);
      setBalances(b);
      setStatus((s) => (s === "funding" ? s : b.sol < MIN_SOL ? "needs-sol" : "ready"));
      // Burner ran low (e.g. Velocity account rent ate the first drip): top up SOL automatically.
      if (mode === "burner" && b.sol < MIN_SOL && fundedOnce.current === publicKey.toBase58() && Date.now() - lastAutoTopUp.current > 90_000) {
        lastAutoTopUp.current = Date.now();
        void fundRef.current?.();
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [publicKey, connection, mode]);

  const fund = useCallback(async () => {
    if (!publicKey) return;
    setStatus("funding");
    setMessage("Requesting 1,000 mUSDC and 0.015 devnet SOL…");
    const before = await getBalances(connection, publicKey).catch(() => null);
    const notes: string[] = [];
    const needUsdc = !before || before.usdc < 10;
    const [pm, drip] = await Promise.all([
      needUsdc ? requestPmFaucet(connection, publicKey) : Promise.resolve(null),
      requestSolDrip(publicKey),
    ]);
    if (pm) {
      if (pm.funded) {
        feed.push({ sig: pm.signature, label: `pm-AMM faucet: +${pm.usdc} mUSDC${pm.sol ? ` +${pm.sol} SOL` : ""}`, leg: "faucet", status: "confirmed", wallet: publicKey.toBase58() });
        notes.push(`+${pm.usdc} mUSDC`);
        if (!pm.sol && pm.solSkipped) notes.push(`pm-AMM faucet SOL skipped (${pm.solSkipped})`);
      } else notes.push(`pm-AMM faucet: ${pm.reason}`);
    }
    let after: Balances | null = before;
    if (drip.ok && "sig" in drip) {
      feed.push({ sig: drip.sig, label: `AEGIS drip: +${drip.amountSol} SOL`, leg: "faucet", status: "confirmed", wallet: publicKey.toBase58() });
      notes.push(`+${drip.amountSol} SOL`);
      // The transfer is confirmed: wait out lagging RPC nodes so the bar never shows a stale 0.000.
      after = await waitForSol(connection, publicKey, Math.max(MIN_SOL, drip.balanceSol - 0.001));
    } else if (drip.ok && "skipped" in drip) {
      notes.push(`SOL ready (${drip.balanceSol.toFixed(3)})`);
      after = await getBalances(connection, publicKey).catch(() => before);
    } else if (!drip.ok) {
      notes.push(`SOL drip: ${drip.reason}`);
      after = await getBalances(connection, publicKey).catch(() => before);
    }
    if (pm?.funded && after && after.usdc < 10) after = { ...after, usdc: Math.max(after.usdc, pm.usdc) };
    // The public devnet RPC faucet is closed (HTTP 410); only try airdrops on a custom RPC.
    if (after && after.sol < MIN_SOL && !RPC_URL.includes("api.devnet.solana.com")) {
      const a = await tryAirdrop(connection, publicKey);
      if (a.ok && a.sig) {
        feed.push({ sig: a.sig, label: "Devnet SOL airdrop", leg: "faucet", status: "confirmed", wallet: publicKey.toBase58() });
        notes.push("+0.5 SOL airdrop");
        after = await getBalances(connection, publicKey).catch(() => after);
      } else notes.push(`SOL airdrop: ${a.reason}`);
    }
    setBalances(after);
    if (after && after.sol < MIN_SOL) {
      setStatus("needs-sol");
      setMessage(`${notes.join(" · ")}. Wallet needs a little devnet SOL for fees: tap DRIP, use faucet.solana.com, or top up from a connected wallet.`);
    } else {
      setStatus("ready");
      setMessage(notes.length ? notes.join(" · ") : "Wallet funded");
    }
  }, [publicKey, connection, feed]);
  useEffect(() => {
    fundRef.current = fund;
  }, [fund]);

  const ensureSol = useCallback(
    async (minSol: number) => {
      if (!publicKey) return 0;
      let b = await getBalances(connection, publicKey).catch(() => null);
      if (b && b.sol >= minSol) {
        setBalances(b);
        return b.sol;
      }
      if (mode === "burner") {
        const d = await requestSolDrip(publicKey);
        if (d.ok && "sig" in d) {
          feed.push({ sig: d.sig, label: `AEGIS drip: +${d.amountSol} SOL`, leg: "faucet", status: "confirmed", wallet: publicKey.toBase58() });
          b = (await waitForSol(connection, publicKey, Math.max(MIN_SOL, d.balanceSol - 0.001))) ?? b;
        }
      }
      if (b) {
        setBalances(b);
        setStatus(b.sol < MIN_SOL ? "needs-sol" : "ready");
      }
      return b?.sol ?? 0;
    },
    [publicKey, connection, mode, feed],
  );

  // Burner: auto-fund once per key on first load (if low).
  useEffect(() => {
    if (mode !== "burner" || !burnerPubkey) return;
    const k = burnerPubkey.toBase58();
    if (fundedOnce.current === k) return;
    fundedOnce.current = k;
    (async () => {
      const b = await getBalances(connection, burnerPubkey).catch(() => null);
      if (b) setBalances(b);
      if (!b || b.usdc < 10 || b.sol < MIN_SOL) await fund();
      else setStatus("ready");
    })();
  }, [mode, burnerPubkey, connection, fund]);

  useEffect(() => {
    // Polling an external system (RPC balances): the setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 20_000);
    return () => clearInterval(id);
  }, [refresh]);

  const signAndSend = useCallback(
    async (tx: Transaction) => {
      if (mode === "burner") {
        if (!burner) throw new Error("burner not ready");
        tx.feePayer = burner.publicKey;
        if (!tx.recentBlockhash) tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
        tx.partialSign(burner);
        const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
        await connection.confirmTransaction(sig, "confirmed");
        return sig;
      }
      if (!adapter.publicKey) throw new Error("connect a wallet first");
      const sig = await adapter.sendTransaction(tx, connection, { preflightCommitment: "confirmed" });
      await connection.confirmTransaction(sig, "confirmed");
      return sig;
    },
    [mode, burner, adapter, connection],
  );

  const topUpBurnerFromWallet = useCallback(
    async (sol: number) => {
      if (!adapter.publicKey || !burnerPubkey) throw new Error("connect a wallet to top up the burner");
      const tx = new Transaction().add(
        SystemProgram.transfer({ fromPubkey: adapter.publicKey, toPubkey: burnerPubkey, lamports: Math.round(sol * LAMPORTS_PER_SOL) }),
      );
      tx.feePayer = adapter.publicKey;
      tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
      const sig = await adapter.sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      feed.push({ sig, label: `Top-up burner +${sol} SOL`, leg: "transfer", status: "confirmed", wallet: adapter.publicKey.toBase58() });
      await refresh();
      return sig;
    },
    [adapter, burnerPubkey, connection, feed, refresh],
  );

  const value: Ctx = {
    mode,
    setMode,
    publicKey,
    burnerPubkey,
    pmClient,
    balances,
    status: mode === "adapter" && !adapter.publicKey ? "disconnected" : status,
    message,
    refresh,
    fund,
    ensureSol,
    signAndSend,
    topUpBurnerFromWallet,
    exportKey: () => exportBurner(),
    importKey: (s: string) => {
      fundedOnce.current = null;
      setBurner(importBurner(s));
    },
    reset: () => {
      resetBurner();
      fundedOnce.current = null;
      setBurner(loadOrCreateBurner());
    },
  };
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}

export function useAegisWallet() {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("useAegisWallet outside provider");
  return c;
}
