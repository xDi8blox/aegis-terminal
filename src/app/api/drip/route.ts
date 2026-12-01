import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { connection } from "next/server";
import { solscanTx } from "@/lib/constants";
import { RPC_POOL, connectionFor, withRpc } from "@/lib/server/rpc";

export const maxDuration = 60;

const DRIP_SOL = 0.015;
const DRIP_LAMPORTS = Math.round(DRIP_SOL * LAMPORTS_PER_SOL);
/** Re-drip only when the wallet dropped below this (e.g. after Velocity account rent ate the first drip). */
const MIN_RECIPIENT_SOL = 0.01;
/** Keep a tiny reserve in the dripper for its own fees. */
const DRIPPER_RESERVE_LAMPORTS = 1_000_000;
/** Per wallet: up to 3 drips/hour (onboarding to Velocity costs ~0.0146 SOL of rent, so a 2nd drip is normal). */
const MAX_DRIPS_PER_WALLET = 3;
const MAX_DRIPS_PER_INSTANCE_HOUR = 60;
const WINDOW_MS = 60 * 60 * 1000;

const history = new Map<string, number[]>();
let instanceHistory: number[] = [];
const inflight = new Map<string, Promise<Response>>();

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseKeypairBytes(raw: string, source: "env" | "file"): Keypair {
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    throw new Error(source === "env" ? "DRIP_KEYPAIR_JSON is not valid JSON" : "local drip keypair file is not valid JSON");
  }
  if (!Array.isArray(arr) || arr.length !== 64 || !arr.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255)) {
    throw new Error("drip keypair must be a JSON array of 64 bytes");
  }
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

function loadDripper(): Keypair {
  const fromEnv = process.env.DRIP_KEYPAIR_JSON;
  if (fromEnv && fromEnv.trim()) return parseKeypairBytes(fromEnv, "env");
  const localPath = join(process.cwd(), ".keys", "builder.json");
  if (existsSync(localPath)) return parseKeypairBytes(readFileSync(localPath, "utf8"), "file");
  throw new Error("drip keypair unavailable (set DRIP_KEYPAIR_JSON, or provide .keys/builder.json locally)");
}

const recent = (ts: number[] | undefined, now: number) => (ts ?? []).filter((t) => now - t < WINDOW_MS);

/** Send to every RPC in the pool (first accept wins), then poll status with failover. */
async function sendAndConfirmWithFailover(tx: Transaction, dripper: Keypair): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { blockhash, lastValidBlockHeight } = await withRpc((c) => c.getLatestBlockhash("confirmed"));
    tx.recentBlockhash = blockhash;
    tx.feePayer = dripper.publicKey;
    tx.signatures = [];
    tx.sign(dripper);
    const raw = tx.serialize();

    let sig: string | null = null;
    let sendErr: unknown = null;
    for (const url of RPC_POOL) {
      try {
        const s = await connectionFor(url).sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
        sig ??= s;
        // fan out to the remaining RPCs for faster landing; ignore their errors
        for (const other of RPC_POOL.filter((u) => u !== url)) connectionFor(other).sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 }).catch(() => undefined);
        break;
      } catch (e) {
        sendErr = e;
        if (!/429|Too Many|fetch failed|50[0234]|timeout|Unauthorized|not available/i.test(String(e instanceof Error ? e.message : e))) throw e;
        await sleep(200);
      }
    }
    if (!sig) throw sendErr instanceof Error ? sendErr : new Error("all devnet RPCs rejected the transfer");

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      await sleep(800);
      const st = await withRpc((c) => c.getSignatureStatuses([sig!], { searchTransactionHistory: false }), { passes: 1 }).catch(() => null);
      const v = st?.value[0];
      if (v?.err) throw new Error(`transfer failed on-chain: ${JSON.stringify(v.err)}`);
      if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) return sig;
      const height = await withRpc((c) => c.getBlockHeight("confirmed"), { passes: 1 }).catch(() => 0);
      if (height > lastValidBlockHeight) break; // expired: re-sign with a fresh blockhash
    }
  }
  throw new Error("drip transfer not confirmed in time; retry in a few seconds");
}

async function drip(recipient: PublicKey, dripper: Keypair): Promise<Response> {
  const addr = recipient.toBase58();
  const [recipientLamports, dripperLamports] = await withRpc(async (c) => {
    const infos = await c.getMultipleAccountsInfo([recipient, dripper.publicKey], "confirmed");
    return [infos[0]?.lamports ?? 0, infos[1]?.lamports ?? 0] as const;
  });
  const balanceSol = recipientLamports / LAMPORTS_PER_SOL;
  if (balanceSol >= MIN_RECIPIENT_SOL) return json({ ok: true, skipped: "already_funded", balanceSol });

  const now = Date.now();
  const mine = recent(history.get(addr), now);
  if (mine.length >= MAX_DRIPS_PER_WALLET) {
    const retryAfterSecs = Math.ceil((WINDOW_MS - (now - mine[0]!)) / 1000);
    return json({ ok: false, error: `drip limit reached (${MAX_DRIPS_PER_WALLET}/hour for this wallet)`, retryAfterSecs }, 429);
  }
  instanceHistory = recent(instanceHistory, now);
  if (instanceHistory.length >= MAX_DRIPS_PER_INSTANCE_HOUR) {
    return json({ ok: false, error: "drip busy: too many wallets this hour, retry shortly", retryAfterSecs: 120 }, 429);
  }
  if (dripperLamports < DRIP_LAMPORTS + DRIPPER_RESERVE_LAMPORTS) {
    return json({ ok: false, error: "AEGIS drip is out of devnet SOL", dripperSol: dripperLamports / LAMPORTS_PER_SOL }, 503);
  }

  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: dripper.publicKey, toPubkey: recipient, lamports: DRIP_LAMPORTS }));
  const sig = await sendAndConfirmWithFailover(tx, dripper);
  history.set(addr, [...mine, now]);
  instanceHistory.push(now);
  return json({
    ok: true,
    amountSol: DRIP_SOL,
    balanceSol: balanceSol + DRIP_SOL,
    sig,
    solscan: solscanTx(sig),
    dripperSol: (dripperLamports - DRIP_LAMPORTS) / LAMPORTS_PER_SOL,
  });
}

export async function POST(req: Request) {
  let recipient: PublicKey;
  try {
    const body = (await req.json()) as { wallet?: unknown };
    if (typeof body.wallet !== "string" || !body.wallet.trim()) throw new Error("missing wallet");
    recipient = new PublicKey(body.wallet.trim());
  } catch {
    return json({ ok: false, error: "invalid wallet" }, 400);
  }

  let dripper: Keypair;
  try {
    dripper = loadDripper();
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "drip keypair unavailable" }, 503);
  }

  const addr = recipient.toBase58();
  // Concurrent requests for the same wallet (double mount, double tap) share one transfer.
  const existing = inflight.get(addr);
  if (existing) return (await existing).clone();
  const p = drip(recipient, dripper).catch((e) => {
    const msg = e instanceof Error ? e.message : "drip failed";
    return json({ ok: false, error: msg.split("\n")[0]!.slice(0, 200) }, 502);
  });
  inflight.set(addr, p);
  try {
    return (await p).clone();
  } finally {
    inflight.delete(addr);
  }
}

/** Health probe: dripper address + balance (no secrets). */
export async function GET() {
  await connection();
  try {
    const dripper = loadDripper();
    const lamports = await withRpc((c) => c.getBalance(dripper.publicKey, "confirmed"));
    const sol = lamports / LAMPORTS_PER_SOL;
    return json({ ok: true, dripper: dripper.publicKey.toBase58(), dripperSol: sol, dripSol: DRIP_SOL, dripsLeft: Math.max(0, Math.floor((lamports - DRIPPER_RESERVE_LAMPORTS) / DRIP_LAMPORTS)), rpcs: RPC_POOL.length });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message.split("\n")[0] : "unavailable" }, 503);
  }
}
