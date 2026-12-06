"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BedDouble, CalendarDays, FileWarning, LogIn, Plus, Search, Wrench } from "lucide-react";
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

  const [list, setList] = useState<"arriving" | "in_house" | "leaving">("arriving");
  const arrivingStays = stays.filter((s) => s.status === "booked" && s.check_in <= today);
  const inHouseStays = stays.filter((s) => s.status === "in_house" && s.check_out > today);
  const leavingStays = stays.filter((s) => s.status === "in_house" && s.check_out <= today);
  const freeTonight = board.filter((b) => b.state === "ready" || b.state === "dirty").length;
  const tiles: { key: Filter; label: string; value: number; dot: string }[] = [
    { key: "arriving", label: "Arriving", value: arrivingStays.length, dot: "#3b82f6" },
    { key: "leaving", label: "Leaving", value: leavingStays.length, dot: "var(--color-warn)" },
    { key: "in_house", label: "In house", value: occupied, dot: "var(--color-bright)" },
    { key: "dirty", label: "To clean", value: count("dirty"), dot: "#a16207" },
    { key: "ready", label: "Free tonight", value: freeTonight, dot: "#22c55e" },
  ];
  const rows = list === "arriving" ? arrivingStays : list === "in_house" ? inHouseStays : leavingStays;
  const roomNo = (id: string | null) => rooms.find((r) => r.id === id)?.number ?? null;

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
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-5">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <h1 className="font-display">Front desk</h1>
          <p className="text-sm text-muted">{dayLabel(today, { weekday: "long", day: "numeric", month: "long" })} · {occupied} of {sellable} rooms taken tonight</p>
        </div>
        <Link href="/rooms/calendar" className="hidden sm:flex h-11 px-4 rounded-full border border-line bg-white font-bold text-sm items-center gap-2"><CalendarDays size={17} aria-hidden /> Calendar</Link>
        <Link href="/rooms/find" className="h-11 px-4 rounded-full border border-line bg-white font-bold text-sm flex items-center gap-2"><Search size={17} aria-hidden /> Find a room</Link>
        <button onClick={() => setBooking({})} className="h-11 pl-4 pr-5 rounded-full bg-brand text-white font-bold text-sm flex items-center gap-2"><Plus size={17} aria-hidden /> New booking</button>
      </header>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {(conflicts.length > 0 || unassigned.length > 0 || formC.length > 0) && (
        <section aria-label="Needs attention" className="flex flex-col gap-2">
          {conflicts.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}`} className="flex items-start gap-3 rounded-[20px] bg-white p-4">
              <AlertTriangle size={20} className="text-nonveg shrink-0 mt-0.5" aria-hidden />
              <span className="text-sm"><strong>{s.guest_name}</strong> · {SOURCE[s.source].label} · {dayLabel(s.check_in)}<br /><span className="text-ink-2">{s.conflict}</span></span>
            </Link>
          ))}
          {unassigned.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}`} className="flex items-center gap-3 rounded-[20px] bg-white p-4 text-sm">
              <LogIn size={20} className="text-[#2563eb] shrink-0" aria-hidden />
              <span className="flex-1"><strong>{s.guest_name}</strong> arrives today · {typeName(s.room_type_id)} · no room yet</span>
              <span className="font-bold text-brand">Give a room</span>
            </Link>
          ))}
          {formC.map((s) => (
            <Link key={s.id} href={`/rooms/stay/${s.id}#form-c`} className="flex items-center gap-3 rounded-[20px] bg-white p-4 text-sm">
              <FileWarning size={20} className="text-warn-ink shrink-0" aria-hidden />
              <span className="flex-1"><strong>Form C</strong> for {s.guest_name} is due within 24 hours of check-in</span>
            </Link>
          ))}
        </section>
      )}

      <section aria-label="Today at a glance" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {tiles.map((t) => {
          const on = filter === t.key;
          return (
            <button key={t.key} onClick={() => { setFilter(on ? "all" : t.key); if (t.key === "arriving" || t.key === "leaving" || t.key === "in_house") setList(t.key); }} aria-pressed={on}
              className={`bg-white rounded-[24px] p-4 flex flex-col gap-2 text-left border-2 transition-colors ${on ? "border-brand" : "border-transparent"}`}>
              <span className="flex items-center gap-2 text-[13px] font-bold text-muted"><span className="size-2.5 rounded-full" style={{ background: t.dot }} />{t.label}</span>
              <span className="text-[30px] leading-9 font-bold tracking-[-0.02em]">{t.value}</span>
            </button>
          );
        })}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start">
        <section aria-label="Today's guests" className="bg-white rounded-[24px] overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
            <h2 className="text-lg font-bold">Today</h2>
            <div role="tablist" aria-label="Show" className="flex gap-1 p-1 bg-track rounded-full">
              {([["arriving", `Arriving ${arrivingStays.length}`], ["in_house", `In house ${inHouseStays.length}`], ["leaving", `Leaving ${leavingStays.length}`]] as const).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={list === k} onClick={() => setList(k)} className="h-9 px-3 rounded-full text-[13px] font-bold">{label}</button>
              ))}
            </div>
          </div>
          {rows.length === 0 && <p className="px-5 pb-6 pt-2 text-sm text-muted">Nobody here today.</p>}
          {rows.map((s) => {
            const no = roomNo(s.room_id);
            const action = list === "arriving" ? (no ? "Check in" : "Give a room") : list === "leaving" ? "Check out" : "Open bill";
            const primary = list !== "in_house" && !!no;
            return (
              <div key={s.id} className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-4 px-5 py-3 border-t border-sand">
                <span className={`size-12 rounded-[14px] grid place-items-center text-[15px] font-extrabold ${no ? "bg-sand" : "bg-warn-soft text-warn-ink"}`}>{no ?? "—"}</span>
                <Link href={`/rooms/stay/${s.id}`} className="min-w-0 flex flex-col gap-1">
                  <span className="font-bold truncate">{s.guest_name}</span>
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] text-muted">
                    <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: isOwnSource(s.source) ? "var(--color-bright)" : SOURCE[s.source].color }} />{SOURCE[s.source].label}</span>
                    <span>{typeName(s.room_type_id)} · {nights(s)} night{nights(s) > 1 ? "s" : ""} · {s.adults + s.children} guest{s.adults + s.children > 1 ? "s" : ""}</span>
                    {s.foreign_guest && !s.form_c_in_at && s.status === "in_house" && <span className="font-bold text-warn-ink">Form C due</span>}
                  </span>
                </Link>
                <Link href={no || list !== "arriving" ? `/rooms/stay/${s.id}${list === "arriving" && no ? "?checkin=1" : ""}` : `/rooms/stay/${s.id}`}
                  className={`w-[124px] h-11 rounded-full text-sm font-bold grid place-items-center ${primary ? "bg-brand text-white" : "bg-white border border-line"}`}>{action}</Link>
              </div>
            );
          })}
        </section>

        <section aria-label="Rooms" className="bg-white rounded-[24px] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Rooms{filter !== "all" ? ` · ${ROOM_STATE[filter as RoomState]?.label ?? ""}` : ""}</h2>
            {filter !== "all" ? <button onClick={() => setFilter("all")} className="text-sm font-bold text-brand min-h-11">Show all</button>
              : <Link href="/rooms/calendar" className="text-sm font-bold text-brand min-h-11 grid place-items-center">Open calendar</Link>}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-ink-2">
            {(["ready", "arriving", "in_house", "leaving", "dirty"] as RoomState[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5"><span className={`size-3 rounded-[4px] border ${ROOM_STATE[k].card}`} />{ROOM_STATE[k].label}</span>
            ))}
          </div>
          {floors.map(([floor, list]) => (
            <div key={floor} className="flex flex-col gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted">{floor}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
                {list.map(({ room, state, stay }) => (
                  <button key={room.id} onClick={() => setOpen(room)}
                    aria-label={`Room ${room.number}, ${ROOM_STATE[state].label}${stay ? `, ${stay.guest_name}` : ""}`}
                    className={`h-[72px] rounded-[14px] border flex flex-col items-center justify-center gap-0.5 ${ROOM_STATE[state].card}`}>
                    <span className="text-[17px] font-extrabold leading-none">{room.number}</span>
                    <span className="text-[11px] font-bold truncate max-w-[90%]">{stay ? stay.guest_name.split(" ")[0] : ROOM_STATE[state].label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!loading && floors.length === 0 && <p className="text-center text-muted py-6">No rooms in this view.</p>}
        </section>
      </div>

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

function isOwnSource(s: string) {
  return s === "direct" || s === "walk_in" || s === "phone";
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
