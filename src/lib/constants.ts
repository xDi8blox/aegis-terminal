import { PublicKey } from "@solana/web3.js";

/** Public devnet RPC by default; set NEXT_PUBLIC_RPC_URL to your OrbitFlare devnet endpoint. */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";

export const PM_AMM = {
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"), // mUSDC, 6 dp
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
  app: "https://pm-amm-devnet.vercel.app",
  marketAccountSize: 443,
};

export const VELOCITY = {
  programId: new PublicKey("vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P"),
  dUsdtMint: new PublicKey("GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6"), // dUSDT, 6 dp (spot market 0)
  /** Devnet token-faucet program that mints dUSDT (MintToUser), read from on-chain faucet txs. */
  faucetProgramId: new PublicKey("V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB"),
  statsUrl: "https://data.velocity.exchange/stats/markets",
  dlobUrl: "https://dlob.velocity.exchange/l2",
};

export const PERP_MARKETS = [
  { symbol: "SOL-PERP", base: "SOL", marketIndex: 0, name: "Solana" },
  { symbol: "BTC-PERP", base: "BTC", marketIndex: 1, name: "Bitcoin" },
  { symbol: "ETH-PERP", base: "ETH", marketIndex: 2, name: "Ethereum" },
] as const;

export type PerpSymbol = (typeof PERP_MARKETS)[number]["symbol"];
export type BaseAsset = (typeof PERP_MARKETS)[number]["base"];

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const solscanAccount = (addr: string) => `https://solscan.io/account/${addr}?cluster=devnet`;

/** Estimated maintenance margin used for the off-chain liquidation estimate (Velocity majors). */
export const MAINTENANCE_MARGIN = 0.03;
export const TAKER_FEE = 0.0002;
