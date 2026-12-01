import { PublicKey } from "@solana/web3.js";
import { buildTx, type BuildRequest } from "@/lib/server/velocity";

export async function POST(req: Request) {
  let body: BuildRequest;
  try {
    body = (await req.json()) as BuildRequest;
    new PublicKey(body.authority);
  } catch {
    return Response.json({ ok: false, error: "invalid request" }, { status: 400 });
  }
  if (!["onboard", "order", "close", "cancel"].includes(body.action)) {
    return Response.json({ ok: false, error: "unknown action" }, { status: 400 });
  }
  if (body.action === "order") {
    if (![0, 1, 2].includes(body.marketIndex) || !["long", "short"].includes(body.direction) || !(body.baseAmount > 0)) {
      return Response.json({ ok: false, error: "invalid order" }, { status: 400 });
    }
  }
  try {
    return Response.json({ ok: true, ...(await buildTx(body)) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
