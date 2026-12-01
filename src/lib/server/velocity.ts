/**
 * Server-only Velocity integration. The Velocity SDK is Node-only, so the browser never
 * imports it: these helpers read accounts and BUILD unsigned transactions that the browser
 * signs with the burner keypair or the connected wallet, then sends itself.
 */
import {
  ComputeBudgetProgram,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  BASE_PRECISION,
  BN,
  BulkAccountLoader,
  PRICE_PRECISION,
  PositionDirection,
  QUOTE_PRECISION,
  TokenFaucet,
  VelocityClient,
  convertToNumber,
  getMarketOrderParams,
  getUserAccountPublicKeySync,
  initialize,
  isVariant,
  type IWallet,
} from "@velocity-exchange/sdk";
import { PERP_MARKETS, VELOCITY } from "../constants";
import type { VelocityAccountDTO } from "../types";

const SERVER_RPC = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
/** Oracle older than this many slots is treated as stale for AMM fills (devnet lazer feed). */
const STALE_SLOTS = 1_500;

initialize({ env: "devnet" });

function readOnlyWallet(authority: PublicKey): IWallet {
  const refuse = async () => {
    throw new Error("AEGIS server never signs: transactions are signed in the browser");
  };
  return { publicKey: authority, signTransaction: refuse, signAllTransactions: refuse } as unknown as IWallet;
}

interface Ctx {
  conn: Connection;
  vc: VelocityClient;
  authority: PublicKey;
  userExists: boolean;
  userAccount: PublicKey;
  oracleStale: boolean;
  oracleSlotLag: number;
}

async function withVelocity<T>(authority: PublicKey, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  const conn = new Connection(SERVER_RPC, "confirmed");
  const loader = new BulkAccountLoader(conn, "confirmed", 1_000);
  const vc = new VelocityClient({
    connection: conn,
    wallet: readOnlyWallet(authority),
    env: "devnet",
    authority,
    skipLoadUsers: true,
    perpMarketIndexes: PERP_MARKETS.map((m) => m.marketIndex),
    spotMarketIndexes: [0, 1],
    accountSubscription: { type: "polling", accountLoader: loader },
  });
  const t0 = Date.now();
  const lap = (m: string) => process.env.AEGIS_DEBUG && console.log(`[velocity] ${m} +${Date.now() - t0}ms`);
  try {
    await vc.subscribe();
    lap("subscribed");
    await loader.load();
    lap("loaded");
    const userAccount = getUserAccountPublicKeySync(VELOCITY.programId, authority, 0);
    const info = await conn.getAccountInfo(userAccount);
    const userExists = !!info;
    if (userExists) {
      await vc.addUser(0, authority);
      await loader.load();
      await vc.switchActiveUser(0, authority);
    }
    let oracleSlotLag = 0;
    try {
      const slot = await conn.getSlot("confirmed");
      const o = vc.getOracleDataForPerpMarket(0);
      oracleSlotLag = slot - o.slot.toNumber();
    } catch {
      oracleSlotLag = STALE_SLOTS + 1; // no readable oracle → treat as stale
    }
    return await fn({ conn, vc, authority, userExists, userAccount, oracleStale: oracleSlotLag > STALE_SLOTS, oracleSlotLag });
  } finally {
    await vc.unsubscribe().catch(() => undefined);
  }
}

const oracleNote = (lag: number) =>
  `Velocity devnet oracle is ${lag.toLocaleString()} slots behind (≈${Math.round((lag * 0.4) / 3600)}h). ` +
  `Orders land on-chain but the vAMM refuses fills until the devnet oracle is cranked; payoff math uses the live Velocity mainnet mark.`;

export async function readAccount(authorityStr: string): Promise<VelocityAccountDTO> {
  const authority = new PublicKey(authorityStr);
  return withVelocity(authority, async ({ conn, vc, userExists, userAccount, oracleStale, oracleSlotLag }) => {
    const ata = getAssociatedTokenAddressSync(VELOCITY.dUsdtMint, authority);
    const [lamports, dUsdt] = await Promise.all([
      conn.getBalance(authority),
      conn
        .getTokenAccountBalance(ata)
        .then((b) => Number(b.value.uiAmount ?? 0))
        .catch(() => 0),
    ]);
    const base: VelocityAccountDTO = {
      authority: authorityStr,
      exists: userExists,
      userAccount: userAccount.toBase58(),
      dUsdtWallet: dUsdt,
      sol: lamports / LAMPORTS_PER_SOL,
      positions: [],
      openOrders: [],
      oracleStale,
      oracleNote: oracleStale ? oracleNote(oracleSlotLag) : undefined,
    };
    if (!userExists) return base;
    const user = vc.getUser(0, authority);
    const safe = <T,>(f: () => T, d: T): T => {
      try {
        return f();
      } catch {
        return d;
      }
    };
    base.collateral = safe(() => convertToNumber(user.getTotalCollateral(), QUOTE_PRECISION), 0);
    base.freeCollateral = safe(() => convertToNumber(user.getFreeCollateral(), QUOTE_PRECISION), 0);
    base.health = safe(() => user.getHealth(), 100);
    base.leverage = safe(() => convertToNumber(user.getLeverage(), new BN(10_000)), 0);
    base.positions = user.getActivePerpPositions().map((p) => {
      const cfg = PERP_MARKETS.find((m) => m.marketIndex === p.marketIndex);
      const baseAmt = convertToNumber(p.baseAssetAmount, BASE_PRECISION);
      const quoteEntry = convertToNumber(p.quoteEntryAmount, QUOTE_PRECISION);
      return {
        marketIndex: p.marketIndex,
        symbol: cfg?.symbol ?? `PERP-${p.marketIndex}`,
        baseAmount: Math.abs(baseAmt),
        direction: baseAmt >= 0 ? ("long" as const) : ("short" as const),
        quoteEntry,
        entryPrice: baseAmt !== 0 ? Math.abs(quoteEntry / baseAmt) : 0,
        openOrders: p.openOrders,
      };
    });
    base.openOrders = user.getOpenOrders().map((o) => ({
      marketIndex: o.marketIndex,
      direction: isVariant(o.direction, "long") ? "long" : "short",
      baseAmount: convertToNumber(o.baseAssetAmount, BASE_PRECISION),
      price: convertToNumber(o.price, PRICE_PRECISION),
      orderId: o.orderId,
    }));
    return base;
  });
}

export type BuildRequest =
  | { action: "onboard"; authority: string; amount?: number }
  | { action: "order"; authority: string; marketIndex: number; direction: "long" | "short"; baseAmount: number }
  | { action: "close"; authority: string; marketIndex: number }
  | { action: "cancel"; authority: string; marketIndex?: number };

export interface BuildResult {
  tx: string; // base64, unsigned legacy tx (fee payer = authority)
  blockhash: string;
  lastValidBlockHeight: number;
  label: string;
  simulation: { ok: boolean; err: string | null; logs: string[]; note?: string };
  oracleStale: boolean;
  oracleNote?: string;
}

export async function buildTx(req: BuildRequest): Promise<BuildResult> {
  const authority = new PublicKey(req.authority);
  return withVelocity(authority, async ({ conn, vc, userExists, oracleStale, oracleSlotLag }) => {
    const ixs: TransactionInstruction[] = [ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 })];
    let label = "";
    if (req.action === "onboard") {
      const amount = Math.min(Math.max(req.amount ?? 1000, 10), 10_000);
      const raw = new BN(Math.round(amount * 1e6));
      const faucet = new TokenFaucet(conn, readOnlyWallet(authority), VELOCITY.faucetProgramId, VELOCITY.dUsdtMint);
      const [ata, createAta, mintTo] = await faucet.createAssociatedTokenAccountAndMintToInstructions(authority, raw);
      ixs.push(createAta, mintTo);
      if (userExists) {
        ixs.push(await vc.getDepositInstruction(raw, 0, ata, 0, false, true));
        label = `Mint ${amount} dUSDT + deposit to Velocity`;
      } else {
        const { ixs: initIxs } = await vc.createInitializeUserAccountAndDepositCollateralIxs(raw, ata, 0, 0, "AEGIS");
        ixs.push(...initIxs);
        label = `Init Velocity account + mint/deposit ${amount} dUSDT`;
      }
    } else {
      if (!userExists) throw new Error("No Velocity account yet: run onboarding (mint + deposit dUSDT) first");
      if (req.action === "order") {
        const baseAssetAmount = new BN(Math.round(req.baseAmount * 1e9)); // BASE_PRECISION = 1e9
        if (baseAssetAmount.lte(new BN(0))) throw new Error("size too small");
        ixs.push(
          await vc.getPlacePerpOrderIx(
            getMarketOrderParams({
              marketIndex: req.marketIndex,
              direction: req.direction === "long" ? PositionDirection.LONG : PositionDirection.SHORT,
              baseAssetAmount,
            }),
          ),
        );
        label = `Market ${req.direction.toUpperCase()} ${req.baseAmount} ${PERP_MARKETS[req.marketIndex]?.base ?? ""}-PERP`;
      } else if (req.action === "close") {
        const pos = vc.getUser(0, authority).getPerpPosition(req.marketIndex);
        if (!pos || pos.baseAssetAmount.isZero()) throw new Error("No open position on that market");
        const isLong = pos.baseAssetAmount.gt(new BN(0));
        ixs.push(
          await vc.getPlacePerpOrderIx(
            getMarketOrderParams({
              marketIndex: req.marketIndex,
              direction: isLong ? PositionDirection.SHORT : PositionDirection.LONG,
              baseAssetAmount: pos.baseAssetAmount.abs(),
              reduceOnly: true,
            }),
          ),
        );
        label = `Close ${PERP_MARKETS[req.marketIndex]?.symbol ?? "position"} (reduce-only market)`;
      } else {
        ixs.push(await vc.getCancelOrdersIx(null, req.marketIndex ?? null, null));
        label = "Cancel open Velocity orders";
      }
    }
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: authority, blockhash, lastValidBlockHeight }).add(...ixs);

    let simulation: BuildResult["simulation"] = { ok: false, err: null, logs: [] };
    try {
      const sim = await conn.simulateTransaction(tx);
      const logs = sim.value.logs ?? [];
      const err = sim.value.err ? JSON.stringify(sim.value.err) : null;
      const noFill = logs.some((l) => /AMM cannot fill|Stale/i.test(l));
      simulation = {
        ok: !err,
        err,
        logs: logs.slice(-25),
        note: noFill ? "Simulation: order accepted, but the devnet vAMM refuses to fill on a stale oracle (order will rest)." : undefined,
      };
    } catch (e) {
      simulation = { ok: false, err: e instanceof Error ? e.message : String(e), logs: [] };
    }
    return {
      tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
      blockhash,
      lastValidBlockHeight,
      label,
      simulation,
      oracleStale,
      oracleNote: oracleStale ? oracleNote(oracleSlotLag) : undefined,
    };
  });
}
