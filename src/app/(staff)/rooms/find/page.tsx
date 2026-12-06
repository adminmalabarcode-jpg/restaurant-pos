"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { loc } from "@/lib/locale";
import { useLodge } from "@/lib/useLodge";
import { useNotify } from "@/components/Notify";
import { BookingSheet, Stepper } from "@/components/lodge/BookingSheet";
import { addDay, dayLabel } from "@/lib/lodge";

type Result = {
  id: string; name: string; max_adults: number; max_children: number; fits: boolean; free: number;
  nightly: { date: string; rate: number; tax: number }[];
  rooms: { id: string; number: string; floor: string; status: string }[];
};

/** "Do you have a room?" — dates, guests, type in; free rooms and the price for the whole stay out. */
export default function FindRoomPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const { types, rooms, stays, today, reload } = useLodge(restaurant.id);
  const [from, setFrom] = useState(today);
  const [n, setN] = useState(1);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [typeId, setTypeId] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState("");
  const [book, setBook] = useState<{ roomId?: string; typeId: string; total: number } | null>(null);
  const to = addDay(from, n);

  useEffect(() => {
    let alive = true;
    supabase.rpc("lodge_search", { p_restaurant: restaurant.id, p_from: from, p_to: to, p_adults: adults, p_children: children }).then(({ data, error }) => {
      if (!alive) return;
      setError(error ? errorText(error) : "");
      setResults((data ?? []) as Result[]);
    });
    return () => {
      alive = false;
    };
  }, [supabase, restaurant.id, from, to, adults, children, stays.length]);

  const shown = (results ?? []).filter((r) => !typeId || r.id === typeId);
  const order = [...shown].sort((a, b) => Number(b.fits && b.free > 0) - Number(a.fits && a.free > 0));

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 max-w-3xl w-full mx-auto flex flex-col gap-4">
      <header>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Find a room</h1>
        <p className="text-sm text-muted">For a walk-in or a phone call. Shows only rooms free for every night.</p>
      </header>

      <section aria-label="Search" className="bg-white rounded-2xl p-4 shadow-[var(--shadow-card)] flex flex-col gap-3 sticky top-2 z-10">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-muted col-span-2 sm:col-span-1">Check-in
            <input type="date" value={from} min={today} onChange={(e) => e.target.value && setFrom(e.target.value)} className="min-h-12 rounded-xl border border-line px-3 text-[15px] font-semibold text-ink bg-white" />
          </label>
          <div className="flex flex-col gap-1 text-xs font-bold text-muted col-span-2 sm:col-span-1">Nights<Stepper value={n} min={1} max={60} onChange={setN} label="nights" /></div>
          <div className="flex flex-col gap-1 text-xs font-bold text-muted">Adults<Stepper value={adults} min={1} max={20} onChange={setAdults} label="adults" /></div>
          <div className="flex flex-col gap-1 text-xs font-bold text-muted">Children<Stepper value={children} min={0} max={20} onChange={setChildren} label="children" /></div>
        </div>
        <p className="text-sm text-muted -mt-1">{dayLabel(from, { weekday: "short", day: "numeric", month: "short" })} → {dayLabel(to, { weekday: "short", day: "numeric", month: "short" })} · {n} night{n > 1 ? "s" : ""}</p>
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          {[{ id: "", name: "All types" }, ...types].map((t) => (
            <button key={t.id} onClick={() => setTypeId(t.id)} aria-pressed={typeId === t.id}
              className={`shrink-0 min-h-10 px-4 rounded-full text-sm font-bold border ${typeId === t.id ? "bg-ink text-sand border-ink" : "bg-white border-line"}`}>{t.name}</button>
          ))}
        </div>
      </section>

      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      {results === null && <p className="text-muted text-center py-6">Checking…</p>}

      {order.map((r) => {
        const sum = r.nightly.reduce((a, x) => a + Number(x.rate), 0);
        const tax = r.nightly.reduce((a, x) => a + (Number(x.rate) * Number(x.tax)) / 100, 0);
        const rates = [...new Set(r.nightly.map((x) => Number(x.rate)))];
        const ok = r.fits && r.free > 0;
        return (
          <section key={r.id} className={`bg-white rounded-2xl p-4 shadow-[var(--shadow-card)] flex flex-col gap-3 ${ok ? "" : "opacity-60"}`}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <h2 className="text-lg font-bold">{r.name}</h2>
                <p className="text-sm text-muted flex items-center gap-1"><Users size={14} aria-hidden /> Up to {r.max_adults} adults{r.max_children ? `, ${r.max_children} child` : ""}</p>
              </div>
              <div className="text-right">
                <div className="font-display text-xl font-extrabold">{money(sum)}</div>
                <div className="text-xs text-muted">{rates.length === 1 ? `${money(rates[0])} × ${n}` : `${n} nights, price varies`}{tax > 0 ? ` + ${loc().taxName} ${money(tax)}` : ""}</div>
              </div>
            </div>
            {!r.fits ? (
              <p className="text-sm font-bold text-warn-ink">Too small for {adults} adult{adults > 1 ? "s" : ""}{children ? ` and ${children} child` : ""}. Add an extra bed or choose a bigger room.</p>
            ) : r.free === 0 ? (
              <p className="text-sm font-bold text-nonveg">Full for these nights</p>
            ) : (
              <>
                <p className="text-sm font-bold text-ok">{r.free} free{r.free < r.rooms.length ? ` (${r.rooms.length - r.free} kept for bookings without a room yet)` : ""}</p>
                <div className="flex flex-wrap gap-2">
                  {r.rooms.map((rm) => (
                    <button key={rm.id} onClick={() => setBook({ roomId: rm.id, typeId: r.id, total: sum })}
                      className="min-h-14 min-w-16 px-3 rounded-2xl border-2 border-line bg-white hover:border-brand flex flex-col items-center justify-center">
                      <span className="font-extrabold">{rm.number}</span>
                      <span className="text-[10px] font-bold text-muted">{rm.status === "dirty" ? "to clean" : rm.floor || "ready"}</span>
                    </button>
                  ))}
                  <button onClick={() => setBook({ typeId: r.id, total: sum })} className="min-h-14 px-4 rounded-2xl bg-brand text-white font-bold text-sm">Book {r.name}</button>
                </div>
              </>
            )}
          </section>
        );
      })}

      {book && (
        <BookingSheet types={types} rooms={rooms} stays={stays} today={today}
          start={{ day: from, roomId: book.roomId, typeId: book.typeId, walkIn: from === today, nights: n, adults, children, roomTotal: book.total }}
          onClose={() => setBook(null)}
          onSaved={(id, walkIn) => { setBook(null); reload(); toast("Booking saved", "ok"); router.push(walkIn ? `/rooms/stay/${id}?checkin=1` : `/rooms/stay/${id}`); }} />
      )}
    </div>
  );
}
