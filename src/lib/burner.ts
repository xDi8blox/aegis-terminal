/**
 * Burner wallet (adapted from the pm-AMM hackathon burner kit). DEVNET ONLY: the secret key
 * lives in localStorage so judges can trade in one tap without installing anything.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { PM_AMM, VELOCITY } from "./constants";

export const BURNER_KEY = "aegis-burner-v1";

export function loadOrCreateBurner(storageKey = BURNER_KEY): Keypair {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      // corrupted: replace
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export const exportBurner = (storageKey = BURNER_KEY) => localStorage.getItem(storageKey);

export function importBurner(secretBase58: string, storageKey = BURNER_KEY): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export const resetBurner = (storageKey = BURNER_KEY) => localStorage.removeItem(storageKey);

export interface Balances {
  sol: number;
  usdc: number; // mUSDC (pm-AMM collateral)
  dusdt: number; // dUSDT in wallet (Velocity collateral, before deposit)
}

const tokenBal = (connection: Connection, mint: PublicKey, owner: PublicKey) =>
  connection
    .getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner))
    .then((b) => Number(b.value.uiAmount ?? 0))
    .catch(() => 0);

async function getBalancesDirect(connection: Connection, owner: PublicKey): Promise<Balances> {
  const [lamports, usdc, dusdt] = await Promise.all([
    connection.getBalance(owner),
    tokenBal(connection, PM_AMM.usdcMint, owner),
    tokenBal(connection, VELOCITY.dUsdtMint, owner),
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc, dusdt };
}

/**
 * Balances via the AEGIS server proxy (/api/wallet/balances: one batched read with devnet RPC
 * failover), falling back to a direct browser read. Avoids browser-side 429s on the public RPC.
 */
export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  try {
    const res = await fetch(`/api/wallet/balances?pubkey=${owner.toBase58()}`, { cache: "no-store" });
    const b = (await res.json()) as { ok?: boolean; sol?: number; usdc?: number; dusdt?: number; error?: string };
    if (res.ok && b.ok) return { sol: Number(b.sol ?? 0), usdc: Number(b.usdc ?? 0), dusdt: Number(b.dusdt ?? 0) };
    throw new Error(b.error ?? `balances ${res.status}`);
  } catch {
    return getBalancesDirect(connection, owner);
  }
}

/** Re-read balances until SOL reaches `minSol` (RPC nodes can lag a freshly confirmed transfer). */
export async function waitForSol(connection: Connection, owner: PublicKey, minSol: number, tries = 6): Promise<Balances | null> {
  let last: Balances | null = null;
  for (let i = 0; i < tries; i++) {
    last = await getBalances(connection, owner).catch(() => last);
    if (last && last.sol >= minSol) return last;
    await new Promise((r) => setTimeout(r, 900 + i * 400));
  }
  return last;
}

export type FundResult =
  | { funded: true; signature: string; usdc: number; sol: number; solSkipped?: string }
  | { funded: false; reason: string; retryAfterSecs?: number };

/** pm-AMM faucet: 1,000 mUSDC (+ devnet SOL when its reserve allows). 1 claim / wallet / hour. */
export async function requestPmFaucet(connection: Connection, owner: PublicKey): Promise<FundResult> {
  try {
    const res = await fetch(PM_AMM.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = await res.json();
    if (!res.ok) {
      const retry = Number(res.headers.get("Retry-After")) || undefined;
      return { funded: false, reason: body.error ?? `faucet ${res.status}`, retryAfterSecs: retry };
    }
    await connection.confirmTransaction(body.signature, "confirmed").catch(() => undefined);
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol ?? 0, solSkipped: body.solSkipped };
  } catch (e) {
    return { funded: false, reason: `faucet unreachable (${e instanceof Error ? e.message : String(e)})` };
  }
}

export type DripResult =
  | { ok: true; skipped: "already_funded"; balanceSol: number }
  | { ok: true; amountSol: number; balanceSol: number; sig: string; solscan: string }
  | { ok: false; reason: string; retryAfterSecs?: number };

/** AEGIS /api/drip: 0.015 devnet SOL for fees/rent, skipped if the wallet already has >= 0.01 SOL (up to 3 drips/hour). */
export async function requestSolDrip(owner: PublicKey): Promise<DripResult> {
  try {
    const res = await fetch("/api/drip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58() }),
    });
    const body = (await res.json()) as {
      ok?: boolean;
      skipped?: "already_funded";
      balanceSol?: number;
      amountSol?: number;
      sig?: string;
      solscan?: string;
      error?: string;
      retryAfterSecs?: number;
    };
    if (res.ok && body.ok && body.skipped === "already_funded") {
      return { ok: true, skipped: "already_funded", balanceSol: Number(body.balanceSol ?? 0) };
    }
    if (res.ok && body.ok && body.sig) {
      return { ok: true, amountSol: Number(body.amountSol ?? 0.015), balanceSol: Number(body.balanceSol ?? body.amountSol ?? 0.015), sig: body.sig, solscan: body.solscan ?? "" };
    }
    return {
      ok: false,
      reason: body.error ?? `drip ${res.status}`,
      retryAfterSecs: body.retryAfterSecs,
    };
  } catch (e) {
    return { ok: false, reason: `drip unreachable (${e instanceof Error ? e.message : String(e)})` };
  }
}

/** Public devnet airdrop (often closed / rate limited). Never throws. */
export async function tryAirdrop(connection: Connection, owner: PublicKey, sol = 0.5): Promise<{ ok: boolean; sig?: string; reason?: string }> {
  try {
    const sig = await connection.requestAirdrop(owner, Math.round(sol * LAMPORTS_PER_SOL));
    await connection.confirmTransaction(sig, "confirmed");
    return { ok: true, sig };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: msg.includes("faucet") || msg.includes("410") ? "public devnet airdrop is closed" : msg.split("\n")[0] };
  }
}

export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs.map(sign),
  };
}

export function createBurnerClient(connection: Connection, kp: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PM_AMM.programId, PM_AMM.usdcMint);
}
