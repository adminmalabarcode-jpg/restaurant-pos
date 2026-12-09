"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Building2, CalendarClock, Clock3, IndianRupee, Plus, Receipt, Sparkles, TrendingUp, UserX } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useAdmin } from "@/components/admin/AdminContext";
import { BizAvatar, Card, CardTitle, HealthPill, StatCard, TypeIcon } from "@/components/admin/ui";
import { TYPE_LABEL, cash, daysLeft, healthOf, inr, relTime, type Biz } from "@/lib/admin";
import type { BusinessType } from "@/lib/types";
import { toneByKey } from "@/lib/palette";

const TYPE_TONE: Record<string, ReturnType<typeof toneByKey>> = { restaurant: toneByKey("coral"), retail: toneByKey("teal"), salon: toneByKey("rose"), lodge: toneByKey("sky"), clinic: toneByKey("mint") };
// A type added later still draws, in a neutral tone.
const toneOf = (t: string) => TYPE_TONE[t] ?? toneByKey("grape");

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

interface Day {
  day: string;
  bills: number;
  sales: number;
}

export default function AdminOverview() {
  const supabase = supabaseBrowser();
  const { businesses: list, loading } = useAdmin();
  const [days, setDays] = useState<Day[]>([]);
  const [cur, setCur] = useState<"IN" | "AE">("IN");
  const hasUae = list.some((b) => b.country === "AE");

  useEffect(() => {
    supabase.rpc("admin_daily_sales", { p_days: 14, p_country: cur }).then(({ data }: { data: Day[] | null }) => {
      setDays((data ?? []).map((d) => ({ day: d.day, bills: Number(d.bills), sales: Number(d.sales) })));
    });
  }, [supabase, cur]);

  const k = useMemo(() => {
    const c = { total: list.length, paid: 0, trial: 0, ending: 0, locked: 0, salesToday: 0, billsToday: 0, staff: 0, sales30: 0, salesTodayAE: 0, sales30AE: 0 };
    for (const b of list) {
      const h = healthOf(b);
      if (h === "paid") c.paid++;
      if (h === "trial") c.trial++;
      if (h === "ending") c.ending++;
      if (h === "expired" || h === "paused") c.locked++;
      if (b.country === "AE") {
        c.salesTodayAE += b.sales_today;
        c.sales30AE += b.sales_30d;
      } else {
        c.salesToday += b.sales_today;
        c.sales30 += b.sales_30d;
      }
      c.billsToday += b.bills_today;
      c.staff += b.staff_count;
    }
    return c;
  }, [list]);

  // Things the super admin should act on, most urgent first.
  const attention = useMemo(() => {
    const out: { b: Biz; icon: typeof Clock3; text: string; tone: string }[] = [];
    for (const b of list) {
      const h = healthOf(b);
      const d = daysLeft(b);
      if (h === "expired") out.push({ b, icon: AlertTriangle, text: b.status === "trial" ? "Trial ended — billing locked" : "Plan expired — billing locked", tone: "text-rose-600 bg-rose-50" });
      else if ((h === "trial" || h === "ending") && d !== null && d <= 3) out.push({ b, icon: CalendarClock, text: `${h === "trial" ? "Trial" : "Plan"} ends in ${d} ${d === 1 ? "day" : "days"}`, tone: "text-amber-700 bg-amber-50" });
      if (b.owner_pending) out.push({ b, icon: UserX, text: `Owner ${b.owner_email} has not signed up yet`, tone: "text-slate-600 bg-slate-100" });
    }
    return out.slice(0, 8);
  }, [list]);

  const byType = useMemo(() => {
    const m: Record<BusinessType, number> = { restaurant: 0, retail: 0, salon: 0, lodge: 0, clinic: 0 };
    list.forEach((b) => (m[b.business_type] = (m[b.business_type] ?? 0) + 1));
    return m;
  }, [list]);

  const top = useMemo(() => [...list].sort((a, b) => b.sales_today - a.sales_today).filter((b) => b.sales_today > 0).slice(0, 5), [list]);
  const recent = useMemo(() => list.slice(0, 5), [list]);
  const maxDay = Math.max(1, ...days.map((d) => d.sales));
  const total14 = days.reduce((s, d) => s + d.sales, 0);

  return (
    <div className="p-4 md:p-6 lg:p-8 flex flex-col gap-5 max-w-7xl mx-auto">
      <section className="relative overflow-hidden rounded-[28px] p-5 md:p-7 text-white bg-gradient-to-br from-[#7B4BE6] via-[#6366F1] to-[#3B86F0] shadow-[0_20px_40px_-20px_#6532B8]">
        <span aria-hidden className="absolute -right-10 -top-10 size-48 rounded-full bg-white/10" />
        <span aria-hidden className="absolute right-24 -bottom-16 size-40 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white/80">{greeting()} 👋</p>
            <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">Control Center</h1>
            <p className="text-sm text-white/80 mt-1">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          </div>
          <Link href="/admin/businesses?new=1" className="inline-flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white text-[#6532B8] font-bold shadow-sm hover:bg-white/90">
            <Plus size={18} aria-hidden /> New business
          </Link>
        </div>
        <div className="relative mt-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-white/15 backdrop-blur p-3">
            <div className="text-xs font-semibold text-white/80">Sales today · India</div>
            <div className="font-display text-xl md:text-2xl font-extrabold">{inr(k.salesToday)}</div>
          </div>
          {hasUae && (
            <div className="rounded-2xl bg-white/15 backdrop-blur p-3">
              <div className="text-xs font-semibold text-white/80">Sales today · UAE</div>
              <div className="font-display text-xl md:text-2xl font-extrabold">{cash(k.salesTodayAE, "AE")}</div>
            </div>
          )}
          <div className="rounded-2xl bg-white/15 backdrop-blur p-3">
            <div className="text-xs font-semibold text-white/80">Bills today</div>
            <div className="font-display text-xl md:text-2xl font-extrabold">{k.billsToday}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Building2} label="Businesses" value={loading ? "…" : String(k.total)} sub={`${k.paid} paid · ${k.trial} on trial`} />
        <StatCard icon={IndianRupee} tone="emerald" label="Sales, last 30 days" value={inr(k.sales30)} sub={hasUae ? `+ ${cash(k.sales30AE, "AE")}` : `${k.staff} staff logins in use`} />
        <StatCard icon={CalendarClock} tone="amber" label="Ending in 7 days" value={String(k.ending)} sub="Paid plans to renew" />
        <StatCard icon={AlertTriangle} tone="rose" label="Locked" value={String(k.locked)} sub="Expired or paused" />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardTitle
            icon={TrendingUp}
            right={
              <span className="flex items-center gap-2">
                {hasUae && (
                  <span className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
                    {(["IN", "AE"] as const).map((c) => (
                      <button key={c} onClick={() => setCur(c)} aria-pressed={cur === c} className={`px-2 py-1 rounded-md ${cur === c ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>
                        {c === "IN" ? "India ₹" : "UAE AED"}
                      </button>
                    ))}
                  </span>
                )}
                <span className="text-sm font-semibold text-slate-900">{cash(total14, cur)}</span>
              </span>
            }
          >
            Sales, last 14 days
          </CardTitle>
          <div className="px-5 pb-5">
            <div className="h-44 flex items-end gap-1.5" role="img" aria-label="Sales per day for the last 14 days">
              {days.map((d) => {
                const h = Math.max(2, (d.sales / maxDay) * 100);
                const date = new Date(d.day);
                const today = d.day === days[days.length - 1]?.day;
                return (
                  <div key={d.day} className="flex-1 h-full flex flex-col justify-end items-center gap-1 group">
                    <div className="relative w-full flex justify-center">
                      <span className="pointer-events-none absolute bottom-full mb-1 whitespace-nowrap rounded-md bg-slate-900 text-white text-[11px] px-2 py-1 opacity-0 group-hover:opacity-100">
                        {cash(d.sales, cur)} · {d.bills} bills
                      </span>
                    </div>
                    <div
                      className={`w-full max-w-8 rounded-t-md ${today ? "bg-[#6532B8]" : "bg-[#D9C9FB] group-hover:bg-[#8C5CF0]"}`}
                      style={{ height: `${h}%` }}
                    />
                    <span className="text-[10px] text-slate-400">{date.getDate()}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-slate-500 mt-2">Settled bills across every {cur === "AE" ? "UAE" : "Indian"} business. Darker bar is today.</p>
          </div>
        </Card>

        <Card>
          <CardTitle icon={Sparkles}>By type</CardTitle>
          <ul className="px-5 pb-5 flex flex-col gap-3">
            {(Object.keys(byType) as BusinessType[]).map((t) => {
              const pct = k.total ? (byType[t] / k.total) * 100 : 0;
              return (
                <li key={t} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="size-8 rounded-lg grid place-items-center" style={{ background: toneOf(t).soft, color: toneOf(t).fg }}>
                      <TypeIcon type={t} />
                    </span>
                    <span className="flex-1 font-medium text-slate-700">{TYPE_LABEL[t]}</span>
                    <span className="font-semibold text-slate-900">{byType[t]}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: toneOf(t).dot }} />
                  </div>
                </li>
              );
            })}
            <li className="pt-2 border-t border-slate-100 text-sm flex justify-between">
              <span className="text-slate-500">Staff logins in use</span>
              <span className="font-semibold">{k.staff}</span>
            </li>
            <li className="text-sm flex justify-between">
              <span className="text-slate-500">Sales, last 30 days</span>
              <span className="font-semibold">{hasUae ? `${inr(k.sales30)} · ${cash(k.sales30AE, "AE")}` : inr(k.sales30)}</span>
            </li>
          </ul>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardTitle icon={AlertTriangle} right={attention.length > 0 ? <span className="text-xs rounded-full bg-rose-50 text-rose-700 px-2 py-0.5 font-semibold">{attention.length}</span> : null}>
            Needs attention
          </CardTitle>
          {attention.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-500">All good. No trials ending, nothing expired.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.map(({ b, icon: Icon, text, tone }, i) => (
                <li key={b.id + i}>
                  <Link href={`/admin/businesses/${b.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                    <span className={`size-9 rounded-xl grid place-items-center shrink-0 ${tone}`}>
                      <Icon size={18} aria-hidden />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 truncate">{b.name}</span>
                      <span className="block text-xs text-slate-500 truncate">{text}</span>
                    </span>
                    <ArrowRight size={16} className="text-slate-300" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle icon={Receipt}>{top.length > 0 ? "Top sellers today" : "Newest businesses"}</CardTitle>
          <ul className="divide-y divide-slate-100">
            {(top.length > 0 ? top : recent).map((b) => (
              <li key={b.id}>
                <Link href={`/admin/businesses/${b.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                  <BizAvatar b={b} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{b.name}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {TYPE_LABEL[b.business_type]} · {top.length > 0 ? `${b.bills_today} bills` : `added ${relTime(b.created_at)}`}
                    </span>
                  </span>
                  {top.length > 0 ? <span className="text-sm font-semibold">{cash(b.sales_today, b.country)}</span> : <HealthPill b={b} />}
                </Link>
              </li>
            ))}
            {list.length === 0 && !loading && <li className="px-5 pb-5 text-sm text-slate-500">No businesses yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
