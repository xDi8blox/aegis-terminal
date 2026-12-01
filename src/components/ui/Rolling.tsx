"use client";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Odometer-style rolling number. Each digit is a 0–9 column that springs to its
 * value; separators stay put. A brief green/red flash marks live up/down ticks.
 */
export function Rolling({
  value,
  format,
  className = "",
  flash = true,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
  flash?: boolean;
}) {
  const reduce = useReducedMotion();
  const [prev, setPrev] = useState(value);
  const [tick, setTick] = useState<{ dir: "up" | "down"; n: number } | null>(null);
  if (Number.isFinite(value) && value !== prev) {
    // "Adjust state while rendering" pattern: derive the flash from the previous value.
    setTick({ dir: value > prev ? "up" : "down", n: (tick?.n ?? 0) + 1 });
    setPrev(value);
  }
  const text = Number.isFinite(value) ? format(value) : "—";
  const chars = text.split("");
  return (
    <span className={`num relative inline-block whitespace-pre ${className}`} aria-label={text}>
      {chars.map((c, i) => {
        const key = chars.length - i; // key from the right so units stay stable
        if (!/\d/.test(c))
          return (
            <span key={`s${key}`} aria-hidden>
              {c}
            </span>
          );
        const d = Number(c);
        return (
          <span key={`d${key}`} aria-hidden className="relative inline-block h-[1.2em] leading-[1.2em] [clip-path:inset(0)]">
            <span className="invisible">{c}</span>
            <motion.span
              className="absolute left-0 top-0 flex flex-col"
              initial={false}
              animate={{ y: `${-d * 10}%` }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 28, mass: 0.7 }}
            >
              {DIGITS.map((x) => (
                <span key={x} className="block h-[1.2em] leading-[1.2em]">
                  {x}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
      {flash && tick && !reduce && (
        <motion.span
          key={tick.n}
          aria-hidden
          className="pointer-events-none absolute -inset-x-1 -inset-y-px"
          initial={{ opacity: 0.55 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.9, ease: "easeOut" }}
          style={{ background: tick.dir === "up" ? "rgba(0,230,118,0.16)" : "rgba(255,59,92,0.18)" }}
        />
      )}
    </span>
  );
}
