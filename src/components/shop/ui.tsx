"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";

/** Numbers that count up from zero the first time they show. */
export function useCountUp(target: number, ms = 1100) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setV(target);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      setV(start + (target - start) * e);
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const v = useCountUp(value);
  return <>{format(v)}</>;
}

/** A small message that drops in at the top and goes by itself. */
export function useToast() {
  const [toast, setToast] = useState<{ id: number; title: string; sub?: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const show = (title: string, sub?: string) => setToast({ id: Date.now(), title, sub });
  const node = toast ? (
    <div key={toast.id} role="status" className="fixed z-[70] left-1/2 -translate-x-1/2 top-4 md:top-6 animate-[mc-toast_2.6s_ease_both] pointer-events-none">
      <div className="flex items-center gap-3 bg-sidebar text-[#F3ECE3] rounded-2xl pl-3 pr-5 py-2.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,.45)]">
        <span className="size-8 rounded-full bg-[#22C55E] text-white grid place-items-center animate-[mc-pop_.4s_ease_both]"><CheckCircle2 size={18} aria-hidden /></span>
        <span>
          <b className="block text-sm">{toast.title}</b>
          {toast.sub && <span className="block text-xs text-[#CFC4B6]">{toast.sub}</span>}
        </span>
      </div>
    </div>
  ) : null;
  return { show, node };
}

/** Page header used on every shop screen. */
export function ShopHead({ kicker, title, sub, children }: { kicker?: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <div className="text-xs font-extrabold tracking-[.12em] uppercase text-muted">{kicker}</div>}
        <h1 className="mt-1 font-display font-medium text-[30px] md:text-[40px] leading-[1.05] tracking-[-0.02em]">{title}</h1>
        {sub && <p className="mt-1.5 text-sm md:text-[15px] text-ink-2">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2.5">{children}</div>}
    </header>
  );
}

export const card = "bg-white border border-line rounded-[22px]";
export const btnDark = "mc-tap h-12 px-5 rounded-2xl bg-sidebar text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50";
export const btnBright = "mc-tap mc-cta h-12 px-5 rounded-2xl bg-bright text-on-bright font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50";
export const btnLight = "mc-tap h-12 px-4 rounded-2xl border border-line bg-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50";
export const input = "h-12 w-full min-w-0 rounded-2xl border border-[#E3DACE] bg-[#FBF8F4] px-4 text-[15px] outline-none focus:border-bright focus:ring-2 focus:ring-bright/25";
export const label = "text-xs font-extrabold tracking-[.06em] uppercase text-muted";

/** Big tick on a dark card after something is saved. */
export function DoneOverlay({ title, sub, children, onClose }: { title: string; sub?: ReactNode; children?: ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] bg-black/45 grid place-items-center p-4 animate-[mc-rise_.25s_ease_both]">
      <div className="w-full max-w-[420px] bg-sidebar text-[#F3ECE3] rounded-[28px] p-7 flex flex-col items-center text-center gap-3 mc-pop">
        <span className="relative size-20 grid place-items-center">
          <span aria-hidden className="absolute inset-0 rounded-full bg-[#22C55E]/30 animate-[mc-ripple_1.4s_ease-out_infinite]" />
          <svg viewBox="0 0 52 52" className="size-20" aria-hidden>
            <circle cx="26" cy="26" r="25" fill="#22C55E" />
            <path d="M15 27l7 7 15-16" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="60" className="animate-[mc-draw_.6s_.15s_ease_both]" />
          </svg>
        </span>
        <h2 className="font-display text-[28px] leading-tight">{title}</h2>
        {sub && <div className="text-sm text-[#CFC4B6]">{sub}</div>}
        <div className="w-full flex flex-col gap-2 mt-2">{children}</div>
        <button type="button" onClick={onClose} className="mt-1 text-sm font-bold text-[#FDBA74] underline-offset-4 hover:underline">Close</button>
      </div>
    </div>
  );
}

export function Empty({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4 flex flex-col items-center gap-2">
      <b className="text-[15px]">{title}</b>
      {sub && <p className="text-sm text-ink-2 max-w-[360px]">{sub}</p>}
      {children}
    </div>
  );
}
