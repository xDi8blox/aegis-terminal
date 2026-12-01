"use client";
import "@/lib/polyfills";
import { Providers } from "./Providers";
import Terminal from "./Terminal";

export default function TerminalRoot() {
  return (
    <Providers>
      <Terminal />
    </Providers>
  );
}
