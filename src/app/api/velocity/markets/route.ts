import { connection } from "next/server";
import { getTickers } from "@/lib/server/velocity-data";

export async function GET() {
  await connection();
  try {
    const tickers = await getTickers();
    return Response.json({ ok: true, source: "data.velocity.exchange", tickers });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e), tickers: [] }, { status: 502 });
  }
}
