"use client";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { RPC_URL } from "@/lib/constants";
import { AegisWalletProvider } from "./wallet/AegisWallet";
import { TxFeedProvider } from "./wallet/TxFeed";

export function Providers({ children }: { children: ReactNode }) {
  // Wallet Standard auto-detects Phantom / Solflare / Backpack: no legacy adapters needed.
  const wallets = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <TxFeedProvider>
            <AegisWalletProvider>{children}</AegisWalletProvider>
          </TxFeedProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
