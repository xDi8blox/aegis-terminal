/**
 * Dry-run verification against live devnet state (no funds needed, nothing is sent):
 *  1. pm-AMM: exact fee-aware quote + a real `swap` instruction for the builder wallet,
 *     simulated with a funded fee payer (sigVerify off).
 *  2. Velocity: the server-built onboarding tx (faucet mint + init user + deposit), simulated.
 *
 *   npx tsx scripts/verify-onchain.ts [simFeePayer]
 */
import fs from "fs";
import { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, decodeName, type MarketAccount } from "@pm-amm/sdk";
import { PM_AMM, RPC_URL } from "../src/lib/constants";
import { marketState, minOutput, quoteSwap } from "../src/lib/pm-amm-helpers";
import { parseEventName } from "../src/lib/event-match";
import { buildTx } from "../src/lib/server/velocity";

const FEE = new PublicKey(process.argv[2] ?? "EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi");

async function main() {
  const conn = new Connection(process.env.RPC_URL || RPC_URL, "confirmed");
  const builder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(".keys/builder.json", "utf8"))));
  const client = PmAmmClient.readOnly(conn, PM_AMM.programId, PM_AMM.usdcMint);
  const now = Math.floor(Date.now() / 1000);
  const all = await client.fetchAllMarkets(PM_AMM.marketAccountSize);
  const live = all
    .map(({ publicKey, account }) => ({ pk: publicKey, m: account as MarketAccount }))
    .filter(({ m }) => !m.resolved && m.endTs.toNumber() > now + 600)
    .map((x) => ({ ...x, name: decodeName(x.m.name as unknown as number[]), st: marketState(x.m) }))
    .filter((x) => parseEventName(x.name)?.asset === "SOL" && x.st.price > 0.05 && x.st.price < 0.95);
  const pick = live[0];
  if (!pick) throw new Error("no live SOL market");
  const amountIn = 5_000_000;
  const q = quoteSwap(pick.m, "usdcToNo", amountIn);
  const minOut = minOutput(q);
  console.log(`[pm-amm] market ${pick.pk.toBase58()} "${pick.name}" YES=${(pick.st.price * 100).toFixed(2)}%`);
  console.log(`[pm-amm] quote 5 mUSDC → ${q.out / 1e6} NO (fee ${q.fee / 1e6}), minOut ${minOut / 1e6}`);
  const yes = client.yesMint(pick.pk);
  const no = client.noMint(pick.pk);
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(FEE, getAssociatedTokenAddressSync(yes, builder.publicKey), builder.publicKey, yes),
    createAssociatedTokenAccountIdempotentInstruction(FEE, getAssociatedTokenAddressSync(no, builder.publicKey), builder.publicKey, no),
    await client.ix.swap({ signer: builder.publicKey, market: pick.pk, direction: "usdcToNo", amountIn, minOutput: minOut }),
  ];
  const { blockhash } = await conn.getLatestBlockhash();
  const tx = new Transaction({ feePayer: FEE, recentBlockhash: blockhash }).add(...ixs);
  const sim = await conn.simulateTransaction(tx);
  console.log(`[pm-amm] swap simulation: ${sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : "OK"} (${sim.value.unitsConsumed} CU)`);
  console.log((sim.value.logs ?? []).filter((l) => /Instruction|success|failed|Error/.test(l)).slice(-6).join("\n"));

  const v = await buildTx({ action: "onboard", authority: FEE.toBase58(), amount: 1000 });
  console.log(`[velocity] ${v.label}: simulation ${v.simulation.ok ? "OK" : "FAILED " + v.simulation.err}`);
  console.log(v.simulation.logs.filter((l) => /Instruction|success|failed|Error/.test(l)).slice(-8).join("\n"));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
