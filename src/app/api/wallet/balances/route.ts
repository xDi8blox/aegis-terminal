import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PM_AMM, VELOCITY } from "@/lib/constants";
import { withRpc } from "@/lib/server/rpc";


/** SPL token account: amount is a u64 at byte offset 64. Both mints are 6 dp. */
function tokenUi(data: Buffer | Uint8Array | undefined | null): number {
  if (!data || data.length < 72) return 0;
  const b = Buffer.from(data);
  return Number(b.readBigUInt64LE(64)) / 1e6;
}

/**
 * Browser balance reads proxied through the server RPC pool: ONE getMultipleAccounts call
 * (owner + mUSDC ATA + dUSDT ATA) with devnet failover, so judges never see browser 429s.
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("pubkey") ?? "";
  let owner: PublicKey;
  try {
    owner = new PublicKey(raw);
  } catch {
    return Response.json({ ok: false, error: "invalid pubkey" }, { status: 400 });
  }
  const keys = [owner, getAssociatedTokenAddressSync(PM_AMM.usdcMint, owner, true), getAssociatedTokenAddressSync(VELOCITY.dUsdtMint, owner, true)];
  try {
    const { infos, slot, rpc } = await withRpc(async (c, url) => {
      const r = await c.getMultipleAccountsInfoAndContext(keys, "confirmed");
      return { infos: r.value, slot: r.context.slot, rpc: new URL(url).host };
    });
    const sol = (infos[0]?.lamports ?? 0) / LAMPORTS_PER_SOL;
    return Response.json(
      { ok: true, sol, usdc: tokenUi(infos[1]?.data), dusdt: tokenUi(infos[2]?.data), slot, rpc },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 160) : "rpc failed";
    return Response.json({ ok: false, error: msg }, { status: 502 });
  }
}
