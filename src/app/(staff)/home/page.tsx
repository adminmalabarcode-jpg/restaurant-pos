"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarPlus, ReceiptText, UserPlus, Users } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money, shiftDate, todayLocal } from "@/lib/format";
import { hourLabel, METHOD_LABEL, type DayReport } from "@/lib/report-types";
import { ORDER_TYPE_LABEL, type OrderType } from "@/lib/types";
import { navFor } from "@/lib/nav";
import { AlertList, BusinessMark, PhoneTools } from "@/components/shell/Shell";
import { StylistsToday, UpNext, salonSummary, useSalonDay } from "@/components/home/SalonToday";
import { termsOf } from "@/lib/business";
import { GettingStarted } from "@/components/GettingStarted";
import { ShopHome } from "@/components/shop/ShopHome";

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
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail") return <ShopHome />;
  return <OtherHome />;
}

function OtherHome() {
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
  const salon = Boolean(settings.modules.appointments) && restaurant.allowed_modules?.appointments !== false && restaurant.business_type !== "clinic";
  const salonDay = useSalonDay(salon);
  const terms = termsOf(restaurant.business_type);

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
  const salesTrend = now && before ? trend(now.total, before.total, true) : null;
  const dateLine = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const summary = salon ? salonSummary(salonDay) : now ? `${money(now.total)} so far today.` : "";
  const PAY_COLORS = ["#F97316", "#3B342D", "#C8B9A6", "#3B82F6", "#22C55E"];

  const actions = [
    ...(salon ? [{ href: "/calendar", label: "Walk-in", icon: UserPlus }, { href: "/calendar", label: "Book", icon: CalendarPlus }] : []),
    ...(can("billing") ? [{ href: "/pos", label: "New bill", icon: ReceiptText }] : []),
    ...(can("customers") || isOwner ? [{ href: "/customers", label: "Clients", icon: Users }] : []),
  ].slice(0, 4);

  const kpis = (
    <section aria-label="Key numbers" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3.5">
      <Kpi i={0} label="Sales" value={now ? money(now.total) : "—"} t={salesTrend} note={before ? `${compareWord}: ${money(before.total)}` : ""} />
      <Kpi i={1} label={salon ? "Clients served" : "Bills"} value={now ? String(now.bills) : "—"} t={now && before ? trend(now.bills, before.bills) : null}
        note={now ? Object.entries(now.types).map(([k, v]) => `${v.bills} ${(ORDER_TYPE_LABEL[k as OrderType] ?? k).toLowerCase()}`).join(" · ") : ""} />
      <Kpi i={2} label="Average bill" value={now ? money(now.avg) : "—"} t={now && before ? trend(Math.round(now.avg), Math.round(before.avg), true) : null} note={before ? `${compareWord}: ${money(before.avg)}` : ""} />
      {rooms ? (
        <Kpi i={3} label="Rooms tonight" value={`${rooms.taken} of ${rooms.total}`} t={null} note={rooms.total ? `${Math.round((rooms.taken / rooms.total) * 100)}% full` : ""} href="/rooms" />
      ) : (
        <Kpi i={3} label="Not paid yet" value={now ? money(now.open.total) : "—"} t={null} note={now?.open.bills ? `${now.open.bills} open bill${now.open.bills === 1 ? "" : "s"}` : "Nothing waiting"} href="/held" warn={Boolean(now?.open.bills)} />
      )}
    </section>
  );

  return (
    <div className="pb-8 max-w-[1240px] mx-auto flex flex-col gap-5 md:gap-6 md:px-8 md:pt-6">
      {/* Phone: dark header with the day's money and the four things people do most. */}
      <div className="md:hidden bg-sidebar text-[#f3ece3] rounded-b-[30px] px-[18px] pt-5 pb-6 flex flex-col gap-[18px]">
        <div className="flex items-center gap-2.5">
          <BusinessMark size={38} />
          <div className="flex-1 min-w-0"><div className="font-bold text-sm truncate">{restaurant.name}</div><div className="text-[11px] text-[#a89e92]">{new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</div></div>
          <div className="[&_button]:!bg-white/10 [&_button]:!text-[#f3ece3]"><PhoneTools nav={nav} /></div>
        </div>
        <div className="mc-rise">
          <h1 className="font-display font-medium text-[30px] leading-[1.1]">{greet}</h1>
          <p className="mt-1.5 text-[13px] text-[#c9bfb3]">
            {now ? money(now.total) : "—"} today{salesTrend ? <> · <span className={`font-bold ${salesTrend.up ? "text-[#86efac]" : "text-[#fca5a5]"}`}>{salesTrend.text}</span> on {compareWord}</> : null}
          </p>
        </div>
        {actions.length > 0 && (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` }}>
            {actions.map((a, i) => {
              const Icon = a.icon;
              const main = a.href === "/pos";
              return (
                <Link key={a.label} href={a.href} className={`mc-tap mc-rise h-[78px] rounded-[20px] flex flex-col items-center justify-center gap-[7px] text-xs font-bold ${main ? "bg-bright text-on-bright" : "bg-white/[.08]"}`} style={{ animationDelay: `${0.05 + i * 0.05}s` }}>
                  <Icon size={22} aria-hidden />{a.label}
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Laptop header. */}
      <header className="hidden md:flex mc-rise flex-wrap items-end justify-between gap-5">
        <div>
          <div className="text-[13px] font-semibold text-muted">{dateLine}</div>
          <h1 className="mt-1 font-display font-medium text-[44px] leading-[1.05] tracking-[-0.02em]">{greet}</h1>
          {summary && <p className="mt-2 text-[15px] text-ink-2">{summary}</p>}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {salon && <Link href="/calendar" className="h-12 px-[18px] rounded-2xl border border-line bg-white font-bold text-sm flex items-center gap-2"><UserPlus size={18} aria-hidden />Walk-in</Link>}
          {salon && <Link href="/calendar" className="h-12 px-[18px] rounded-2xl border border-line bg-white font-bold text-sm flex items-center gap-2"><CalendarPlus size={18} aria-hidden />Book</Link>}
          {can("billing") && (
            <Link href="/pos" className="h-12 pl-5 pr-2 rounded-2xl bg-sidebar text-white font-bold text-sm flex items-center gap-3">New bill<span className="size-[34px] rounded-[11px] bg-bright text-on-bright grid place-items-center"><ArrowRight size={16} aria-hidden /></span></Link>
          )}
        </div>
      </header>

      <div className="px-4 md:px-0 flex flex-col gap-5 md:gap-6">
        <GettingStarted />
        {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

        {salon && <div className="hidden md:block"><UpNext data={salonDay} /></div>}
        {salon && <div className="md:hidden"><UpNext data={salonDay} phone /></div>}

        <div className="flex flex-wrap justify-between items-center gap-3">
          <h2 className="font-display font-medium text-[22px] md:text-[26px]">How {period === "week" ? "the week went" : period === "yesterday" ? "yesterday went" : "today is going"}</h2>
          <div role="tablist" aria-label="Period" className="flex gap-1 p-1 bg-white rounded-full border border-line">
            {PERIODS.map((p) => (
              <button key={p.key} role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)}
                className={`h-9 px-3.5 md:px-4 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${period === p.key ? "bg-sidebar text-white" : "text-ink-2 hover:bg-sand"}`}>{p.label}</button>
            ))}
          </div>
        </div>

        {kpis}

        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))]">
          <section aria-label="Sales by hour" className="mc-rise bg-white border border-line rounded-[28px] p-5 flex flex-col gap-3.5" style={{ animationDelay: ".2s" }}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-base font-bold">Sales by hour</h3>
              {best && <span className="text-xs text-muted">Busiest {hourLabel(best.h)} · {money(best.v)}</span>}
            </div>
            <div className="grid items-end gap-1 md:gap-2 h-[170px] border-b border-line" style={{ gridTemplateColumns: `repeat(${bars.length || 14}, minmax(0, 1fr))` }}>
              {bars.map((b, i) => (
                <div key={b.h} title={`${hourLabel(b.h)}: ${money(b.v)}`} aria-label={`${hourLabel(b.h)}: ${money(b.v)}`} role="img"
                  className="rounded-t-[10px] rounded-b-[4px] origin-bottom animate-[mc-grow_.9s_cubic-bezier(.2,.8,.2,1)_both]"
                  style={{ height: `${b.pct}%`, animationDelay: `${i * 0.04}s`, background: b.best ? "var(--color-bright)" : b.future ? "repeating-linear-gradient(135deg, var(--color-track) 0 4px, transparent 4px 8px)" : "#3B342D" }} />
              ))}
            </div>
            <div className="grid gap-1 md:gap-2 text-[11px] font-semibold text-muted text-center" style={{ gridTemplateColumns: `repeat(${bars.length || 14}, minmax(0, 1fr))` }}>
              {bars.map((b, i) => <span key={b.h} className={i % 3 ? "invisible" : ""}>{hourLabel(b.h)}</span>)}
            </div>
          </section>
          {salon ? (
            <>
              <div className="hidden md:contents"><StylistsToday data={salonDay} /></div>
              <div className="md:hidden"><StylistsToday data={salonDay} phone /></div>
            </>
          ) : null}
        </div>

        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]">
          <section aria-label="Money in" className="mc-rise bg-white border border-line rounded-[28px] p-5 flex flex-col gap-3.5" style={{ animationDelay: ".3s" }}>
            <h3 className="text-base font-bold">Money in</h3>
            <div className="flex items-baseline gap-2.5 flex-wrap"><span className="text-[30px] leading-none font-extrabold tracking-[-0.02em]">{money(payTotal)}</span><span className="text-[13px] text-muted">{now?.bills ?? 0} bills</span></div>
            {now && Object.entries(now.payments).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v], i) => (
              <div key={k} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[13px]"><span className="font-semibold text-ink-2">{METHOD_LABEL[k] ?? k}</span><strong>{money(v)}</strong></div>
                <div className="h-2 rounded-full bg-track overflow-hidden"><div className="h-full rounded-full animate-[mc-bar_1s_ease_both]" style={{ width: `${(v / (payTotal || 1)) * 100}%`, background: PAY_COLORS[i % 5] }} /></div>
              </div>
            ))}
            {now && payTotal === 0 && <p className="text-sm text-muted">No payments yet.</p>}
          </section>

          <section aria-label={`Top ${terms.items}`} className="mc-rise bg-white border border-line rounded-[28px] p-5 flex flex-col gap-1" style={{ animationDelay: ".34s" }}>
            <div className="flex items-center justify-between pb-2"><h3 className="text-base font-bold">Top {terms.items.toLowerCase()}</h3><Link href="/reports" className="text-[13px] font-bold text-brand min-h-11 grid place-items-center">Reports</Link></div>
            {now?.top.map((t, i) => (
              <div key={t.name} className="flex items-center gap-3 min-h-11 border-t border-line">
                <span className="w-[22px] font-extrabold text-[13px] text-[#b0a598]">{i + 1}</span>
                <span className="flex-1 text-sm font-semibold truncate">{t.name}</span>
                <span className="text-[13px] font-bold">{Number(t.qty)} · {money(t.amount)}</span>
              </div>
            ))}
            {now && now.top.length === 0 && <p className="text-sm text-muted py-4">Nothing sold yet.</p>}
          </section>

          <section aria-label="Needs you" className="mc-rise bg-[#fff4e8] border border-[#f7d9b8] rounded-[28px] p-3 flex flex-col" style={{ animationDelay: ".38s" }}>
            <h3 className="px-3 pt-2 pb-1 text-base font-bold">Needs you</h3>
            <AlertList />
          </section>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, t, note, href, i, warn = false }: { label: string; value: string; t: { text: string; up: boolean } | null; note: string; href?: string; i: number; warn?: boolean }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] md:text-[13px] font-bold text-muted">{label}</span>
        {t && <span className={`h-6 px-2 rounded-full text-xs font-extrabold flex items-center ${t.up ? "bg-[#e9f7ee] text-[#15803d]" : "bg-[#fdecec] text-[#b91c1c]"}`}>{t.text}</span>}
      </div>
      <span className={`text-[24px] md:text-[32px] leading-tight font-extrabold tracking-[-0.02em] truncate ${warn ? "text-[#b91c1c]" : ""}`}>{value}</span>
      <span className="text-[11px] md:text-xs text-muted line-clamp-2 min-h-[2.5em]">{note}</span>
    </>
  );
  const cls = "mc-rise mc-lift bg-white border border-line rounded-[22px] md:rounded-[24px] p-3.5 md:p-5 flex flex-col gap-1 md:gap-1.5 min-w-0";
  const style = { animationDelay: `${0.1 + i * 0.06}s` };
  return href ? <Link href={href} className={cls} style={style}>{body}</Link> : <div className={cls} style={style}>{body}</div>;
}
