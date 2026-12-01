"use client";
import dynamic from "next/dynamic";

// Wallets, localStorage burners and live polling are browser-only: render the terminal client-side.
const Terminal = dynamic(() => import("./TerminalRoot"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
      <div className="flex items-center gap-3 text-sm tracking-[0.2em] uppercase">
        <span className="live-dot h-2 w-2 rounded-full bg-emerald" /> Booting AEGIS terminal
      </div>
    </div>
  ),
});

export default function ClientApp() {
  return <Terminal />;
}
