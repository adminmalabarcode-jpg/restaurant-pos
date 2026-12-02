"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Prints pages (bill, KOT) one after another through a hidden iframe,
 * so the cashier never leaves the POS screen and pop-up blockers don't interfere.
 * Each print page posts {type: "printed"} to its parent when done.
 */
export function usePrintQueue() {
  const [queue, setQueue] = useState<string[]>([]);

  const enqueue = useCallback((...urls: string[]) => {
    setQueue((q) => [...q, ...urls]);
  }, []);

  const current = queue[0];

  useEffect(() => {
    if (!current) return;
    const next = () => setQueue((q) => q.slice(1));
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "printed") next();
    };
    window.addEventListener("message", onMessage);
    // Safety net: never let one stuck page block the queue.
    const timer = window.setTimeout(next, 90_000);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, [current]);

  const frame = current ? (
    <iframe
      key={current}
      src={current}
      title="Printing"
      aria-hidden
      style={{ position: "fixed", left: -10000, top: 0, width: 420, height: 800, border: 0 }}
    />
  ) : null;

  return { enqueue, frame, printing: Boolean(current) };
}
