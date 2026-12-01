import type { NextRequest } from "next/server";
import { PERP_MARKETS } from "@/lib/constants";
import { getL2 } from "@/lib/server/velocity-data";

export async function GET(req: NextRequest) {
  const marketName = req.nextUrl.searchParams.get("marketName") ?? "SOL-PERP";
  const depth = Math.min(Math.max(Number(req.nextUrl.searchParams.get("depth") ?? 5) || 5, 1), 20);
  if (!PERP_MARKETS.some((m) => m.symbol === marketName)) {
    return Response.json({ ok: false, error: "unknown market" }, { status: 400 });
  }
  try {
    return Response.json({ ok: true, book: await getL2(marketName, depth) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
