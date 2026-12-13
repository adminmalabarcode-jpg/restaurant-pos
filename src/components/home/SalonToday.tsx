"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money } from "@/lib/format";
import { zoneOffset } from "@/lib/locale";
import { addDays, bookingOf, clock, dayKey, minOfDay, toMin } from "@/lib/salon";
import type { Appointment, Stylist } from "@/lib/types";

const TINTS = ["#FDBA74", "#F9A8D4", "#A5B4FC", "#99F6E4", "#FDE68A", "#C4B5FD"];
const RINGS = ["#F97316", "#EC4899", "#6366F1", "#14B8A6", "#D97706", "#8B5CF6"];
const initials = (s: string | null) => (s ?? "Walk-in").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export interface SalonDay {
  stylists: Stylist[];
  appts: Appointment[];
  sales: Record<string, number>;
  now: number;
}

/** Today's bookings and each stylist's billed services, for the salon Home page. */
export function useSalonDay(enabled = true): SalonDay | null {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [data, setData] = useState<SalonDay | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = async () => {
      const day = dayKey(new Date());
      const from = `${day}T00:00:00${zoneOffset(day)}`;
      const to = `${addDays(day, 1)}T00:00:00${zoneOffset(addDays(day, 1))}`;
      const [s, a, o] = await Promise.all([
        supabase.from("stylists").select("*").eq("restaurant_id", restaurant.id).eq("active", true).order("sort").order("name"),
        supabase.from("appointments").select("*").eq("restaurant_id", restaurant.id).gte("starts_at", from).lt("starts_at", to).neq("status", "cancelled").order("starts_at"),
        supabase.from("order_items").select("stylist_id, line_total, orders!inner(status, settled_at)").eq("restaurant_id", restaurant.id).eq("orders.status", "settled").gte("orders.settled_at", from).lt("orders.settled_at", to).not("stylist_id", "is", null),
      ]);
      if (!alive) return;
      const sales: Record<string, number> = {};
      for (const r of (o.data ?? []) as { stylist_id: string; line_total: number }[]) sales[r.stylist_id] = (sales[r.stylist_id] ?? 0) + Number(r.line_total);
      setData({ stylists: (s.data ?? []) as Stylist[], appts: ((a.data ?? []) as Appointment[]).map((x) => ({ ...x, total: Number(x.total) })), sales, now: minOfDay(new Date().toISOString()) });
    };
    load();
    const ch = supabase
      .channel("home-appointments")
      .on("postgres_changes", { event: "*", schema: "public", table: "appointments", filter: `restaurant_id=eq.${restaurant.id}` }, () => load())
      .subscribe();
    const t = window.setInterval(load, 120_000);
    return () => {
      alive = false;
      window.clearInterval(t);
      supabase.removeChannel(ch);
    };
  }, [supabase, restaurant.id, enabled]);
  return enabled ? data : null;
}

const STATE: Record<string, { label: string; dark: string; bg: string; fg: string }> = {
  in_chair: { label: "In chair", dark: "#86EFAC", bg: "#FFEDD5", fg: "#9A3412" },
  arrived: { label: "Arrived", dark: "#FDE68A", bg: "#FEF3C7", fg: "#8A5A00" },
  booked: { label: "Booked", dark: "#D6CCC0", bg: "#E0E7FF", fg: "#3730A3" },
};

function upNext(d: SalonDay) {
  const tint = (id: string | null) => TINTS[Math.max(0, d.stylists.findIndex((s) => s.id === id)) % TINTS.length];
  return d.appts
    .filter((a) => a.status === "in_chair" || a.status === "arrived" || (a.status === "booked" && minOfDay(a.ends_at) > d.now))
    .sort((a, b) => (a.status === "in_chair" ? -1 : b.status === "in_chair" ? 1 : a.starts_at.localeCompare(b.starts_at)))
    .slice(0, 4)
    .map((a) => {
      const st = STATE[a.status] ?? STATE.booked;
      const left = minOfDay(a.ends_at) - d.now;
      return {
        id: a.id,
        name: a.customer_name ?? "Walk-in",
        ini: initials(a.customer_name),
        tint: tint(a.stylist_id),
        service: a.services.map((s) => s.name).join(" + ") || "Booking",
        stylist: d.stylists.find((s) => s.id === a.stylist_id)?.name ?? "Any stylist",
        when: a.status === "in_chair" ? `${Math.max(0, left)} min left` : clock(minOfDay(a.starts_at)),
        state: a.source === "online" && a.status === "booked" ? "Booked online" : st.label,
        st,
      };
    });
}

/** One line for the greeting: how many clients are left and who is free next. */
export function salonSummary(d: SalonDay | null) {
  if (!d) return "";
  const left = d.appts.filter((a) => a.status === "booked" || a.status === "arrived" || a.status === "in_chair").length;
  const busyTill = (id: string) => Math.max(0, ...d.appts.filter((a) => a.stylist_id === id && a.status !== "done" && a.status !== "no_show" && minOfDay(a.ends_at) > d.now).map((a) => minOfDay(a.ends_at)));
  const free = d.stylists.map((s) => ({ s, t: busyTill(s.id) })).sort((a, b) => a.t - b.t)[0];
  const parts = [left ? `${left} client${left === 1 ? "" : "s"} left today.` : "No more bookings today."];
  if (free) parts.push(free.t <= d.now ? `${free.s.name} is free now.` : `${free.s.name} is free from ${clock(free.t)}.`);
  return parts.join(" ");
}

export function UpNext({ data, phone = false }: { data: SalonDay | null; phone?: boolean }) {
  const list = useMemo(() => (data ? upNext(data) : []), [data]);
  if (!data) return null;
  if (phone) {
    return (
      <section aria-label="Up next" className="mc-rise flex flex-col gap-2.5" style={{ animationDelay: ".12s" }}>
        <div className="flex justify-between items-center">
          <h2 className="text-base font-extrabold flex items-center gap-2"><span className="size-2 rounded-full bg-bright mc-pulse" />Up next</h2>
          <Link href="/calendar" className="text-[13px] font-bold text-brand">See all</Link>
        </div>
        {list.length === 0 && <p className="bg-white border border-line rounded-[20px] p-4 text-sm text-muted">Nothing booked for the rest of today.</p>}
        {list.map((a) => (
          <Link key={a.id} href="/calendar" className="mc-tap bg-white border border-line rounded-[20px] p-3 flex items-center gap-3">
            <span className="size-10 shrink-0 rounded-[13px] grid place-items-center font-extrabold text-[13px]" style={{ background: a.tint }}>{a.ini}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-extrabold text-sm truncate">{a.name}</span>
              <span className="block text-xs text-muted truncate">{a.service} · {a.stylist}</span>
            </span>
            <span className="shrink-0 flex flex-col items-end gap-1">
              <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full" style={{ background: a.st.bg, color: a.st.fg }}>{a.state}</span>
              <span className="text-xs font-bold text-ink-2">{a.when}</span>
            </span>
          </Link>
        ))}
      </section>
    );
  }
  return (
    <section aria-label="Up next" className="mc-rise bg-sidebar text-[#f3ece3] rounded-[28px] p-5 md:p-6 flex flex-col gap-4" style={{ animationDelay: ".08s" }}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-bold flex items-center gap-2.5"><span className="size-2.5 rounded-full bg-bright mc-pulse" />Up next</h2>
        <Link href="/calendar" className="text-[13px] font-bold text-sidebar-accent">Open calendar →</Link>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-[#a89e92]">Nothing booked for the rest of today.</p>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
          {list.map((a) => (
            <Link key={a.id} href="/calendar" className="mc-lift border border-white/10 bg-white/[.04] rounded-[20px] p-3.5 flex gap-3 items-center">
              <span className="size-11 shrink-0 rounded-[14px] grid place-items-center font-extrabold text-sm text-sidebar" style={{ background: a.tint }}>{a.ini}</span>
              <span className="min-w-0 flex flex-col gap-0.5">
                <span className="text-xs font-bold" style={{ color: a.st.dark }}>{a.when} · {a.state}</span>
                <span className="font-bold text-[15px] truncate">{a.name}</span>
                <span className="text-xs text-[#a89e92] truncate">{a.service} · {a.stylist}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function StylistsToday({ data, phone = false }: { data: SalonDay | null; phone?: boolean }) {
  const { settings } = useStaff();
  if (!data || data.stylists.length === 0) return null;
  const b = bookingOf(settings.booking);
  const open = Math.max(60, toMin(b.close) - toMin(b.open));
  const rows = data.stylists.map((s, i) => {
    const mine = data.appts.filter((a) => a.stylist_id === s.id && a.status !== "no_show");
    const mins = mine.reduce((n, a) => n + Math.max(0, (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000), 0);
    const pct = Math.min(1, mins / open);
    const busy = mine.find((a) => a.status === "in_chair");
    const next = mine.filter((a) => a.status === "booked" && minOfDay(a.starts_at) > data.now).sort((x, y) => x.starts_at.localeCompare(y.starts_at))[0];
    const state = busy ? "Busy" : next ? `Next ${clock(minOfDay(next.starts_at))}` : "Free now";
    const stateColor = busy ? "#C2410C" : next ? "#BE185D" : "#15803D";
    return { s, pct, ring: RINGS[i % RINGS.length], tint: TINTS[i % TINTS.length], clients: mine.length, state, stateColor, sales: data.sales[s.id] ?? 0 };
  });
  if (phone) {
    return (
      <section aria-label="Stylists right now" className="mc-rise bg-white border border-line rounded-[24px] p-4 flex flex-col gap-3" style={{ animationDelay: ".3s" }}>
        <h2 className="text-[15px] font-extrabold">Stylists right now</h2>
        {rows.map((r) => (
          <div key={r.s.id} className="flex items-center gap-3">
            <span className="size-[38px] rounded-xl grid place-items-center font-extrabold text-[13px]" style={{ background: r.tint }}>{r.s.name[0]}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold text-sm">{r.s.name}</span>
              <span className="block h-1.5 rounded-full bg-track mt-1.5 overflow-hidden"><span className="block h-full rounded-full animate-[mc-bar_1s_ease_both]" style={{ width: `${Math.round(r.pct * 100)}%`, background: r.ring }} /></span>
            </span>
            <span className="text-xs font-extrabold" style={{ color: r.stateColor }}>{r.state}</span>
          </div>
        ))}
      </section>
    );
  }
  return (
    <section aria-label="Stylists today" className="mc-rise bg-white border border-line rounded-[28px] p-5 flex flex-col gap-3.5" style={{ animationDelay: ".26s" }}>
      <div className="flex justify-between items-baseline"><h3 className="text-base font-bold">Stylists today</h3><span className="text-xs text-muted">Chair time booked</span></div>
      {rows.map((r) => (
        <div key={r.s.id} className="flex items-center gap-3.5">
          <svg width="48" height="48" viewBox="0 0 48 48" role="img" aria-label={`${r.s.name}: ${Math.round(r.pct * 100)}% booked`}>
            <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-track)" strokeWidth="5" />
            <circle cx="24" cy="24" r="20" fill="none" stroke={r.ring} strokeWidth="5" strokeLinecap="round" strokeDasharray="126" strokeDashoffset={Math.round(126 * (1 - r.pct))} transform="rotate(-90 24 24)" style={{ animation: "mc-ring 1.2s ease both" }} />
            <text x="24" y="28" textAnchor="middle" fontSize="12" fontWeight="800" fill="currentColor">{Math.round(r.pct * 100)}%</text>
          </svg>
          <div className="flex-1 min-w-0"><div className="font-bold text-sm">{r.s.name}</div><div className="text-xs text-muted">{r.clients} client{r.clients === 1 ? "" : "s"} · <span style={{ color: r.stateColor }}>{r.state.toLowerCase()}</span></div></div>
          <span className="font-extrabold text-sm">{money(r.sales)}</span>
        </div>
      ))}
    </section>
  );
}
