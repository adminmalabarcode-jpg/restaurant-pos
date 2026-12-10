"use client";

import { Bike, BookOpen, CalendarDays, Gift, ChefHat, FileText, Package, RotateCcw, ClipboardList, LayoutGrid, Scissors, Store, Users, UtensilsCrossed, BarChart3, ReceiptText, BedDouble, FileSignature, Stethoscope, LogIn } from "lucide-react";
import type { AllowedModules, BusinessType } from "@/lib/types";
import { FEATURES, HEALTH, daysLeft, healthOf, type Biz } from "@/lib/admin";
import { toneByKey } from "@/lib/palette";

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display">{title}</h1>
        {subtitle && <p className="text-sm text-muted mt-1">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white rounded-[24px] ${className}`}>{children}</div>;
}

export function CardTitle({ icon: Icon, children, right }: { icon?: typeof Store; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-5 pt-4 pb-3">
      {Icon && (
        <span className="size-8 rounded-full bg-[#fff1e6] text-[#c2410c] grid place-items-center">
          <Icon size={16} aria-hidden />
        </span>
      )}
      <h2 className="text-lg font-bold flex-1">{children}</h2>
      {right}
    </div>
  );
}

export function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "indigo",
}: {
  icon: typeof Store;
  label: string;
  value: string;
  sub?: string;
  tone?: "indigo" | "emerald" | "sky" | "amber" | "rose";
}) {
  const t = toneByKey({ indigo: "grape", emerald: "mint", sky: "sky", amber: "sun", rose: "rose" }[tone]);
  return (
    <div className="rounded-[24px] p-4 md:p-5 flex flex-col gap-2 min-h-[124px] bg-white">
      <span className="size-9 rounded-full grid place-items-center" style={{ background: t.soft, color: t.fg }}>
        <Icon size={18} aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-muted">{label}</div>
        <div className="text-[26px] font-bold tracking-[-0.02em] leading-tight truncate">{value}</div>
        {sub && <div className="text-xs text-muted truncate">{sub}</div>}
      </div>
    </div>
  );
}

export function HealthPill({ b }: { b: Biz }) {
  const h = healthOf(b);
  const d = daysLeft(b);
  const extra = (h === "trial" || h === "ending") && d !== null ? ` · ${d}d` : "";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${HEALTH[h].pill}`}>
      <span className={`size-1.5 rounded-full ${HEALTH[h].dot}`} aria-hidden />
      {HEALTH[h].label}
      {extra}
    </span>
  );
}

const TYPE_ICON: Record<BusinessType, typeof Store> = { restaurant: UtensilsCrossed, retail: Store, salon: Scissors, lodge: BedDouble, clinic: Stethoscope };
export function TypeIcon({ type, size = 16, className = "" }: { type: BusinessType; size?: number; className?: string }) {
  const I = TYPE_ICON[type] ?? Store;
  return <I size={size} className={className} aria-hidden />;
}

export function BizAvatar({ b, size = "md" }: { b: Pick<Biz, "name" | "brand_color" | "logo_url" | "business_type">; size?: "md" | "lg" }) {
  const cls = size === "lg" ? "size-14 rounded-2xl text-xl" : "size-11 rounded-xl text-base";
  if (b.logo_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={b.logo_url} alt="" className={`${cls} object-cover ring-1 ring-slate-200 bg-white shrink-0`} />;
  }
  const initials = b.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className={`${cls} grid place-items-center font-display font-bold text-white shrink-0`} style={{ background: b.brand_color || "#4f46e5" }}>
      {initials || <TypeIcon type={b.business_type} />}
    </span>
  );
}

const FEATURE_ICON: Record<keyof AllowedModules, typeof Store> = {
  rooms: BedDouble,
  consent: FileSignature,
  dine_in: UtensilsCrossed,
  tables: LayoutGrid,
  kot: ReceiptText,
  kitchen: ChefHat,
  delivery: Bike,
  customers: Users,
  reports: BarChart3,
  stock: Package,
  khata: BookOpen,
  quotes: FileText,
  returns: RotateCcw,
  appointments: CalendarDays,
  loyalty: Gift,
  own_login: LogIn,
};
export function featureIcon(k: keyof AllowedModules) {
  return FEATURE_ICON[k] ?? ClipboardList;
}

/** Small icons for the features a business has. */
export function FeatureChips({ allowed }: { allowed: AllowedModules }) {
  const on = FEATURES.filter((f) => allowed[f.key]);
  if (on.length === 0) return <span className="text-xs text-slate-400">Billing only</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {on.map((f) => {
        const I = FEATURE_ICON[f.key];
        return (
          <span key={f.key} title={f.label} className="inline-flex items-center gap-1 rounded-md bg-slate-100 text-slate-600 px-1.5 py-0.5 text-[11px] font-medium">
            <I size={12} aria-hidden />
            {f.label}
          </span>
        );
      })}
    </div>
  );
}

/** How much of the plan or trial is left. */
export function PlanBar({ b }: { b: Biz }) {
  const d = daysLeft(b);
  if (d === null) return <div className="text-xs text-slate-500">No end date</div>;
  const total = b.status === "trial" ? 14 : 30;
  const pct = Math.max(0, Math.min(100, (d / total) * 100));
  const h = healthOf(b);
  const color = h === "expired" || h === "paused" ? "bg-rose-500" : h === "ending" || (h === "trial" && d <= 3) ? "bg-amber-500" : h === "trial" ? "bg-sky-500" : "bg-emerald-500";
  return (
    <div className="flex flex-col gap-1">
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${d <= 0 ? 100 : pct}%` }} />
      </div>
      <div className="text-xs text-slate-500">
        {d <= 0 ? `Ended ${new Date(b.valid_until!).toLocaleDateString("en-IN")}` : `${d} ${d === 1 ? "day" : "days"} left · until ${new Date(b.valid_until!).toLocaleDateString("en-IN")}`}
      </div>
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-[#f97316]" : "bg-[#d6d6d0]"}`}
    >
      <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

export const inputCls =
  "w-full min-h-11 rounded-2xl bg-white ring-1 ring-[#e4e4df] focus:ring-2 focus:ring-[#f97316] outline-none px-3.5 text-ink";
export const btnPrimary =
  "inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-full bg-[#161616] hover:bg-black text-white font-bold disabled:opacity-60";
export const btnGhost =
  "inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-full bg-white hover:bg-[#f7f7f5] text-ink text-sm font-bold disabled:opacity-60";
export const btnAccent =
  "inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-full bg-[#f97316] hover:bg-[#ea6a0c] text-[#161616] font-extrabold disabled:opacity-60";
export const btnSoft =
  "inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-full bg-sand hover:bg-[#ebebe6] text-ink text-sm font-bold disabled:opacity-60";
