"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zoneOffset, intlPhone } from "@/lib/locale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Globe, MessageCircle, Pencil, Phone, Plus, ReceiptText, UserPlus, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { BookingSheet, draftFrom, type BookingDraft } from "@/components/salon/BookingSheet";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { errorText, money } from "@/lib/format";
import { APPT_STATUS, STYLIST_TINTS, addDays, clock, dayKey, duration, minOfDay, niceDay, toMin } from "@/lib/salon";
import type { Appointment, AppointmentStatus, MenuItem, Stylist } from "@/lib/types";

const PX_PER_MIN = 1.2;

function hhmm(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export default function CalendarPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings } = useStaff();
  const { toast, confirm } = useNotify();
  const today = dayKey(new Date());
  const [day, setDay] = useState(today);
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [services, setServices] = useState<MenuItem[]>([]);
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [draft, setDraft] = useState<BookingDraft | null>(null);
  const [open, setOpen] = useState<Appointment | null>(null);
  const [now, setNow] = useState(() => minOfDay(new Date().toISOString()));
  const [who, setWho] = useState<string>("all");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const scroller = useRef<HTMLDivElement>(null);

  const b = settings.booking;
  // Length from the real timestamps, so a booking that runs past midnight is not negative.
  const lenOf = (a: Appointment) => Math.max(0, Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000));

  useEffect(() => {
    (async () => {
      const [s, m] = await Promise.all([
        supabase.from("stylists").select("*").eq("restaurant_id", restaurant.id).eq("active", true).order("sort").order("name"),
        supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).eq("is_available", true).not("duration_min", "is", null).order("sort"),
      ]);
      setStylists((s.data ?? []) as Stylist[]);
      setServices(((m.data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) })));
    })();
  }, [supabase, restaurant.id]);

  // Opening hours, stretched to show any booking made outside them.
  const startMin = Math.max(0, Math.floor(Math.min(toMin(b.open), ...appts.map((a) => minOfDay(a.starts_at))) / 60) * 60);
  const endMin = Math.min(1440, Math.ceil(Math.max(toMin(b.close), ...appts.map((a) => minOfDay(a.starts_at) + lenOf(a))) / 60) * 60);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("appointments")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .gte("starts_at", `${day}T00:00:00${zoneOffset(day)}`)
      .lt("starts_at", `${addDays(day, 1)}T00:00:00${zoneOffset(addDays(day, 1))}`)
      .order("starts_at");
    if (error) toast(errorText(error), "error");
    setAppts(((data ?? []) as Appointment[]).map((a) => ({ ...a, total: Number(a.total) })));
  }, [supabase, restaurant.id, day, toast]);

  useEffect(() => {
    load();
  }, [load]);

  // How many bookings each day in the strip has.
  useEffect(() => {
    const first = addDays(day, -3), last = addDays(day, 4);
    supabase
      .from("appointments")
      .select("starts_at")
      .eq("restaurant_id", restaurant.id)
      .neq("status", "cancelled")
      .gte("starts_at", `${first}T00:00:00${zoneOffset(first)}`)
      .lt("starts_at", `${last}T00:00:00${zoneOffset(last)}`)
      .then(({ data }) => {
        const c: Record<string, number> = {};
        for (const r of (data ?? []) as { starts_at: string }[]) {
          const k = dayKey(new Date(r.starts_at));
          c[k] = (c[k] ?? 0) + 1;
        }
        setCounts(c);
      });
  }, [supabase, restaurant.id, day, appts.length]);

  // New online bookings and changes from other counters appear by themselves.
  useEffect(() => {
    const ch = supabase
      .channel("appointments-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "appointments", filter: `restaurant_id=eq.${restaurant.id}` }, (p: { eventType: string; new: Record<string, unknown> }) => {
        if (p.eventType === "INSERT" && p.new.source === "online") toast(`New online booking: ${p.new.customer_name ?? "client"}`, "info");
        load();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, restaurant.id, load, toast]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(minOfDay(new Date().toISOString())), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // "Book again" from a client's page: /calendar?phone=…&name=…
  useEffect(() => {
    if (stylists.length === 0) return;
    const q = new URLSearchParams(window.location.search);
    const phone = q.get("phone");
    if (!phone) return;
    window.history.replaceState(null, "", "/calendar");
    const step = b.slot || 15;
    const m = Math.max(toMin(b.open), Math.ceil((now + 30) / step) * step);
    setDraft({ day: today, time: hhmm(m), stylistId: stylists[0].id, name: q.get("name") ?? "", phone, services: [], note: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stylists.length]);

  // Start the grid near the current time on today.
  useEffect(() => {
    if (day === today && scroller.current) scroller.current.scrollTop = Math.max(0, (now - startMin - 60) * PX_PER_MIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const visible = appts.filter((a) => a.status !== "cancelled");
  const columns = useMemo(() => {
    const cols: { id: string; name: string; photo?: string | null }[] = stylists.map((s) => ({ id: s.id, name: s.name, photo: s.photo_url }));
    if (visible.some((a) => !a.stylist_id || !stylists.some((s) => s.id === a.stylist_id))) cols.push({ id: "", name: "Not set" });
    return cols;
  }, [stylists, visible]);
  const waiting = visible.filter((a) => a.status === "arrived");
  // Online bookings still to come: done, cancelled and no-show ones drop out, so the chip clears as the day goes.
  const online = visible.filter((a) => a.source === "online" && !["done", "cancelled", "no_show"].includes(a.status)).length;
  const week = Array.from({ length: 7 }, (_, i) => addDays(day, i - 3));

  function newAt(stylistId: string, min: number, walkin = false) {
    const step = b.slot || 15;
    const m = Math.max(startMin, Math.round(min / step) * step);
    setDraft({ day, time: hhmm(m), stylistId, name: "", phone: "", services: [], note: "", walkin });
  }

  function walkIn() {
    // Earliest stylist free right now.
    const m = Math.ceil(now / 5) * 5;
    const free = stylists.find((s) => !visible.some((a) => a.stylist_id === s.id && a.status !== "done" && a.status !== "no_show" && minOfDay(a.starts_at) < m + 30 && minOfDay(a.ends_at) > m));
    setDay(today);
    setDraft({ day: today, time: hhmm(m), stylistId: free?.id ?? stylists[0]?.id ?? "", name: "", phone: "", services: [], note: "", walkin: true });
  }

  async function setStatus(a: Appointment, status: AppointmentStatus) {
    if (status === "cancelled" || status === "no_show") {
      const ok = await confirm({ title: status === "cancelled" ? "Cancel this booking?" : "Mark as no-show?", body: `${a.customer_name ?? "Client"} at ${clock(minOfDay(a.starts_at))}`, confirmLabel: status === "cancelled" ? "Cancel booking" : "No-show", danger: true });
      if (!ok) return;
    }
    const { error } = await supabase.rpc("set_appointment_status", { p_id: a.id, p_status: status });
    if (error) return toast(errorText(error), "error");
    toast(`${APPT_STATUS[status].label} · ${a.customer_name ?? "Walk-in"}`, status === "cancelled" || status === "no_show" ? "warn" : "ok");
    setOpen(null);
    load();
  }

  function onGridClick(e: React.MouseEvent<HTMLDivElement>, stylistId: string) {
    if (e.target !== e.currentTarget) return;
    const y = e.nativeEvent.offsetY;
    newAt(stylistId, startMin + y / PX_PER_MIN);
  }

  const hours = [];
  for (let m = startMin; m < endMin; m += 60) hours.push(m);
  const height = (endMin - startMin) * PX_PER_MIN;

  const tintOf = (id: string | null) => STYLIST_TINTS[Math.max(0, stylists.findIndex((x) => x.id === id)) % STYLIST_TINTS.length];
  const busyNow = (id: string) => visible.find((a) => a.stylist_id === id && a.status === "in_chair");
  const nextFor = (id: string) => visible.filter((a) => a.stylist_id === id && a.status === "booked" && minOfDay(a.starts_at) > now).sort((x, y) => x.starts_at.localeCompare(y.starts_at))[0];
  const stylistState = (id: string) => {
    const b = busyNow(id);
    if (b) return { text: `With ${(b.customer_name ?? "client").split(" ")[0]} · free ${clock(minOfDay(b.ends_at))}`, color: "#C2410C" };
    const n = day === today ? nextFor(id) : undefined;
    if (n) return { text: `Next at ${clock(minOfDay(n.starts_at))}`, color: "#BE185D" };
    return { text: day === today ? "Free now" : `${visible.filter((a) => a.stylist_id === id).length} bookings`, color: "#15803D" };
  };
  const total = visible.reduce((n, a) => n + a.total, 0);
  const phoneList = visible.filter((a) => who === "all" || a.stylist_id === who);

  const details = open && (
    <>
      <div className="flex items-center gap-3">
        <span className="size-[52px] shrink-0 rounded-[18px] grid place-items-center font-extrabold text-[17px] text-sidebar" style={{ background: tintOf(open.stylist_id) }}>{(open.customer_name ?? "Walk-in").split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>
        <div className="min-w-0">
          <div className="font-display text-2xl leading-tight truncate">{open.customer_name ?? "Walk-in"}</div>
          {open.customer_phone && <div className="text-[13px] opacity-70">{open.customer_phone}</div>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-xs font-extrabold rounded-full px-2.5 py-1" style={{ background: APPT_STATUS[open.status].bg, color: APPT_STATUS[open.status].fg }}>{APPT_STATUS[open.status].label}</span>
        {open.source === "online" && <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-[#EAF0FF] text-[#2546B8]">Booked online</span>}
        {open.source === "walkin" && <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-black/5">Walk-in</span>}
      </div>
      <div className="rounded-[18px] bg-black/[.04] p-3.5 flex flex-col gap-2">
        <div className="text-[13px] font-bold">{niceDay(dayKey(new Date(open.starts_at)))} · {clock(minOfDay(open.starts_at))}–{clock(minOfDay(open.ends_at))} ({duration(lenOf(open))})</div>
        <div className="text-[13px] opacity-70">with {stylists.find((s) => s.id === open.stylist_id)?.name ?? "no stylist set"}</div>
        <ul className="border-t border-black/10 pt-2 flex flex-col gap-1">
          {open.services.map((s, i) => (
            <li key={i} className="flex justify-between text-sm"><span>{s.name}</span><strong>{money(Number(s.price))}</strong></li>
          ))}
        </ul>
      </div>
      {open.note && <p className="text-[13px] rounded-[14px] bg-[#FDBA74]/15 px-3 py-2.5">Note: {open.note}</p>}
      {open.status === "done" ? (
        open.order_id && <p className="text-sm font-bold text-ok">Billed ✓</p>
      ) : open.status === "cancelled" ? null : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {open.status === "booked" && <button onClick={() => setStatus(open, "arrived")} className="mc-tap min-h-[46px] rounded-[14px] bg-[#FEF3C7] text-[#8A5A00] font-extrabold text-[13px]">Arrived</button>}
            {(open.status === "booked" || open.status === "arrived") && <button onClick={() => setStatus(open, "in_chair")} className="mc-tap min-h-[46px] rounded-[14px] bg-[#FFEDD5] text-[#C2410C] font-extrabold text-[13px]">Start · in chair</button>}
            {open.status === "no_show" && <button onClick={() => setStatus(open, "booked")} className="min-h-[46px] rounded-[14px] bg-black/5 font-bold text-[13px]">Undo no-show</button>}
            {open.customer_phone && (
              <>
                <a href={`tel:${open.customer_phone}`} className="mc-tap min-h-[46px] rounded-[14px] bg-black/5 font-bold text-[13px] flex items-center justify-center gap-1.5"><Phone size={15} aria-hidden /> Call</a>
                <a href={`https://wa.me/${intlPhone(open.customer_phone)}?text=${encodeURIComponent(`Hi ${open.customer_name ?? ""}, this is ${restaurant.name}. Your appointment is on ${niceDay(dayKey(new Date(open.starts_at)))} at ${clock(minOfDay(open.starts_at))}.`)}`}
                  target="_blank" rel="noreferrer" className="mc-tap min-h-[46px] rounded-[14px] bg-[#1FA855] text-white font-bold text-[13px] flex items-center justify-center gap-1.5"><MessageCircle size={15} aria-hidden /> WhatsApp</a>
              </>
            )}
          </div>
          <button onClick={() => router.push(`/pos?appt=${open.id}`)} className="mc-tap min-h-[54px] rounded-[18px] bg-bright text-on-bright font-extrabold text-[15px] flex items-center justify-center gap-2">
            <ReceiptText size={18} aria-hidden /> Make bill
          </button>
          <div className="flex gap-2 text-[13px] font-bold">
            <button onClick={() => { setDraft(draftFrom(open, dayKey(new Date(open.starts_at)), hhmm(minOfDay(open.starts_at)))); setOpen(null); }} className="flex-1 min-h-10 rounded-xl border border-current/15 flex items-center justify-center gap-1.5"><Pencil size={14} aria-hidden /> Edit or move</button>
            {open.status !== "no_show" && <button onClick={() => setStatus(open, "no_show")} className="flex-1 min-h-10 rounded-xl text-[#e05656]">No-show</button>}
            <button onClick={() => setStatus(open, "cancelled")} className="flex-1 min-h-10 rounded-xl text-[#e05656]">Cancel</button>
          </div>
        </>
      )}
    </>
  );

  return (
    <div className="p-4 md:px-8 md:pt-6 pb-8 flex flex-col gap-4 md:gap-[18px]">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display font-medium text-[28px] md:text-[40px] leading-[1.05] tracking-[-0.02em]">{day === today ? "Today’s appointments" : niceDay(day, { weekday: "long", day: "numeric", month: "short" })}</h1>
          <div className="flex gap-2 flex-wrap mt-2.5">
            <span className="h-[30px] px-3 rounded-full bg-white border border-line text-[13px] font-bold flex items-center">{visible.length} booking{visible.length === 1 ? "" : "s"}</span>
            {online > 0 && <span className="h-[30px] px-3 rounded-full bg-[#EAF0FF] text-[#2546B8] text-[13px] font-bold flex items-center gap-1.5"><Globe size={14} aria-hidden />{online} online</span>}
            {total > 0 && <span className="h-[30px] px-3 rounded-full bg-[#FFF4E8] text-[#9A3412] text-[13px] font-bold flex items-center">{money(total)} booked</span>}
          </div>
        </div>
        <div className="hidden md:flex gap-2.5">
          <button onClick={walkIn} className="h-12 px-[18px] rounded-2xl border border-line bg-white font-bold text-sm flex items-center gap-2"><UserPlus size={18} aria-hidden /> Walk-in</button>
          <button onClick={() => newAt(stylists[0]?.id ?? "", day === today ? now : toMin(b.open))} className="h-12 px-5 rounded-2xl bg-brand text-white font-bold text-sm flex items-center gap-2 shadow-[0_10px_24px_-12px_rgba(194,65,12,.7)]"><Plus size={18} aria-hidden /> New booking</button>
        </div>
      </header>

      <nav aria-label="Days" className="mc-rise flex items-center gap-2" style={{ animationDelay: ".05s" }}>
        <button aria-label="Earlier days" onClick={() => setDay(addDays(day, -7))} className="hidden md:grid w-11 h-16 rounded-2xl bg-white border border-line place-items-center shrink-0"><ChevronLeft size={18} /></button>
        <div className="flex-1 grid grid-cols-7 gap-1.5 md:gap-2">
          {week.map((d) => {
            const off = b.days_off.includes(new Date(`${d}T12:00:00Z`).getUTCDay());
            const on = d === day;
            return (
              <button key={d} onClick={() => setDay(d)} aria-pressed={on}
                className={`h-[62px] md:h-16 rounded-[17px] md:rounded-[18px] border flex flex-col items-center justify-center gap-px transition-all ${on ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"} ${off && !on ? "opacity-55" : ""}`}>
                <span className="text-[11px] md:text-xs font-semibold opacity-80">{niceDay(d, { weekday: "short" })}</span>
                <span className="text-[17px] md:text-lg font-extrabold">{Number(d.slice(8))}</span>
                <span className="hidden md:block text-[10px] font-bold opacity-85">{off ? "Closed" : `${counts[d] ?? 0} booked`}</span>
                <span className={`md:hidden size-[5px] rounded-full ${counts[d] ? (on ? "bg-bright" : "bg-[#d6ccc0]") : "bg-transparent"}`} />
              </button>
            );
          })}
        </div>
        <button aria-label="Later days" onClick={() => setDay(addDays(day, 7))} className="hidden md:grid w-11 h-16 rounded-2xl bg-white border border-line place-items-center shrink-0"><ChevronRight size={18} /></button>
      </nav>

      {waiting.length > 0 && (
        <div className="mc-rise flex flex-wrap items-center gap-2.5 rounded-[18px] bg-[#FFF7E6] border border-[#F5DFA8] px-3.5 py-2.5" style={{ animationDelay: ".1s" }}>
          <strong className="text-[13px] text-[#8A5A00]">{waiting.length} waiting</strong>
          {waiting.map((a) => (
            <button key={a.id} onClick={() => setOpen(a)} className="h-[34px] px-3 rounded-full bg-white font-bold text-[13px]">
              {a.customer_name ?? "Walk-in"} · {stylists.find((s) => s.id === a.stylist_id)?.name ?? "any"}
            </button>
          ))}
        </div>
      )}

      {stylists.length === 0 ? (
        <div className="bg-white rounded-[24px] p-8 text-center text-muted">
          Add your stylists in <Link href="/staff" className="text-brand font-bold underline">Staff</Link> to start booking.
        </div>
      ) : (
        <>
          {/* Phone: stylist filter and a time-ordered list. */}
          <div className="md:hidden flex flex-col gap-3">
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(5, stylists.length + 1)}, minmax(0, 1fr))` }}>
              {[{ id: "all", name: "All" }, ...stylists].slice(0, 5).map((s) => (
                <button key={s.id} onClick={() => setWho(s.id)} aria-pressed={who === s.id}
                  className={`h-9 rounded-full border text-[13px] font-bold truncate px-2 ${who === s.id ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{s.name}</button>
              ))}
            </div>
            {phoneList.length === 0 && <p className="bg-white border border-line rounded-[20px] p-6 text-center text-sm text-muted">No bookings{who === "all" ? "" : " for this stylist"}.</p>}
            {phoneList.map((a, i) => {
              const st = APPT_STATUS[a.status];
              const showNow = day === today && minOfDay(a.starts_at) > now && (i === 0 || minOfDay(phoneList[i - 1].starts_at) <= now);
              const sty = stylists.find((x) => x.id === a.stylist_id);
              return (
                <div key={a.id} className="flex flex-col gap-2.5">
                  {showNow && (
                    <div aria-hidden className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-[#DC2626] animate-pulse" /><span className="text-[11px] font-extrabold text-[#DC2626]">NOW · {clock(now)}</span><span className="flex-1 h-0.5 bg-[#DC2626]/35" /></div>
                  )}
                  <button onClick={() => setOpen(a)} className={`mc-tap mc-rise flex gap-3 items-stretch text-left ${a.status === "done" ? "opacity-60" : ""}`} style={{ animationDelay: `${Math.min(i, 8) * 0.04}s` }}>
                    <span className="w-[52px] shrink-0 pt-3 text-xs font-extrabold text-ink-2">{clock(minOfDay(a.starts_at))}</span>
                    <span className="flex-1 min-w-0 bg-white border border-line rounded-[18px] p-3 flex flex-col gap-1.5" style={{ borderLeft: `4px solid ${st.edge}` }}>
                      <span className="flex justify-between gap-2 items-center"><span className="font-extrabold text-[15px] truncate">{a.customer_name ?? "Walk-in"}</span><span className="shrink-0 text-[11px] font-extrabold px-2 py-0.5 rounded-full" style={{ background: st.bg, color: st.fg }}>{st.label}</span></span>
                      <span className="text-[13px] text-ink-2">{a.services.map((s) => s.name).join(" + ") || "Booking"}</span>
                      <span className="flex items-center gap-1.5 text-xs text-muted">
                        <span className="size-[18px] rounded-md grid place-items-center text-[10px] font-extrabold text-sidebar" style={{ background: tintOf(a.stylist_id) }}>{(sty?.name ?? "?")[0]}</span>
                        {sty?.name ?? "Not set"} · {duration(lenOf(a))}
                        {a.source === "online" && <span className="ml-auto text-[#2546B8] font-bold">Online</span>}
                      </span>
                    </span>
                  </button>
                </div>
              );
            })}
            <div className="fixed right-4 bottom-[calc(100px+env(safe-area-inset-bottom))] z-20 flex flex-col items-end gap-2.5">
              <button onClick={walkIn} className="mc-tap h-[46px] px-4 rounded-2xl border border-line bg-white font-bold text-[13px] flex items-center gap-2 shadow-[0_10px_24px_-14px_rgba(20,20,20,.5)]"><UserPlus size={17} aria-hidden /> Walk-in</button>
              <button onClick={() => newAt(stylists[0]?.id ?? "", day === today ? now : toMin(b.open))} className="mc-tap h-14 px-[22px] rounded-[20px] bg-brand text-white font-extrabold text-[15px] flex items-center gap-2 shadow-[0_14px_30px_-12px_rgba(194,65,12,.8)]"><Plus size={19} aria-hidden /> Book</button>
            </div>
          </div>

          {/* Laptop: stylist columns and a details panel. */}
          <div className="hidden md:flex gap-4 items-start">
            <section aria-label="Calendar" className="mc-rise flex-1 min-w-0 bg-white rounded-[28px] border border-line overflow-hidden flex flex-col" style={{ animationDelay: ".14s" }}>
              <div ref={scroller} className="overflow-auto max-h-[calc(100vh-280px)]">
                <div style={{ minWidth: 56 + columns.length * 150 }}>
                  <div className="sticky top-0 z-10 bg-white flex border-b border-line">
                    <div className="w-14 shrink-0" />
                    {columns.map((c) => {
                      const ss = c.id ? stylistState(c.id) : { text: "", color: "" };
                      return (
                        <div key={c.id || "none"} className="flex-1 min-w-[150px] py-3.5 px-2.5 flex items-center gap-2.5 border-l border-line">
                          {c.photo ? <StylistAvatar name={c.name} photo={c.photo} size={36} /> : <span className="size-9 rounded-xl grid place-items-center font-extrabold text-[13px] text-sidebar" style={{ background: tintOf(c.id || null) }}>{c.name[0]}</span>}
                          <span className="min-w-0"><span className="block font-bold text-sm truncate">{c.name}</span><span className="block text-[11px] font-semibold truncate" style={{ color: ss.color }}>{ss.text}</span></span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex relative" style={{ height }}>
                    <div className="w-14 shrink-0 relative">
                      {hours.map((m) => (
                        <div key={m} className="absolute right-2 -translate-y-1/2 text-[11px] font-bold text-[#a89e92]" style={{ top: (m - startMin) * PX_PER_MIN }}>{m > startMin ? clock(m) : ""}</div>
                      ))}
                    </div>
                    {columns.map((c) => (
                      <div key={c.id || "none"} onClick={(e) => c.id && onGridClick(e, c.id)} className="flex-1 min-w-[150px] relative border-l border-line cursor-copy"
                        style={{ backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${60 * PX_PER_MIN - 1}px, var(--color-line) ${60 * PX_PER_MIN - 1}px ${60 * PX_PER_MIN}px)` }}>
                        {visible
                          .filter((a) => (c.id ? a.stylist_id === c.id : !a.stylist_id || !stylists.some((s) => s.id === a.stylist_id)))
                          .map((a, j) => {
                            const st = APPT_STATUS[a.status];
                            const top = (minOfDay(a.starts_at) - startMin) * PX_PER_MIN;
                            const h = Math.max(26, Math.min(lenOf(a), endMin - minOfDay(a.starts_at)) * PX_PER_MIN);
                            return (
                              <button key={a.id} onClick={() => setOpen(a)}
                                className="absolute left-1.5 right-1.5 rounded-2xl px-2.5 py-2 text-left overflow-hidden transition-transform hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-14px_rgba(20,20,20,.45)] hover:z-10 animate-[mc-rise_.45s_ease_both]"
                                style={{ top: top + 2, height: h - 4, background: st.bg, color: st.fg, borderLeft: `4px solid ${st.edge}`, boxShadow: open?.id === a.id ? "0 0 0 3px var(--color-sidebar)" : undefined, animationDelay: `${j * 0.05}s` }}>
                                <span className="flex items-center gap-1.5 text-[11px] font-extrabold opacity-85">{clock(minOfDay(a.starts_at))}{a.source === "online" && <Globe size={11} aria-label="Online" />}</span>
                                <span className="block font-extrabold text-[13px] truncate">{a.customer_name ?? "Walk-in"}</span>
                                <span className="block text-[11px] font-semibold opacity-80 truncate">{a.services.map((s) => s.name).join(" + ") || "Booking"}</span>
                              </button>
                            );
                          })}
                      </div>
                    ))}
                    {day === today && now >= startMin && now <= endMin && (
                      <div aria-hidden className="absolute left-14 right-0 h-0.5 bg-[#DC2626] pointer-events-none" style={{ top: (now - startMin) * PX_PER_MIN }}>
                        <span className="absolute -left-1.5 -top-[5px] size-3 rounded-full bg-[#DC2626] animate-pulse" />
                        <span className="absolute left-2.5 -top-[22px] text-[10px] font-extrabold text-[#DC2626] bg-white px-1.5 py-0.5 rounded-md">{clock(now)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex gap-3.5 flex-wrap px-[18px] py-3 border-t border-line text-xs font-semibold text-ink-2">
                {(["booked", "arrived", "in_chair", "done"] as const).map((k) => (
                  <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: APPT_STATUS[k].bg, border: `1px solid ${APPT_STATUS[k].edge}` }} />{APPT_STATUS[k].label}</span>
                ))}
                <span className="ml-auto">Tap an empty slot to book there</span>
              </div>
            </section>
            {open ? (
              <aside aria-label="Booking details" key={open.id} className="hidden lg:flex w-[360px] shrink-0 bg-sidebar text-[#f3ece3] rounded-[28px] p-[22px] flex-col gap-4 sticky top-6 animate-[mc-slidein_.4s_ease_both]">
                <button onClick={() => setOpen(null)} aria-label="Close" className="self-end -mb-10 size-9 rounded-xl bg-white/10 grid place-items-center"><X size={16} /></button>
                {details}
              </aside>
            ) : (
              <aside className="hidden lg:flex w-[360px] shrink-0 rounded-[28px] border-2 border-dashed border-line p-6 text-sm text-muted items-center justify-center text-center min-h-[240px]">Tap a booking to see the client, services and quick actions here.</aside>
            )}
          </div>
        </>
      )}

      {open && (
        <div className="lg:hidden">
          <Sheet title={open.customer_name ?? "Walk-in"} onClose={() => setOpen(null)}>{details}</Sheet>
        </div>
      )}

      {draft && (
        <BookingSheet
          initial={draft}
          services={services}
          stylists={stylists}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDay(draft.day);
            setDraft(null);
            load();
          }}
        />
      )}
    </div>
  );
}
