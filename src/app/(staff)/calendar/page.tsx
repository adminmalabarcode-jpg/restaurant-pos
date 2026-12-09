"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zoneOffset, intlPhone } from "@/lib/locale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Globe, MessageCircle, Pencil, Phone, Plus, ReceiptText, UserPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { BookingSheet, draftFrom, type BookingDraft } from "@/components/salon/BookingSheet";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { errorText, money } from "@/lib/format";
import { APPT_STATUS, addDays, clock, dayKey, duration, minOfDay, niceDay, toMin } from "@/lib/salon";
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
  const online = visible.filter((a) => a.source === "online").length;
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

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 h-[calc(100dvh-90px)] md:h-[calc(100vh-var(--topbar-h)-12px)]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{day === today ? "Today" : niceDay(day, { weekday: "long", day: "numeric", month: "short" })}</h1>
          <p className="text-sm text-muted">
            {visible.length} booking{visible.length === 1 ? "" : "s"}
            {online ? ` · ${online} online` : ""}
            {visible.length ? ` · ${money(visible.reduce((n, a) => n + a.total, 0))}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={walkIn} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white border border-line font-bold">
            <UserPlus size={18} aria-hidden /> Walk-in
          </button>
          <button onClick={() => newAt(stylists[0]?.id ?? "", day === today ? now : toMin(b.open))} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
            <Plus size={18} aria-hidden /> Book
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button aria-label="Earlier days" onClick={() => setDay(addDays(day, -7))} className="size-10 grid place-items-center rounded-xl bg-white border border-line shrink-0">
          <ChevronLeft size={18} />
        </button>
        <div className="flex-1 grid grid-cols-7 gap-1.5">
          {week.map((d) => {
            const off = b.days_off.includes(new Date(`${d}T12:00:00Z`).getUTCDay());
            return (
              <button key={d} onClick={() => setDay(d)} aria-pressed={d === day} className={`rounded-2xl py-1.5 flex flex-col items-center ${d === day ? "bg-brand text-white shadow-md" : "bg-white border border-line"} ${off && d !== day ? "opacity-50" : ""}`}>
                <span className="text-[11px] font-semibold opacity-80">{niceDay(d, { weekday: "short" })}</span>
                <span className="font-extrabold">{Number(d.slice(8))}</span>
                {d === today && d !== day && <span className="size-1 rounded-full bg-brand" />}
              </button>
            );
          })}
        </div>
        <button aria-label="Later days" onClick={() => setDay(addDays(day, 7))} className="size-10 grid place-items-center rounded-xl bg-white border border-line shrink-0">
          <ChevronRight size={18} />
        </button>
      </div>

      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#FFF4DC] px-4 py-2.5 text-sm">
          <strong className="text-[#8A5A00]">{waiting.length} waiting:</strong>
          {waiting.map((a) => (
            <button key={a.id} onClick={() => setOpen(a)} className="px-3 min-h-8 rounded-full bg-white font-semibold">
              {a.customer_name ?? "Walk-in"} · {stylists.find((s) => s.id === a.stylist_id)?.name ?? "any"}
            </button>
          ))}
        </div>
      )}

      {stylists.length === 0 ? (
        <div className="bg-white rounded-[24px] p-8 text-center text-muted">
          Add your stylists in <Link href="/settings" className="text-brand font-bold underline">Settings</Link> to start booking.
        </div>
      ) : (
        <div className="bg-white rounded-[24px] flex-1 min-h-0 flex flex-col overflow-hidden">
          <div ref={scroller} className="flex-1 overflow-auto">
            <div style={{ minWidth: 48 + columns.length * 130 }}>
              <div className="sticky top-0 z-10 bg-white flex border-b border-line">
                <div className="w-12 shrink-0" />
                {columns.map((c) => (
                  <div key={c.id || "none"} className="flex-1 min-w-[130px] py-2 flex items-center justify-center gap-2 text-sm font-bold">
                    <StylistAvatar name={c.name} photo={c.photo} size={30} />
                    {c.name}
                  </div>
                ))}
              </div>
              <div className="flex relative" style={{ height }}>
                <div className="w-12 shrink-0 relative">
                  {hours.map((m) => (
                    <div key={m} className="absolute right-2 -translate-y-1/2 text-[10px] font-semibold text-muted" style={{ top: (m - startMin) * PX_PER_MIN }}>
                      {m > startMin ? clock(m) : ""}
                    </div>
                  ))}
                </div>
                {columns.map((c) => (
                  <div
                    key={c.id || "none"}
                    onClick={(e) => c.id && onGridClick(e, c.id)}
                    className="flex-1 min-w-[130px] relative border-l border-line cursor-copy"
                    style={{ backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${60 * PX_PER_MIN - 1}px, var(--color-line) ${60 * PX_PER_MIN - 1}px ${60 * PX_PER_MIN}px)` }}
                  >
                    {visible
                      .filter((a) => (c.id ? a.stylist_id === c.id : !a.stylist_id || !stylists.some((s) => s.id === a.stylist_id)))
                      .map((a) => {
                        const st = APPT_STATUS[a.status];
                        const top = (minOfDay(a.starts_at) - startMin) * PX_PER_MIN;
                        const h = Math.max(24, Math.min(lenOf(a), endMin - minOfDay(a.starts_at)) * PX_PER_MIN);
                        return (
                          <button
                            key={a.id}
                            onClick={() => setOpen(a)}
                            className="absolute left-1 right-1 rounded-xl px-2 py-1 text-left overflow-hidden text-[11px] leading-tight shadow-sm"
                            style={{ top: top + 1, height: h - 2, background: st.bg, color: st.fg }}
                          >
                            <span className="flex items-center gap-1 font-extrabold truncate">
                              {a.source === "online" && <Globe size={11} aria-label="Online" />}
                              {a.services.map((s) => s.name).join(" + ") || "Booking"}
                            </span>
                            <span className="block font-semibold opacity-80 truncate">
                              {clock(minOfDay(a.starts_at))} · {a.customer_name ?? "Walk-in"}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                ))}
                {day === today && now >= startMin && now <= endMin && (
                  <div aria-hidden className="absolute left-12 right-0 h-0.5 bg-nonveg pointer-events-none" style={{ top: (now - startMin) * PX_PER_MIN }}>
                    <span className="absolute -left-1 -top-1 size-2.5 rounded-full bg-nonveg" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {open && (
        <Sheet title={open.customer_name ?? "Walk-in"} onClose={() => setOpen(null)}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold rounded-full px-2.5 py-1" style={{ background: APPT_STATUS[open.status].bg, color: APPT_STATUS[open.status].fg }}>{APPT_STATUS[open.status].label}</span>
            {open.source === "online" && <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-[#EAF0FF] text-[#2546B8]">Booked online</span>}
            {open.source === "walkin" && <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-track">Walk-in</span>}
          </div>
          <div className="text-sm">
            <div className="font-semibold">
              {niceDay(dayKey(new Date(open.starts_at)))} · {clock(minOfDay(open.starts_at))}–{clock(minOfDay(open.ends_at))} ({duration(lenOf(open))})
            </div>
            <div className="text-muted">with {stylists.find((s) => s.id === open.stylist_id)?.name ?? "no stylist set"}</div>
          </div>
          <ul className="rounded-2xl bg-track divide-y divide-sand">
            {open.services.map((s, i) => (
              <li key={i} className="flex justify-between px-3 py-2 text-sm">
                <span>{s.name}</span>
                <span className="font-semibold">{money(Number(s.price))}</span>
              </li>
            ))}
          </ul>
          {open.note && <p className="text-sm">Note: {open.note}</p>}
          {open.customer_phone && (
            <div className="grid grid-cols-2 gap-2">
              <a href={`tel:${open.customer_phone}`} className="min-h-11 rounded-xl bg-track font-bold text-sm flex items-center justify-center gap-2">
                <Phone size={16} aria-hidden /> Call
              </a>
              <a
                href={`https://wa.me/${intlPhone(open.customer_phone)}?text=${encodeURIComponent(`Hi ${open.customer_name ?? ""}, this is ${restaurant.name}. Your appointment is on ${niceDay(dayKey(new Date(open.starts_at)))} at ${clock(minOfDay(open.starts_at))}.`)}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-11 rounded-xl bg-[#1FA855] text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <MessageCircle size={16} aria-hidden /> WhatsApp
              </a>
            </div>
          )}
          {open.status === "done" ? (
            open.order_id && <p className="text-sm text-muted">Billed.</p>
          ) : open.status === "cancelled" ? null : (
            <>
              <div className="grid grid-cols-2 gap-2">
                {open.status === "booked" && <button onClick={() => setStatus(open, "arrived")} className="min-h-11 rounded-xl bg-[#FFF4DC] text-[#8A5A00] font-bold">Arrived</button>}
                {(open.status === "booked" || open.status === "arrived") && <button onClick={() => setStatus(open, "in_chair")} className="min-h-11 rounded-xl bg-brand-soft text-brand font-bold">Start (in chair)</button>}
                {open.status === "no_show" && <button onClick={() => setStatus(open, "booked")} className="min-h-11 rounded-xl bg-track font-bold">Undo no-show</button>}
                <button
                  onClick={() => {
                    setDraft(draftFrom(open, dayKey(new Date(open.starts_at)), hhmm(minOfDay(open.starts_at))));
                    setOpen(null);
                  }}
                  className="min-h-11 rounded-xl bg-track font-bold flex items-center justify-center gap-1.5"
                >
                  <Pencil size={15} aria-hidden /> Edit or move
                </button>
              </div>
              <button onClick={() => router.push(`/pos?appt=${open.id}`)} className="min-h-12 rounded-2xl bg-brand text-white font-bold flex items-center justify-center gap-2">
                <ReceiptText size={18} aria-hidden /> Make bill
              </button>
              <div className="flex gap-2">
                {open.status !== "no_show" && <button onClick={() => setStatus(open, "no_show")} className="flex-1 min-h-10 rounded-xl text-sm font-bold text-nonveg">No-show</button>}
                <button onClick={() => setStatus(open, "cancelled")} className="flex-1 min-h-10 rounded-xl text-sm font-bold text-nonveg">Cancel booking</button>
              </div>
            </>
          )}
        </Sheet>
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
