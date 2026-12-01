import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "AEGIS — Event-Hedged Perps Terminal",
  description:
    "Trade Velocity perps on Solana and shield them with $PREDICT pm-AMM event hedges. Interactive payoff engine, one-click two-leg execution, burner-wallet judge mode.",
};

export const viewport: Viewport = { themeColor: "#000000", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable} h-full w-full max-w-[100vw] overflow-x-hidden antialiased`}>
      <body className="min-h-full w-full max-w-[100vw] overflow-x-hidden bg-black">{children}</body>
    </html>
  );
}
