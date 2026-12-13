"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money, shiftDate, todayLocal } from "@/lib/format";
import { hourLabel, METHOD_LABEL, type DayReport } from "@/lib/report-types";
import { ORDER_TYPE_LABEL, type OrderType } from "@/lib/types";
import { navFor } from "@/lib/nav";
import { AlertList, PhoneTools } from "@/components/shell/Shell";
import { GettingStarted } from "@/components/GettingStarted";

type Period = "today" | "yesterday" | "week";
const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "Last 7 days" },
];

type Sum = {
  total: number;
  bills: number;
  avg: number;
  payments: Record<string, number>;
  types: Record<string, { bills: number; total: number }>;
  hours: Map<number, number>;
  top: { name: string; qty: number; amount: number }[];
  open: { bills: number; total: number };
};

function sum(reports: DayReport[]): Sum {
  const s: Sum = { total: 0, bills: 0, avg: 0, payments: {}, types: {}, hours: new Map(), top: [], open: { bills: 0, total: 0 } };
  const items = new Map<string, { qty: number; amount: number }>();
  for (const r of reports) {
    s.total += Number(r.totals.total);
    s.bills += Number(r.totals.bills);
    for (const [k, v] of Object.entries(r.payments ?? {})) s.payments[k] = (s.payments[k] ?? 0) + Number(v);
    for (const [k, v] of Object.entries(r.order_types ?? {})) {
      const t = (s.types[k] ??= { bills: 0, total: 0 });
      t.bills += Number(v.bills);
      t.total += Number(v.total);
    }
    for (const h of r.hours ?? []) s.hours.set(h.hour, (s.hours.get(h.hour) ?? 0) + Number(h.total));
    for (const i of r.top_items ?? []) {
      const x = items.get(i.name) ?? { qty: 0, amount: 0 };
      x.qty += Number(i.qty);
      x.amount += Number(i.amount);
      items.set(i.name, x);
    }
  }
  s.avg = s.bills ? s.total / s.bills : 0;
  s.top = [...items.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.amount - a.amount).slice(0, 5);
  s.open = reports[reports.length - 1]?.open_now ?? s.open;
  return s;
}

/** Home: today's money at a glance, compared with the same day last week, and what needs doing. */
export default function HomePage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, isOwner } = useStaff();
  const [period, setPeriod] = useState<Period>("today");
  const [now, setNow] = useState<Sum | null>(null);
  const [before, setBefore] = useState<Sum | null>(null);
  const [rooms, setRooms] = useState<{ total: number; taken: number } | null>(null);
  const [error, setError] = useState("");
  const { items: nav } = navFor({ restaurant, settings, can, isOwner });
  const today = todayLocal();

  useEffect(() => {
    let alive = true;
    const days = period === "today" ? [today] : period === "yesterday" ? [shiftDate(today, -1)] : Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
    const comp = days.map((d) => shiftDate(d, -7));
    const get = (d: string) => supabase.rpc("day_report", { p_restaurant: restaurant.id, p_day: d }).then(({ data, error }) => {
      if (error) throw error;
      return data as DayReport;
    });
    Promise.all([Promise.all(days.map(get)), Promise.all(comp.map(get))])
      .then(([a, b]) => {
        if (!alive) return;
        setNow(sum(a));
        setBefore(sum(b));
        setError("");
      })
      .catch((e) => alive && setError(e?.message ?? "Could not load the figures"));
    return () => {
      alive = false;
    };
  }, [supabase, restaurant.id, period, today]);

  useEffect(() => {
    if (!settings.modules.rooms) return;
    Promise.all([
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id).neq("status", "out_of_order"),
      supabase.from("stays").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id).in("status", ["booked", "in_house"]).lte("check_in", today).gt("check_out", today),
    ]).then(([r, s]) => setRooms({ total: r.count ?? 0, taken: s.count ?? 0 }));
  }, [supabase, restaurant.id, settings.modules.rooms, today]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const compareWord = period === "week" ? "the 7 days before" : `last ${new Date(`${period === "today" ? today : shiftDate(today, -1)}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long" })}`;

  const bars = useMemo(() => {
    if (!now) return [];
    const keys = [...now.hours.keys(), ...(before ? [...before.hours.keys()] : [])];
    const from = Math.min(9, ...keys), to = Math.max(22, ...keys);
    const list = Array.from({ length: to - from + 1 }, (_, i) => ({ h: from + i, v: now.hours.get(from + i) ?? 0 }));
    const max = Math.max(1, ...list.map((x) => x.v));
    const best = list.reduce((a, b) => (b.v > a.v ? b : a), list[0]);
    return list.map((x) => ({ ...x, pct: Math.max(x.v ? 4 : 2, Math.round((x.v / max) * 100)), best: x === best && x.v > 0, future: period === "today" && x.h > hour }));
  }, [now, before, period, hour]);

  const trend = (a: number, b: number, asMoney = false) => {
    if (!b) return a ? { text: "New", up: true } : null;
    const pct = Math.round(((a - b) / b) * 100);
    return { text: `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}%`, up: pct >= 0, was: asMoney ? money(b) : String(b) };
  };
  const payTotal = now ? Object.values(now.payments).reduce((a, b) => a + b, 0) : 0;
  const best = bars.find((b) => b.best);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 max-w-[1400px] mx-auto flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3 md:block min-w-0 flex-1">
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] md:text-[40px] leading-tight md:leading-[48px] font-semibold tracking-[-0.03em] truncate">{greet}</h1>
            <p className="text-sm text-muted">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })} · {restaurant.name}</p>
          </div>
          <div className="md:hidden"><PhoneTools nav={nav} /></div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div role="tablist" aria-label="Period" className="flex-1 md:flex-none grid grid-cols-3 gap-1 p-1 bg-white rounded-full">
            {PERIODS.map((p) => (
              <button key={p.key} role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)}
                className={`h-9 px-3 md:px-4 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${period === p.key ? "bg-brand text-white" : "text-ink-2 hover:bg-sand"}`}>{p.label}</button>
            ))}
          </div>
          {can("billing") && (
            <Link href="/pos" className="hidden md:flex h-11 pl-5 pr-1.5 rounded-full bg-ink text-white items-center gap-3 text-sm font-bold">
              New order <span className="size-8 rounded-full bg-bright text-on-bright grid place-items-center"><ArrowRight size={16} aria-hidden /></span>
            </Link>
          )}
        </div>
      </header>

      <GettingStarted />

      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

      <section aria-label="Key numbers" className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <Kpi label="Sales" value={now ? money(now.total) : "—"} t={now && before ? trend(now.total, before.total, true) : null} note={before ? `${compareWord}: ${money(before.total)}` : ""} />
        <Kpi label="Bills" value={now ? String(now.bills) : "—"} t={now && before ? trend(now.bills, before.bills) : null}
          note={now ? Object.entries(now.types).map(([k, v]) => `${v.bills} ${(ORDER_TYPE_LABEL[k as OrderType] ?? k).toLowerCase()}`).join(" · ") : ""} />
        <Kpi label="Average bill" value={now ? money(now.avg) : "—"} t={now && before ? trend(Math.round(now.avg), Math.round(before.avg), true) : null} note={before ? `${compareWord}: ${money(before.avg)}` : ""} />
        {rooms ? (
          <Kpi label="Rooms tonight" value={`${rooms.taken} of ${rooms.total}`} t={null} note={rooms.total ? `${Math.round((rooms.taken / rooms.total) * 100)}% full` : ""} href="/rooms" />
        ) : (
          <Kpi label="Open bills" value={now ? String(now.open.bills) : "—"} t={null} note={now?.open.bills ? `${money(now.open.total)} not paid yet` : "Nothing waiting"} href="/held" />
        )}
      </section>

      <section aria-label="Sales by hour" className="bg-white rounded-[24px] p-4 md:p-5 flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold">Sales by hour</h2>
          {best && <span className="text-sm text-muted">Busiest {hourLabel(best.h)} · {money(best.v)}</span>}
        </div>
        <div className="grid items-end gap-1 md:gap-2 h-40 md:h-56 border-b border-line" style={{ gridTemplateColumns: `repeat(${bars.length || 14}, minmax(0, 1fr))` }}>
          {bars.map((b) => (
            <div key={b.h} title={`${hourLabel(b.h)}: ${money(b.v)}`} aria-label={`${hourLabel(b.h)}: ${money(b.v)}`} role="img"
              className="rounded-t-[8px] rounded-b-[3px]"
              style={{ height: `${b.pct}%`, background: b.best ? "var(--color-bright)" : b.future ? "repeating-linear-gradient(135deg, var(--color-track) 0 4px, transparent 4px 8px)" : "var(--color-ink-2)" }} />
          ))}
        </div>
        <div className="grid gap-1 md:gap-2 text-[11px] font-semibold text-muted text-center" style={{ gridTemplateColumns: `repeat(${bars.length || 14}, minmax(0, 1fr))` }}>
          {bars.map((b, i) => <span key={b.h} className={i % 2 ? "invisible md:visible" : ""}>{hourLabel(b.h)}</span>)}
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <section aria-label="Money in" className="bg-white rounded-[24px] p-5 flex flex-col gap-4">
          <h2 className="text-lg font-bold">Money in</h2>
          <div className="flex items-baseline gap-3 flex-wrap"><span className="text-[36px] leading-none font-bold tracking-[-0.02em]">{money(payTotal)}</span><span className="text-sm text-muted">{now?.bills ?? 0} bills</span></div>
          {now && Object.entries(now.payments).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v], i) => (
            <div key={k} className="flex flex-col gap-2">
              <div className="flex justify-between text-sm"><span className="font-semibold text-ink-2">{METHOD_LABEL[k] ?? k}</span><strong>{money(v)}</strong></div>
              <div className="h-2.5 rounded-full bg-sand overflow-hidden"><div className="h-full rounded-full" style={{ width: `${(v / (payTotal || 1)) * 100}%`, background: ["var(--color-bright)", "var(--color-ink-2)", "#3b82f6", "#a3a39c", "#22c55e"][i % 5] }} /></div>
            </div>
          ))}
          {now && payTotal === 0 && <p className="text-sm text-muted">No payments yet.</p>}
        </section>

        <section aria-label="Top items" className="bg-white rounded-[24px] p-5 flex flex-col">
          <div className="flex items-center justify-between pb-2"><h2 className="text-lg font-bold">Top items</h2><Link href="/reports" className="text-sm font-bold text-brand min-h-11 grid place-items-center">All reports</Link></div>
          {now?.top.map((t, i) => (
            <div key={t.name} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 min-h-12 border-t border-sand">
              <span className="text-[13px] font-extrabold text-muted">{i + 1}</span>
              <span className="text-sm font-semibold truncate">{t.name}</span>
              <span className="text-sm font-bold text-right">{Number(t.qty)} <span className="text-muted font-semibold">· {money(t.amount)}</span></span>
            </div>
          ))}
          {now && now.top.length === 0 && <p className="text-sm text-muted py-4">Nothing sold yet.</p>}
        </section>

        <section aria-label="Needs you" className="bg-sidebar text-sidebar-fg rounded-[24px] p-3 flex flex-col md:col-span-2 xl:col-span-1">
          <h2 className="px-3 pt-2 pb-1 text-lg font-bold">Needs you</h2>
          <AlertList dark />
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, t, note, href }: { label: string; value: string; t: { text: string; up: boolean } | null; note: string; href?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-muted">{label}</span>
        {t && <span className={`h-6 px-2 rounded-full text-xs font-extrabold flex items-center ${t.up ? "bg-[#e9f7ee] text-[#15803d]" : "bg-[#fdecec] text-[#b91c1c]"}`}>{t.text}</span>}
      </div>
      <span className="text-[26px] md:text-[34px] leading-tight font-bold tracking-[-0.02em] truncate">{value}</span>
      <span className="text-xs md:text-[13px] text-muted line-clamp-2 min-h-[2.5em]">{note}</span>
    </>
  );
  const cls = "bg-white rounded-[24px] p-4 md:p-5 flex flex-col gap-2 min-w-0";
  return href ? <Link href={href} className={`${cls} hover:shadow-[var(--shadow-float)] transition-shadow`}>{body}</Link> : <div className={cls}>{body}</div>;
}
