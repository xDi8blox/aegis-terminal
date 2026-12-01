"use client";
import { motion, type HTMLMotionProps } from "framer-motion";
import type { ReactNode } from "react";

export const SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 } as const;

/** Segmented control with a spring-animated sliding active background (shared layoutId). */
export function Segmented<T extends string>({
  id,
  options,
  value,
  onChange,
  className = "",
  size = "md",
}: {
  id: string;
  options: { value: T; label: ReactNode; tone?: "emerald" | "crimson" | "ink" | "amber" }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div className={`relative grid border border-line bg-black p-[2px] ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }}>
      {options.map((o) => {
        const on = o.value === value;
        const tone = o.tone ?? "ink";
        const bg = { emerald: "bg-emerald", crimson: "bg-crimson", ink: "bg-[#1c1c22]", amber: "bg-amber" }[tone];
        const fg = on ? (tone === "ink" ? "text-ink" : "text-black") : "text-muted hover:text-ink";
        return (
          <motion.button
            key={o.value}
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => onChange(o.value)}
            className={`relative z-0 flex items-center justify-center gap-1.5 font-semibold tracking-[0.12em] uppercase transition-colors ${size === "sm" ? "h-6 text-[10px]" : "h-8 text-[11px]"} ${fg}`}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                transition={SPRING}
                className={`absolute inset-0 -z-10 ${bg}`}
                style={{ borderRadius: 1, boxShadow: tone === "emerald" ? "0 0 18px -4px #00e67699" : tone === "crimson" ? "0 0 18px -4px #ff3b5c99" : "none" }}
              />
            )}
            {o.label}
          </motion.button>
        );
      })}
    </div>
  );
}

/** Tabs with an underline accent that slides between tabs. */
export function Tabs<T extends string>({
  id,
  tabs,
  value,
  onChange,
}: {
  id: string;
  tabs: { value: T; label: ReactNode; n?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex h-full items-stretch">
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            onClick={() => onChange(t.value)}
            className={`relative flex shrink-0 items-center gap-1.5 px-3 text-[10px] font-semibold whitespace-nowrap tracking-[0.14em] uppercase transition-colors ${on ? "text-ink" : "text-muted hover:text-ink"}`}
          >
            {t.label}
            {!!t.n && <span className={`num px-1 text-[9.5px] ${on ? "bg-emerald/15 text-emerald" : "bg-line text-muted"}`}>{t.n}</span>}
            {on && <motion.span layoutId={`tab-${id}`} transition={SPRING} className="absolute inset-x-2 bottom-0 h-px bg-emerald shadow-[0_0_8px_#00e676]" />}
          </button>
        );
      })}
    </div>
  );
}

export function Press({ className = "", children, ...rest }: HTMLMotionProps<"button"> & { children: ReactNode }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.985 }} whileHover={{ y: -0.5 }} transition={{ duration: 0.12 }} className={className} {...rest}>
      {children}
    </motion.button>
  );
}

export function PanelHead({ title, right, className = "" }: { title: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`flex h-9 shrink-0 items-center justify-between border-b border-line px-3 ${className}`}>
      <span className="lbl !text-[#a0a0ac]">{title}</span>
      {right}
    </div>
  );
}

export function LiveDot({ tone = "emerald" }: { tone?: "emerald" | "crimson" | "amber" }) {
  const c = { emerald: "bg-emerald", crimson: "bg-crimson", amber: "bg-amber" }[tone];
  return (
    <span className="relative inline-flex h-1.5 w-1.5">
      <span className={`ping-ring absolute inset-0 rounded-full ${c}`} />
      <span className={`relative h-1.5 w-1.5 rounded-full ${c}`} />
    </span>
  );
}
