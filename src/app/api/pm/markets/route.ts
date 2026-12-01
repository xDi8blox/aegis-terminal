import { connection } from "next/server";
import { getActiveMarkets } from "@/lib/server/pm";

export async function GET() {
  await connection();
  try {
    const { markets, cachedAt } = await getActiveMarkets();
    return Response.json({ ok: true, count: markets.length, cachedAt, markets });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ ok: false, error: msg, markets: [] }, { status: 502 });
  }
}
