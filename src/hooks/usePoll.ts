"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Poll a JSON endpoint; pauses while the tab is hidden. */
export function usePoll<T>(url: string | null, intervalMs: number, pick: (j: unknown) => T) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      const res = await fetch(url, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || j.ok === false) throw new Error(j.error ?? `HTTP ${res.status}`);
      setData(pickRef.current(j));
      setError(null);
      setUpdatedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    if (!url) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling an external endpoint
    load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, intervalMs);
    return () => clearInterval(id);
  }, [url, intervalMs, load]);

  return { data: url ? data : null, error: url ? error : null, updatedAt, loading, reload: load };
}
