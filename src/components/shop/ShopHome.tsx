"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, Package, ReceiptText, ScanLine, Truck, Undo2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money } from "@/lib/format";
import { kindLabel } from "@/lib/shopKinds";
import { BusinessMark, PhoneTools } from "@/components/shell/Shell";
import { navFor } from "@/lib/nav";
import { GettingStarted } from "@/components/GettingStarted";
import { CountUp, card } from "./ui";

type Home = {
  sales: number; bills: number; last_week_same_time: number; profit: number; no_cost_sales: number;
  bought: number; bought_bills: number; credit_today: number; credit_bills: number;
  pay: Record<string, number>; hours: { h: number; t: number }[];
  top: { id: string; name: string; qty: number; amt: number; margin: number | null; sizes: string | null }[];
  customers_owe: number; customers_owing: number;
  suppliers: { id: string; name: string; balance: number; due_date: string | null }[];
};
type Overview = { low: { id: string; name: string; stock_qty: number; week_q: number; unit: string }[]; none: unknown[]; expiring: { name: string; worth: number }[]; fresh: unknown[] };

const PAY: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", online: "Online", credit: "Credit", exchange: "Exchange" };
const hourText = (h: number) => (h === 0 ? "12a" : h < 12 ? `${h}` : h === 12 ? "12" : `${h - 12}`);
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const dayText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Shop home: today's money, what needs doing, what sells, who owes whom. */
export function ShopHome() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, isOwner } = useStaff();
  const { items: nav } = navFor({ restaurant, settings, can, isOwner });
  const [d, setD] = useState<Home | null>(null);
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = () => {
      supabase.rpc("shop_home", { p_restaurant: restaurant.id }).then(({ data, error }) => {
        if (!alive) return;
        if (error) setError(error.message);
        else {
          setD(data as Home);
          setError("");
        }
      });
      if (settings.modules.stock) supabase.rpc("shop_overview", { p_restaurant: restaurant.id }).then(({ data }) => alive && data && setO(data as Overview));
    };
    load();
    const t = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [supabase, restaurant.id, settings.modules.stock]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLine = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" }).toUpperCase();
  const tagline = `${kindLabel(settings.shop_kind)} · ${d ? `${d.bills} bill${d.bills === 1 ? "" : "s"} today` : "today"}`;
  const day = new Date().toLocaleDateString("en-IN", { weekday: "long" });
  const trend = d && d.last_week_same_time > 0 ? Math.round(((d.sales - d.last_week_same_time) / d.last_week_same_time) * 100) : null;

  const bars = useMemo(() => {
    const m = new Map((d?.hours ?? []).map((x) => [x.h, Number(x.t)]));
    const from = Math.min(9, ...m.keys()), to = Math.max(19, ...m.keys());
    const list = Array.from({ length: to - from + 1 }, (_, i) => ({ h: from + i, v: m.get(from + i) ?? 0 }));
    const max = Math.max(1, ...list.map((x) => x.v));
    const best = list.reduce((a, b) => (b.v > a.v ? b : a), list[0]!);
    return list.map((x, i) => ({ ...x, pct: Math.max(x.v ? 6 : 3, Math.round((x.v / max) * 100)), best: x === best && x.v > 0, i }));
  }, [d]);

  const payLine = d ? Object.entries(d.pay).filter(([, v]) => Number(v) > 0).sort((a, b) => Number(b[1]) - Number(a[1])).map(([k, v]) => `${PAY[k] ?? k} ${money(Number(v))}`).join(" · ") : "";

  const needs = [
    ...(o?.expiring.length ? [{ title: `${o.expiring.length} batch${o.expiring.length === 1 ? "" : "es"} expire in 30 days`, sub: `Worth ${money(o.expiring.reduce((a, b) => a + Number(b.worth), 0))} at cost`, act: "See", href: "/stock?tab=expiring", tone: "exp" as const }] : []),
    ...(o?.low ?? []).slice(0, 3).map((x) => ({ title: x.name, sub: `${Number(x.stock_qty)} left${x.week_q ? ` · sells ${Number(x.week_q)} a week` : ""}`, act: "Reorder", href: "/stock?tab=order", tone: "stock" as const })),
    ...(o && (o.none as unknown[]).length ? [{ title: `${(o.none as unknown[]).length} sold out`, sub: "Nothing left to sell", act: "See", href: "/stock?tab=none", tone: "stock" as const }] : []),
    ...(d?.suppliers.filter((s) => s.due_date && s.due_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).slice(0, 1).map((s) => ({ title: `Pay ${s.name}`, sub: `${money(s.balance)} · due ${dayText(s.due_date!)}`, act: "Pay", href: `/suppliers?id=${s.id}`, tone: "buy" as const })) ?? []),
  ].slice(0, 4);
  const TONE = { stock: ["#FEF3C7", "#8A5A00", Package], exp: ["#FDECEC", "#B91C1C", Clock3], ret: ["#E0E7FF", "#3730A3", Undo2], buy: ["#DCFCE7", "#15803D", ReceiptText] } as const;

  const supOwe = d?.suppliers.reduce((a, b) => a + Number(b.balance), 0) ?? 0;
  const dueSoon = d?.suppliers.filter((s) => s.due_date && s.due_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).length ?? 0;

  const kpis = [
    { label: "Sales today", value: d?.sales ?? 0, note: trend == null ? `${d?.bills ?? 0} bills` : `${trend >= 0 ? "+" : ""}${trend}% on last ${day}`, dark: true },
    { label: "Profit today", value: d?.profit ?? 0, note: d && d.no_cost_sales > 0 ? `${money(d.no_cost_sales)} sold has no cost price` : "From cost price of items sold" },
    { label: "Bought today", value: d?.bought ?? 0, note: `${d?.bought_bills ?? 0} supplier bill${d?.bought_bills === 1 ? "" : "s"}` },
    { label: "Not paid yet", value: d?.credit_today ?? 0, note: `${d?.credit_bills ?? 0} credit bill${d?.credit_bills === 1 ? "" : "s"} today`, warm: true },
  ];

  return (
    <div className="pb-8 max-w-[1240px] mx-auto flex flex-col gap-5 md:gap-6 md:px-8 md:pt-6">
      {/* Phone header */}
      <div className="md:hidden bg-sidebar text-[#f3ece3] rounded-b-[30px] px-[18px] pt-5 pb-6 flex flex-col gap-[18px]">
        <div className="flex items-center gap-2.5">
          <BusinessMark size={38} />
          <div className="flex-1 min-w-0"><div className="font-bold text-sm truncate">{restaurant.name}</div><div className="text-[11px] text-[#a89e92]">{tagline}</div></div>
          <div className="[&_button]:!bg-white/10 [&_button]:!text-[#f3ece3]"><PhoneTools nav={nav} /></div>
        </div>
        <div className="mc-rise">
          <div className="text-xs font-bold text-[#a89e92]">Sales today</div>
          <div className="font-display text-[40px] leading-none mt-1"><CountUp value={d?.sales ?? 0} format={(n) => money(Math.round(n))} /></div>
          <p className="mt-1.5 text-[13px] text-[#c9bfb3]">
            Profit <b className="text-[#86efac]">{money(d?.profit ?? 0)}</b>{trend != null && <> · <span className={trend >= 0 ? "text-[#86efac]" : "text-[#fca5a5]"}>{trend >= 0 ? "▲" : "▼"} {Math.abs(trend)}%</span></>}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { href: "/pos", label: "New sale", Icon: ReceiptText, main: true },
            { href: "/scan", label: "Scan", Icon: ScanLine },
            { href: "/purchases/new", label: "Purchase", Icon: Truck },
          ].map((a, i) => (
            <Link key={a.label} href={a.href} className={`mc-tap mc-rise h-[78px] rounded-[20px] flex flex-col items-center justify-center gap-[7px] text-xs font-bold ${a.main ? "bg-bright text-on-bright mc-cta" : "bg-white/[.08]"}`} style={{ animationDelay: `${0.05 + i * 0.05}s` }}>
              <a.Icon size={22} aria-hidden />{a.label}
            </Link>
          ))}
        </div>
      </div>

      {/* Laptop header */}
      <header className="hidden md:flex mc-rise flex-wrap items-end justify-between gap-5">
        <div>
          <div className="text-xs font-extrabold tracking-[.12em] text-muted">{dateLine}</div>
          <h1 className="mt-1 font-display font-medium text-[44px] leading-[1.05] tracking-[-0.02em]">{greet}</h1>
          <p className="mt-2 text-[15px] text-ink-2">{tagline}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {can("stock") && <Link href="/purchases/new" className="h-12 px-[18px] rounded-2xl border border-line bg-white font-bold text-sm flex items-center gap-2 mc-tap"><Truck size={18} aria-hidden />Add purchase</Link>}
          {can("billing") && (
            <Link href="/pos" className="mc-tap mc-cta h-12 pl-5 pr-2 rounded-2xl bg-sidebar text-white font-bold text-sm flex items-center gap-3">New sale<span className="size-[34px] rounded-[11px] bg-bright text-on-bright grid place-items-center"><ArrowRight size={16} aria-hidden /></span></Link>
          )}
        </div>
      </header>

      <div className="px-4 md:px-0 flex flex-col gap-5 md:gap-6">
        <GettingStarted />
        {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

        <section aria-label="Key numbers" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3.5">
          {kpis.map((k, i) => (
            <div key={k.label} className={`mc-rise mc-lift rounded-[22px] border p-4 md:p-5 flex flex-col gap-1.5 ${k.dark ? "bg-sidebar text-[#F3ECE3] border-sidebar" : k.warm ? "bg-[#FFF4E8] text-[#7C2D12] border-[#FED7AA]" : "bg-white border-line"}`} style={{ animationDelay: `${i * 0.04}s` }}>
              <span className={`text-[13px] font-bold ${k.dark ? "text-[#CFC4B6]" : "text-muted"}`}>{k.label}</span>
              <span className="font-display text-[26px] md:text-[32px] leading-none"><CountUp value={Number(k.value)} format={(n) => money(Math.round(n))} /></span>
              <span className={`text-xs ${k.dark ? "text-[#a89e92]" : "text-ink-2"}`}>{k.note}</span>
            </div>
          ))}
        </section>

        <div className="grid lg:grid-cols-[1.35fr_1fr] gap-5">
          <section aria-label="Sales by hour" className={`${card} p-5 mc-rise`}>
            <div className="flex justify-between items-baseline gap-3 flex-wrap">
              <h2 className="font-display text-[22px]">Sales today</h2>
              <span className="text-xs text-ink-2">{payLine || "No sales yet"}</span>
            </div>
            <div className="mt-4 h-[150px] flex items-end gap-1.5" role="img" aria-label="Sales for each hour today">
              {bars.map((b) => (
                <div key={b.h} className="flex-1 h-full flex flex-col justify-end items-center gap-1.5" title={`${hourText(b.h)}: ${money(b.v)}`}>
                  <div className={`w-full rounded-t-[8px] origin-bottom animate-[mc-grow_.7s_cubic-bezier(.2,.8,.2,1)_both] ${b.best ? "bg-bright" : b.h > hour ? "bg-track" : "bg-[#FDBA74]"}`} style={{ height: `${b.pct}%`, animationDelay: `${b.i * 0.04}s` }} />
                  <span className="text-[11px] text-muted font-semibold">{hourText(b.h)}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="Needs you" className={`${card} p-5 mc-rise`}>
            <h2 className="font-display text-[22px]">Needs you</h2>
            {needs.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">Nothing waiting. Stock, dates and supplier dues show here when they need you.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2">
                {needs.map((n, i) => {
                  const [bg, fg, Icon] = TONE[n.tone];
                  return (
                    <li key={n.title + i} className="mc-rise" style={{ animationDelay: `${0.1 + i * 0.06}s` }}>
                      <Link href={n.href} className="mc-tap flex items-center gap-3 rounded-2xl p-2.5 hover:bg-sand">
                        <span className="size-10 rounded-xl grid place-items-center shrink-0" style={{ background: bg, color: fg }}><Icon size={18} aria-hidden /></span>
                        <span className="flex-1 min-w-0"><b className="block text-sm truncate">{n.title}</b><span className="block text-xs text-ink-2 truncate">{n.sub}</span></span>
                        <span className="text-xs font-extrabold px-3 h-8 rounded-full grid place-items-center" style={{ background: bg, color: fg }}>{n.act}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="grid lg:grid-cols-[1.35fr_1fr] gap-5">
          <section aria-label="Selling most this week" className={`${card} p-5 mc-rise`}>
            <h2 className="font-display text-[22px]">Selling most this week</h2>
            {!d?.top.length ? (
              <p className="mt-3 text-sm text-ink-2">Your best sellers show here after a few sales.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {d.top.map((t, i) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5 mc-rise" style={{ animationDelay: `${i * 0.05}s` }}>
                    <span className="size-10 rounded-xl bg-sand grid place-items-center text-xs font-extrabold text-ink-2">{initials(t.name)}</span>
                    <span className="flex-1 min-w-0"><b className="block text-sm truncate">{t.name}</b><span className="block text-xs text-ink-2 truncate">{Number(t.qty)} sold{t.sizes ? ` · ${t.sizes}` : ""}</span></span>
                    <span className="text-right"><b className="block text-sm">{money(t.amt)}</b>{t.margin != null && <span className="block text-xs font-bold text-[#15803D]">{t.margin}% margin</span>}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Money owed" className={`${card} p-5 mc-rise flex flex-col gap-3`}>
            <h2 className="font-display text-[22px]">Money owed</h2>
            <Link href="/khata" className="mc-tap rounded-2xl bg-[#ECFDF3] p-4 flex justify-between items-center gap-3">
              <span><span className="block text-xs font-bold text-[#15803D]">Customers owe you</span><b className="font-display text-[26px] leading-tight">{money(d?.customers_owe ?? 0)}</b><span className="block text-xs text-ink-2">{d?.customers_owing ?? 0} customers</span></span>
              <ArrowRight size={18} aria-hidden />
            </Link>
            <Link href="/suppliers" className="mc-tap rounded-2xl bg-[#FFF4E8] p-4 flex justify-between items-center gap-3">
              <span><span className="block text-xs font-bold text-[#C2410C]">You owe suppliers</span><b className="font-display text-[26px] leading-tight">{money(supOwe)}</b><span className="block text-xs text-ink-2">{d?.suppliers.length ?? 0} suppliers{dueSoon ? ` · ${dueSoon} due this week` : ""}</span></span>
              <ArrowRight size={18} aria-hidden />
            </Link>
            {d?.suppliers.slice(0, 3).map((s) => (
              <Link key={s.id} href={`/suppliers?id=${s.id}`} className="flex justify-between text-sm px-1 hover:underline">
                <span className="truncate"><b>{s.name}</b>{s.due_date && <span className="text-ink-2"> · due {dayText(s.due_date)}</span>}</span>
                <b>{money(s.balance)}</b>
              </Link>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
