"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useLodge } from "@/lib/useLodge";
import { todayLocal } from "@/lib/format";
import { BookingSheet } from "@/components/lodge/BookingSheet";
import { SOURCE, addDay, dayLabel } from "@/lib/lodge";
import { useNotify } from "@/components/Notify";
import type { Stay } from "@/lib/types";

const DAYS = 14;
const ROOM_COL = 92;   // px, the sticky room number column
const DAY_W = 64;      // px per night; the grid scrolls sideways on phones

/** Rooms down the side, nights across. Bars start mid-day (arrival after noon) and end mid-day (leaving in the morning). */
export default function RoomCalendarPage() {
  const router = useRouter();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [start, setStart] = useState(() => addDay(todayLocal(), -1));
  const end = addDay(start, DAYS);
  const { types, rooms, stays, today, reload } = useLodge(restaurant.id, { from: start, to: end });
  const [booking, setBooking] = useState<{ day?: string; roomId?: string } | null>(null);
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDay(start, i)), [start]);
  const unassigned = stays.filter((s) => !s.room_id && (s.status === "booked" || s.status === "in_house"));
  const typeName = (id: string) => types.find((t) => t.id === id)?.name ?? "";

  function bar(s: Stay, key: string) {
    const a = Math.max(0, (Date.parse(s.check_in) - Date.parse(start)) / 86400000);
    const b = Math.min(DAYS, (Date.parse(s.check_out) - Date.parse(start)) / 86400000);
    if (b <= 0 || a >= DAYS) return null;
    const left = ROOM_COL + a * DAY_W + (s.check_in >= start ? DAY_W / 2 : 0) + 2;
    const right = ROOM_COL + b * DAY_W + (s.check_out <= end ? DAY_W / 2 : 0) - 2;
    const color = s.status === "checked_out" ? "#8e8a99" : SOURCE[s.source].color;
    const ownColor = ["direct", "walk_in", "phone"].includes(s.source) && s.status !== "checked_out";
    return (
      <button key={key} onClick={() => router.push(`/rooms/stay/${s.id}`)} aria-label={`${s.guest_name}, ${dayLabel(s.check_in)} to ${dayLabel(s.check_out)}, ${SOURCE[s.source].label}`}
        className={`absolute top-1.5 bottom-1.5 rounded-lg px-2 text-left text-xs font-bold text-white truncate ${ownColor ? "bg-brand" : ""} ${s.conflict ? "ring-2 ring-nonveg ring-offset-1" : ""}`}
        style={{ left, width: Math.max(right - left, 18), background: ownColor ? undefined : color }}>
        {s.status === "in_house" ? "● " : ""}{s.guest_name}
      </button>
    );
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4">
      <header className="flex items-center gap-2 flex-wrap">
        <h1 className="font-display text-2xl font-extrabold tracking-tight flex-1">Bookings</h1>
        <div className="flex items-center gap-1">
          <button aria-label="Earlier" onClick={() => setStart(addDay(start, -7))} className="size-11 grid place-items-center rounded-full border border-line bg-white"><ChevronLeft size={20} /></button>
          <button onClick={() => setStart(addDay(todayLocal(), -1))} className="min-h-11 px-3 rounded-xl border border-line bg-white font-bold text-sm">Today</button>
          <button aria-label="Later" onClick={() => setStart(addDay(start, 7))} className="size-11 grid place-items-center rounded-full border border-line bg-white"><ChevronRight size={20} /></button>
        </div>
        <button onClick={() => setBooking({})} className="min-h-11 px-4 rounded-xl bg-brand text-white font-bold text-sm flex items-center gap-1.5"><Plus size={17} aria-hidden /> Booking</button>
      </header>

      <div className="flex gap-3 flex-wrap text-xs font-bold text-ink-2">
        {(["booking_com", "agoda", "expedia", "mmt"] as const).map((k) => (
          <span key={k} className="flex items-center gap-1.5"><span className="size-3 rounded-[3px]" style={{ background: SOURCE[k].color }} />{SOURCE[k].label}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-[3px] bg-brand" />Direct / walk-in</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-[3px] ring-2 ring-nonveg" />Needs attention</span>
      </div>

      {unassigned.length > 0 && (
        <div className="rounded-2xl bg-[#2563eb]/10 p-3 text-sm flex flex-wrap gap-2 items-center">
          <strong className="mr-1">No room yet:</strong>
          {unassigned.map((s) => (
            <button key={s.id} onClick={() => router.push(`/rooms/stay/${s.id}`)} className="min-h-9 px-3 rounded-full bg-white font-bold">
              {s.guest_name} · {typeName(s.room_type_id)} · {dayLabel(s.check_in)}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-[var(--shadow-card)] overflow-x-auto">
        <div style={{ width: ROOM_COL + DAYS * DAY_W }}>
          <div className="flex border-b border-line sticky top-0 bg-white z-10">
            <div className="shrink-0 sticky left-0 bg-white z-10 px-3 py-2 text-xs font-extrabold text-muted" style={{ width: ROOM_COL }}>Room</div>
            {days.map((d) => {
              const wd = new Date(d + "T00:00:00").getDay();
              return (
                <div key={d} className={`shrink-0 text-center py-1.5 border-l border-line ${d === today ? "bg-brand text-white" : wd === 0 || wd === 6 ? "bg-sand" : ""}`} style={{ width: DAY_W }}>
                  <div className="text-[10px] font-bold opacity-80">{dayLabel(d, { weekday: "short" })}</div>
                  <div className="text-sm font-extrabold">{dayLabel(d, { day: "numeric" })}</div>
                </div>
              );
            })}
          </div>
          {rooms.map((r) => (
            <div key={r.id} className="relative flex border-b border-line h-12">
              <div className="shrink-0 sticky left-0 bg-white z-[5] px-3 flex flex-col justify-center border-r border-line" style={{ width: ROOM_COL }}>
                <span className="font-extrabold text-sm leading-tight">{r.number}</span>
                <span className="text-[10px] font-bold text-muted truncate">{r.status === "out_of_order" ? "Out of order" : typeName(r.room_type_id)}</span>
              </div>
              {days.map((d) => (
                <button key={d} aria-label={`Book room ${r.number} from ${dayLabel(d)}`} disabled={d < today || r.status === "out_of_order"}
                  onClick={() => setBooking({ day: d, roomId: r.id })}
                  className={`shrink-0 border-l border-line ${d === today ? "bg-brand/5" : ""} ${r.status === "out_of_order" ? "bg-[repeating-linear-gradient(45deg,transparent_0_6px,var(--color-track)_6px_12px)]" : "hover:bg-sand"}`}
                  style={{ width: DAY_W }} />
              ))}
              {stays.filter((s) => s.room_id === r.id).map((s) => bar(s, s.id))}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted">Tap an empty night to book that room. Tap a booking to open it. Bookings from the sites arrive here on their own.</p>

      {booking && (
        <BookingSheet types={types} rooms={rooms} stays={stays} today={today} start={booking} onClose={() => setBooking(null)}
          onSaved={(id, walkIn) => { setBooking(null); reload(); toast("Booking saved", "ok"); if (walkIn) router.push(`/rooms/stay/${id}?checkin=1`); }} />
      )}
    </div>
  );
}
