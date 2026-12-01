import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { solscanTx } from "@/lib/constants";

const SERVER_RPC = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
const DRIP_SOL = 0.015;
const DRIP_LAMPORTS = 15_000_000;
const MIN_RECIPIENT_SOL = 0.01;
const MIN_DRIPPER_SOL = 0.05;
const MAX_DRIPS_PER_PROCESS = 15;
const WINDOW_MS = 60 * 60 * 1000;

/** In-memory only: 1 successful drip per wallet per hour, 15 drips per process. */
const lastDripAt = new Map<string, number>();
let dripsThisProcess = 0;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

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
  if (fromEnv && fromEnv.trim()) {
    return parseKeypairBytes(fromEnv, "env");
  }
  const localPath = join(process.cwd(), ".keys", "builder.json");
  if (existsSync(localPath)) {
    return parseKeypairBytes(readFileSync(localPath, "utf8"), "file");
  }
  throw new Error("drip keypair unavailable (set DRIP_KEYPAIR_JSON, or provide .keys/builder.json locally)");
}

export async function POST(req: Request) {
  let wallet: string;
  try {
    const body = (await req.json()) as { wallet?: unknown };
    if (typeof body.wallet !== "string" || !body.wallet.trim()) throw new Error("missing wallet");
    wallet = body.wallet.trim();
    new PublicKey(wallet);
  } catch {
    return json({ ok: false, error: "invalid wallet" }, 400);
  }

  const recipient = new PublicKey(wallet);
  const addr = recipient.toBase58();

  let dripper: Keypair;
  try {
    dripper = loadDripper();
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "drip keypair unavailable" }, 503);
  }

  const connection = new Connection(SERVER_RPC, "confirmed");

  try {
    const recipientLamports = await connection.getBalance(recipient, "confirmed");
    const balanceSol = recipientLamports / LAMPORTS_PER_SOL;
    if (balanceSol >= MIN_RECIPIENT_SOL) {
      return json({ ok: true, skipped: "already_funded", balanceSol });
    }

    const now = Date.now();
    const prev = lastDripAt.get(addr);
    if (prev && now - prev < WINDOW_MS) {
      const retryAfterSecs = Math.ceil((WINDOW_MS - (now - prev)) / 1000);
      return json({ ok: false, error: "rate_limited", retryAfterSecs }, 429);
    }
    if (dripsThisProcess >= MAX_DRIPS_PER_PROCESS) {
      return json({ ok: false, error: "drip_cap_reached" }, 429);
    }

    const dripperLamports = await connection.getBalance(dripper.publicKey, "confirmed");
    if (dripperLamports / LAMPORTS_PER_SOL < MIN_DRIPPER_SOL) {
      return json({ ok: false, error: "dripper underfunded" }, 503);
    }

    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: dripper.publicKey,
        toPubkey: recipient,
        lamports: DRIP_LAMPORTS,
      }),
    );
    const sig = await sendAndConfirmTransaction(connection, tx, [dripper], {
      commitment: "confirmed",
    });

    lastDripAt.set(addr, now);
    dripsThisProcess += 1;

    return json({ ok: true, amountSol: DRIP_SOL, sig, solscan: solscanTx(sig) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "drip failed";
    // Never echo key material; strip any accidental multiline dumps.
    return json({ ok: false, error: msg.split("\n")[0]!.slice(0, 200) }, 502);
  }
}
