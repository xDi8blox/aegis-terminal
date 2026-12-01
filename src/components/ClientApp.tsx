"use client";
import dynamic from "next/dynamic";

// Wallets, localStorage burners and live polling are browser-only: render the terminal client-side.
const Terminal = dynamic(() => import("./TerminalRoot"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-black">
      <div className="flex flex-col items-center gap-3">
        <span className="text-[15px] font-[800] tracking-[0.32em] text-ink">AEGIS</span>
        <div className="relative h-px w-40 overflow-hidden bg-line">
          <span className="shimmer absolute inset-y-0 left-0 w-1/3 bg-emerald" />
        </div>
        <span className="lbl">Booting terminal</span>
      </div>
    </div>
  ),
});

export default function ClientApp() {
  return <Terminal />;
}
