import type { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { readAccount } from "@/lib/server/velocity";

export async function GET(req: NextRequest) {
  const authority = req.nextUrl.searchParams.get("authority") ?? "";
  try {
    new PublicKey(authority);
  } catch {
    return Response.json({ ok: false, error: "invalid authority" }, { status: 400 });
  }
  try {
    return Response.json({ ok: true, account: await readAccount(authority) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
