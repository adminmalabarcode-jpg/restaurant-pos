"use client";

import { useEffect, useRef } from "react";

/**
 * Wraps an 80 mm thermal-printer page. With ?auto=1 it prints itself once `ready`
 * is true, then tells the parent window (the POS screen) that it is done.
 */
export function Receipt({
  ready,
  auto,
  onPrinted,
  children,
}: {
  ready: boolean;
  auto: boolean;
  onPrinted?: () => void;
  children: React.ReactNode;
}) {
  const done = useRef(false);

  useEffect(() => {
    if (!ready || !auto || done.current) return;
    done.current = true;
    const finish = () => {
      onPrinted?.();
      if (window.parent !== window) window.parent.postMessage({ type: "printed" }, window.location.origin);
    };
    window.addEventListener("afterprint", finish, { once: true });
    // Let fonts and layout settle before opening the print dialog.
    const t = window.setTimeout(() => window.print(), 300);
    return () => window.clearTimeout(t);
  }, [ready, auto, onPrinted]);

  return (
    <div className="bg-white min-h-screen">
      <style>{`@page { size: 80mm auto; margin: 0; } body { background: #fff !important; }`}</style>
      <div className="w-[72mm] mx-auto py-3 text-[12px] leading-snug text-black font-mono">{children}</div>
      {!auto && (
        <div className="no-print text-center py-4">
          <button onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-ink text-white font-sans font-semibold">
            Print
          </button>
        </div>
      )}
    </div>
  );
}

export function Dashes() {
  return <div className="border-t border-dashed border-black my-1.5" />;
}
