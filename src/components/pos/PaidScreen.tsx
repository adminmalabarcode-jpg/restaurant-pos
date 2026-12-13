"use client";

import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { money } from "@/lib/format";

export interface PaidInfo {
  title: string;
  amount: number;
  method: string;
  lines: string[];
  printHref?: string;
}

const BITS = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 6.7 + 3) % 100}%`,
  color: ["#86EFAC", "#FDE68A", "#F97316", "#FFFFFF", "#F9A8D4"][i % 5],
  delay: `${(i * 0.17).toFixed(2)}s`,
}));

/** Full-screen "Payment received" moment after a bill is settled: tick, confetti, what happened next. */
export function PaidScreen({ info, onPrint, onDone }: { info: PaidInfo; onPrint?: () => void; onDone: () => void }) {
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    done.current?.focus();
    try {
      navigator.vibrate?.([60, 40, 120]);
    } catch {
      /* no vibration */
    }
    const key = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter") && onDone();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onDone]);

  return (
    <div role="dialog" aria-modal aria-labelledby="paid-h" className="no-print fixed inset-0 z-[80] bg-[#0F2A1A] text-white flex flex-col items-center overflow-hidden px-6 pt-[calc(48px+env(safe-area-inset-top))] pb-[calc(24px+env(safe-area-inset-bottom))] animate-[mc-rise_.25s_ease_both]">
      <div aria-hidden>
        {BITS.map((b, i) => (
          <span key={i} className="absolute top-0 w-[9px] h-[14px] rounded-[3px]" style={{ left: b.left, background: b.color, animation: "mc-fall 2.8s linear infinite", animationDelay: b.delay }} />
        ))}
      </div>
      <div className="relative size-[130px] mt-[6vh]">
        <span className="absolute inset-0 rounded-full bg-[#22C55E]" style={{ animation: "mc-ripple 1.8s ease-out infinite" }} />
        <svg width="130" height="130" viewBox="0 0 130 130" role="img" aria-label="Paid" className="relative mc-pop">
          <circle cx="65" cy="65" r="60" fill="#22C55E" />
          <path d="M40 67l17 17 33-36" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="60" style={{ animation: "mc-draw .5s .35s ease both" }} />
        </svg>
      </div>
      <div className="mc-rise text-center mt-7 flex flex-col gap-1.5" style={{ animationDelay: ".4s" }}>
        <span id="paid-h" className="text-[15px] font-bold text-[#86EFAC]">Payment received</span>
        <span className="text-[46px] font-extrabold tracking-[-0.02em] leading-none">{money(info.amount)}</span>
        <span className="text-sm text-[#BBF7D0]">{info.method} · {info.title} closed</span>
      </div>
      {info.lines.length > 0 && (
        <ul className="mc-rise w-full max-w-sm mt-7 flex flex-col gap-2 bg-white/[.07] rounded-[20px] p-3.5 text-sm" style={{ animationDelay: ".6s" }}>
          {info.lines.map((l) => (
            <li key={l} className="flex items-center gap-2.5"><Check size={18} strokeWidth={2.6} className="text-[#86EFAC] shrink-0" aria-hidden />{l}</li>
          ))}
        </ul>
      )}
      <div className="mt-auto w-full max-w-sm flex gap-2">
        {onPrint && <button onClick={onPrint} className="flex-1 h-[54px] rounded-[18px] border border-white/20 font-bold">Print bill</button>}
        <button ref={done} onClick={onDone} className="flex-1 h-[54px] rounded-[18px] bg-[#22C55E] text-[#06210F] font-extrabold">Done</button>
      </div>
    </div>
  );
}
