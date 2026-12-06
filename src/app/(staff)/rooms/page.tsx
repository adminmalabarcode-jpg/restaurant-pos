"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BedDouble, CalendarDays, FileWarning, LogIn, LogOut, Plus, Search, Sparkles, Wrench } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { BookingSheet } from "@/components/lodge/BookingSheet";
import { useLodge } from "@/lib/useLodge";
import { ROOM_STATE, SOURCE, dayLabel, nights, pushChannel, roomToday, type RoomState } from "@/lib/lodge";
import type { Room, Stay } from "@/lib/types";

type Filter = "all" | RoomState;

export default function FrontDeskPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const { types, rooms, stays, loading, error, reload, today } = useLodge(restaurant.id);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Room | null>(null);
  const [booking, setBooking] = useState<{ roomId?: string; walkIn?: boolean } | null>(null);

  const board = useMemo(() => rooms.map((r) => ({ room: r, ...roomToday(r, stays, today) })), [rooms, stays, today]);
  const count = (s: RoomState) => board.filter((b) => b.state === s).length;
  const sellable = rooms.filter((r) => r.status !== "out_of_order").length;
  const occupied = count("in_house") + count("leaving");
  const typeName = (id: string) => types.find((t) => t.id === id)?.name ?? "";

  // Things that need a person: overbooked or upgraded OTA guests, arrivals with no room, Form C due.
  const conflicts = stays.filter((s) => s.conflict);
  const unassigned = stays.filter((s) => s.status === "booked" && !s.room_id && s.check_in <= today && !s.conflict);
  const formC = stays.filter((s) => s.status === "in_house" && s.foreign_guest && !s.form_c_in_at);

  const floors = useMemo(() => {
    const m = new Map<string, typeof board>();
    board.filter((b) => filter === "all" || b.state === filter).forEach((b) => {
      const f = b.room.floor || "Rooms";
      if (!m.has(f)) m.set(f, []);
      m.get(f)!.push(b);
    });
    return [...m.entries()];
  }, [board, filter]);

  async function setStatus(room: Room, status: "ready" | "dirty" | "out_of_order") {
    const { error } = await supabase.rpc("set_room_status", { p_room: room.id, p_status: status, p_note: null });
    if (error) return toast(errorText(error), "error");
    setOpen(null);
    toast(status === "ready" ? `Room ${room.number} is ready` : status === "out_of_order" ? `Room ${room.number} is out of order` : `Room ${room.number} marked to clean`, "ok");
    if (status === "out_of_order" || room.status === "out_of_order") pushChannel(restaurant.id);
    reload();
  }

  const stats: { key: Filter; label: string; value: string | number; icon: typeof BedDouble }[] = [
    { key: "all", label: "Occupied", value: sellable ? `${Math.round((occupied / sellable) * 100)}%` : "–", icon: BedDouble },
    { key: "arriving", label: "Arriving", value: count("arriving"), icon: LogIn },
    { key: "leaving", label: "Leaving", value: count("leaving"), icon: LogOut },
    { key: "dirty", label: "To clean", value: count("dirty"), icon: Sparkles },
  ];

  if (!loading && types.length === 0) {
    return (
      <div className="max-w-md mx-auto py-16 text-center flex flex-col items-center gap-4">
        <BedDouble size={40} className="text-muted" aria-hidden />
        <h1 className="font-display text-2xl font-extrabold">Add your rooms first</h1>
        <p className="text-muted">Room types, room numbers and prices. It takes a few minutes.</p>
        {can("settings") ? <Link href="/rooms/setup" className="min-h-12 px-6 rounded-2xl bg-brand text-white font-bold grid place-items-center">Set up rooms</Link>
          : <p className="text-sm text-muted">Ask the owner to add rooms in Rooms and prices.</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      <header className="flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-extrabold tracking-tight">Front desk</h1>
          <p className="text-sm text-muted">{dayLabel(today, { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <Link href="/rooms/calendar" className="hidden sm:flex min-h-11 px-4 rounded-xl border border-line bg-white font-bold text-sm items-center gap-2">
          <CalendarDays size={17} aria-hidden /> Calendar
        </Link>
        <Link href="/rooms/find" className="min-h-11 px-4 rounded-xl border border-line bg-white font-bold text-sm flex items-center gap-1.5"><Search size={17} aria-hidden /> Find room</Link>
        <button onClick={() => setBooking({})} className="min-h-11 px-4 rounded-xl bg-brand text-white font-bold text-sm flex items-center gap-1.5">
          <Plus size={17} aria-hidden /> Booking
        </button>
      </header>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {(conflicts.length > 0 || unassigned.length > 0 || formC.length > 0) && (
        <section aria-label="Needs attention" className="flex flex-col gap-2">
          {conflicts.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}`} className="flex items-start gap-3 rounded-2xl bg-nonveg/10 border border-nonveg/30 p-3">
              <AlertTriangle size={20} className="text-nonveg shrink-0 mt-0.5" aria-hidden />
              <span className="text-sm"><strong>{s.guest_name}</strong> · {SOURCE[s.source].label} · {dayLabel(s.check_in)}<br /><span className="text-ink-2">{s.conflict}</span></span>
            </Link>
          ))}
          {unassigned.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}`} className="flex items-center gap-3 rounded-2xl bg-[#2563eb]/10 border border-[#2563eb]/30 p-3 text-sm">
              <LogIn size={20} className="text-[#2563eb] shrink-0" aria-hidden />
              <span className="flex-1"><strong>{s.guest_name}</strong> arrives today · {typeName(s.room_type_id)} · no room yet</span>
              <span className="font-bold text-[#2563eb]">Assign</span>
            </Link>
          ))}
          {formC.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}#form-c`} className="flex items-center gap-3 rounded-2xl bg-warn-soft border border-warn/30 p-3 text-sm text-warn-ink">
              <FileWarning size={20} className="shrink-0" aria-hidden />
              <span className="flex-1"><strong>Form C</strong> for {s.guest_name} is due within 24 hours of check-in</span>
            </Link>
          ))}
        </section>
      )}

      <div role="tablist" aria-label="Show rooms" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.map((s) => {
          const on = filter === s.key;
          return (
            <button key={s.key} role="tab" aria-selected={on} onClick={() => setFilter(on ? "all" : s.key)}
              className={`rounded-2xl p-3 text-left flex items-center gap-3 border transition-colors ${on && s.key !== "all" ? "bg-ink text-sand border-ink" : "bg-white border-transparent shadow-[var(--shadow-card)]"}`}>
              <s.icon size={20} aria-hidden className={on && s.key !== "all" ? "" : "text-muted"} />
              <span className="flex flex-col leading-tight">
                <span className="text-xl font-extrabold">{s.value}</span>
                <span className={`text-xs font-bold ${on && s.key !== "all" ? "opacity-80" : "text-muted"}`}>{s.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {floors.map(([floor, list]) => (
        <section key={floor} aria-label={floor} className="flex flex-col gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted">{floor}</h2>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2">
            {list.map(({ room, state, stay }) => (
              <button key={room.id} onClick={() => setOpen(room)}
                aria-label={`Room ${room.number}, ${ROOM_STATE[state].label}${stay ? `, ${stay.guest_name}` : ""}`}
                className={`min-h-[88px] rounded-2xl border-2 p-2.5 flex flex-col items-start text-left gap-0.5 ${ROOM_STATE[state].card}`}>
                <span className="w-full flex items-center justify-between gap-1">
                  <span className="text-lg font-extrabold leading-none">{room.number}</span>
                  {stay && <span className="text-[10px] font-extrabold rounded-md px-1.5 py-0.5 bg-white" style={{ color: SOURCE[stay.source].color }}>{SOURCE[stay.source].short}</span>}
                </span>
                <span className="text-[11px] font-bold opacity-80">{typeName(room.room_type_id)}</span>
                <span className="mt-auto text-xs font-bold truncate max-w-full">{stay ? stay.guest_name.split(" ")[0] : ROOM_STATE[state].label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!loading && floors.length === 0 && <p className="text-center text-muted py-8">No rooms in this view.</p>}

      {open && (() => {
        const b = board.find((x) => x.room.id === open.id)!;
        const s = b.stay;
        return (
          <Sheet title={`Room ${open.number} · ${typeName(open.room_type_id)}`} onClose={() => setOpen(null)}>
            <span className="self-start text-xs font-extrabold rounded-full px-3 py-1 bg-track">{ROOM_STATE[b.state].label}</span>
            {s && <StayLine s={s} />}
            {!s && b.next && <p className="text-sm text-muted">Next guest: <strong className="text-ink">{b.next.guest_name}</strong>, {dayLabel(b.next.check_in)}</p>}
            <div className="flex flex-col gap-2 mt-1">
              {s && (
                <button onClick={() => router.push(`/rooms/stay/${s.id}`)} className="min-h-12 rounded-2xl bg-brand text-white font-extrabold">
                  {b.state === "arriving" ? "Check in" : b.state === "leaving" ? "Check out" : "Open guest bill"}
                </button>
              )}
              {b.state === "ready" && (
                <button onClick={() => { setOpen(null); setBooking({ roomId: open.id, walkIn: true }); }} className="min-h-12 rounded-2xl bg-brand text-white font-extrabold">Walk-in to this room</button>
              )}
              {b.state === "dirty" && (
                <button onClick={() => setStatus(open, "ready")} className="min-h-12 rounded-2xl bg-brand text-white font-extrabold">Mark clean</button>
              )}
              {b.state === "out_of_order" && (
                <button onClick={() => setStatus(open, "ready")} className="min-h-12 rounded-2xl bg-brand text-white font-extrabold">Back in service</button>
              )}
              {(b.state === "ready" || b.state === "dirty") && (
                <button onClick={() => setStatus(open, "out_of_order")} className="min-h-12 rounded-2xl border border-line bg-white font-bold flex items-center justify-center gap-2">
                  <Wrench size={17} aria-hidden /> Out of order
                </button>
              )}
              {b.state === "ready" && (
                <button onClick={() => setStatus(open, "dirty")} className="min-h-12 rounded-2xl border border-line bg-white font-bold">Needs cleaning</button>
              )}
            </div>
          </Sheet>
        );
      })()}

      {booking && (
        <BookingSheet types={types} rooms={rooms} stays={stays} today={today} start={booking}
          onClose={() => setBooking(null)}
          onSaved={(id, walkIn) => { setBooking(null); reload(); toast("Booking saved", "ok"); if (walkIn) router.push(`/rooms/stay/${id}?checkin=1`); }} />
      )}
    </div>
  );
}

function StayLine({ s }: { s: Stay }) {
  return (
    <div className="rounded-2xl bg-sand p-3 text-sm flex flex-col gap-1">
      <span className="font-extrabold text-base">{s.guest_name}</span>
      <span className="text-ink-2">{dayLabel(s.check_in)} – {dayLabel(s.check_out)} · {nights(s)} night{nights(s) > 1 ? "s" : ""} · {s.adults + s.children} guest{s.adults + s.children > 1 ? "s" : ""}</span>
      <span className="text-muted">{SOURCE[s.source].label}{s.source_ref ? ` · ${s.source_ref}` : ""}</span>
    </div>
  );
}
