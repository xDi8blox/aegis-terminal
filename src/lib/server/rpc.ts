import { Connection, type Commitment } from "@solana/web3.js";

/**
 * Server-side devnet RPC pool with failover. The public devnet RPC 429s hard under load,
 * so every server read/write walks this list with a short backoff instead of web3.js's
 * built-in 500ms→8s retry ladder (which can outlive a Vercel function).
 */
const CANDIDATES = [
  process.env.RPC_URL,
  process.env.NEXT_PUBLIC_RPC_URL,
  process.env.RPC_FALLBACK_URL,
  "https://api.devnet.solana.com",
  "https://solana-devnet.api.onfinality.io/public",
];

export const RPC_POOL: string[] = [...new Set(CANDIDATES.filter((u): u is string => !!u && /^https?:\/\//.test(u)))];

const conns = new Map<string, Connection>();
export function connectionFor(url: string, commitment: Commitment = "confirmed"): Connection {
  const key = `${url}|${commitment}`;
  let c = conns.get(key);
  if (!c) {
    c = new Connection(url, { commitment, disableRetryOnRateLimit: true });
    conns.set(key, c);
  }
  return c;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function isRetryable(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /429|Too Many Requests|rate.?limit|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|50[0234]|timeout|Unauthorized|not available/i.test(m);
}

/**
 * Run `fn` against each RPC in the pool (2 passes) until one succeeds.
 * Non-retryable errors (e.g. a simulation failure) are thrown immediately.
 */
export async function withRpc<T>(fn: (c: Connection, url: string) => Promise<T>, opts: { passes?: number; commitment?: Commitment } = {}): Promise<T> {
  const passes = opts.passes ?? 2;
  let last: unknown;
  for (let pass = 0; pass < passes; pass++) {
    for (const url of RPC_POOL) {
      try {
        return await fn(connectionFor(url, opts.commitment), url);
      } catch (e) {
        last = e;
        if (!isRetryable(e)) throw e;
        await sleep(150 + pass * 350);
      }
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}
