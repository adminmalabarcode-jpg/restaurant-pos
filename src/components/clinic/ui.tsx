"use client";

import type { LucideIcon } from "lucide-react";
import { Info } from "lucide-react";
import type { Doctor, QueueStatus } from "@/lib/clinic";
import { QUEUE_STATUS } from "@/lib/clinic";

export const card = "bg-white rounded-[20px] shadow-[var(--shadow-card)]";
export const btn = "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-xl font-bold text-sm disabled:opacity-60";
export const btnMain = `${btn} bg-brand text-white hover:bg-brand-dark`;
export const btnLine = `${btn} bg-white ring-1 ring-line text-ink hover:bg-sand`;
export const field = "w-full min-h-11 rounded-xl border border-line bg-white px-3 text-base font-normal outline-none focus:ring-2 focus:ring-brand";
export const labelCls = "flex flex-col gap-1.5 text-sm font-semibold text-ink-2";

export function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <div className={`p-4 md:p-6 flex flex-col gap-4 mx-auto w-full ${wide ? "max-w-[1440px]" : "max-w-6xl"}`}>{children}</div>;
}

export function PageHead({ title, sub, eyebrow, children }: { title: string; sub?: string; eyebrow?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <div className="text-xs font-bold uppercase tracking-wider text-muted">{eyebrow}</div>}
        <h1 className="font-display text-2xl md:text-[28px] font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="text-sm text-muted mt-0.5">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

/** Marks a screen that still shows sample data until its tables are built. */
export function SampleNote({ what = "this screen" }: { what?: string }) {
  return (
    <div role="note" className="flex items-start gap-2 rounded-2xl bg-warn-soft text-warn-ink px-4 py-3 text-sm">
      <Info size={18} className="shrink-0 mt-0.5" aria-hidden />
      <span>Preview with sample data. Saving for {what} is switched on in the next step, when patient records and tokens get their own tables.</span>
    </div>
  );
}

export function Section({ title, right, children, className = "" }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`${card} p-4 md:p-5 flex flex-col gap-3 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-base">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, note, tone = "text-muted" }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className={`${card} p-4`}>
      <div className="text-xs font-bold text-muted">{label}</div>
      <div className="font-display text-2xl font-extrabold mt-1">{value}</div>
      {note && <div className={`text-xs mt-0.5 ${tone}`}>{note}</div>}
    </div>
  );
}

export function StatusPill({ status }: { status: QueueStatus }) {
  const s = QUEUE_STATUS[status];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${s.cls}`}>{s.label}</span>;
}

export function Pill({ children, cls = "bg-sand text-ink-2" }: { children: React.ReactNode; cls?: string }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${cls}`}>{children}</span>;
}

export function DoctorAvatar({ d, size = 40 }: { d: Pick<Doctor, "initials" | "tone" | "ink">; size?: number }) {
  return (
    <span style={{ width: size, height: size, background: d.tone, color: d.ink }} className="rounded-full grid place-items-center font-extrabold text-sm shrink-0">
      {d.initials}
    </span>
  );
}

export function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="py-10 flex flex-col items-center gap-2 text-center text-muted">
      <Icon size={28} aria-hidden />
      <p className="text-sm">{text}</p>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1.5 overflow-x-auto no-scrollbar">
      {items.map(([k, l]) => (
        <button
          key={k}
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={`whitespace-nowrap min-h-10 px-3.5 rounded-xl text-sm font-bold ${value === k ? "bg-ink text-white" : "bg-white text-ink-2 ring-1 ring-line"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
