"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { addDay, dayLabel, pushChannel } from "@/lib/lodge";
import type { Room, RoomExtra, RoomType, Stay } from "@/lib/types";

type Props = {
  types: RoomType[];
  rooms: Room[];
  stays: Stay[];
  today: string;
  start?: { day?: string; roomId?: string; typeId?: string; walkIn?: boolean; nights?: number; adults?: number; children?: number; roomTotal?: number };
  onClose: () => void;
  onSaved: (id: string, walkIn: boolean) => void;
};

const SOURCES = [
  { v: "direct", label: "Direct" },
  { v: "phone", label: "Phone" },
  { v: "walk_in", label: "Walk-in" },
] as const;

/** New booking. Few fields, sensible defaults: today, one night, the cheapest free room. */
export function BookingSheet({ types, rooms, stays, today, start, onClose, onSaved }: Props) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const startRoom = rooms.find((r) => r.id === start?.roomId);
  const [typeId, setTypeId] = useState(startRoom?.room_type_id ?? start?.typeId ?? types[0]?.id ?? "");
  const [roomId, setRoomId] = useState(start?.roomId ?? "");
  const [checkIn, setCheckIn] = useState(start?.day ?? today);
  const [n, setN] = useState(start?.nights ?? 1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [adults, setAdults] = useState(start?.adults ?? 2);
  const [children, setChildren] = useState(start?.children ?? 0);
  const [extras, setExtras] = useState<RoomExtra[]>([]);
  const [picked, setPicked] = useState<Record<string, number>>({});
  useEffect(() => {
    supabase.from("room_extras").select("*").eq("restaurant_id", restaurant.id).eq("active", true).order("sort")
      .then(({ data }) => setExtras((data ?? []) as RoomExtra[]));
  }, [supabase, restaurant.id]);
  const type = types.find((t) => t.id === typeId);
  // Empty price = the price list for each night (seasonal prices apply). A number = that price every night.
  const [rate, setRate] = useState("");
  const [source, setSource] = useState<string>(start?.walkIn ? "walk_in" : "direct");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const checkOut = addDay(checkIn, n);

  // Rooms of this type with nothing booked on these nights (the server checks again).
  const free = useMemo(() => {
    const clash = (r: Room) =>
      stays.some((s) => s.room_id === r.id && (s.status === "booked" || s.status === "in_house") && s.check_in < checkOut && s.check_out > checkIn);
    return rooms.filter((r) => r.room_type_id === typeId && r.status !== "out_of_order" && !clash(r));
  }, [rooms, stays, typeId, checkIn, checkOut]);

  function pickType(id: string) {
    setTypeId(id);
    setRoomId("");
  }

  async function save() {
    if (!name.trim()) return setError("Enter the guest name.");
    setBusy(true);
    setError("");
    const { data, error } = await supabase.rpc("save_stay", {
      p_restaurant: restaurant.id,
      p_id: null,
      p_info: {
        room_type_id: typeId, room_id: roomId || null, check_in: checkIn, check_out: checkOut, guest_name: name.trim(),
        guest_phone: phone.trim(), adults, children, rate: rate === "" ? null : Number(rate), source, notes,
      },
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    const id = (data as { id: string }).id;
    for (const [extraId, qty] of Object.entries(picked)) {
      if (qty <= 0) continue;
      const { error: e } = await supabase.rpc("set_stay_extra", { p_stay: id, p_extra: extraId, p_qty: qty });
      if (e) setError(`Booking saved, but ${extras.find((x) => x.id === extraId)?.name ?? "an extra"} was not added: ${errorText(e)}`);
    }
    pushChannel(restaurant.id, { from: checkIn, to: checkOut });
    onSaved(id, source === "walk_in" && checkIn === today);
  }

  const extrasTotal = extras.reduce((a, x) => a + (picked[x.id] ?? 0) * Number(x.price) * (x.per_night ? n : 1), 0);
  const roomTotal = rate !== ""
    ? (Number(rate) || 0) * n
    : start?.roomTotal != null && typeId === start.typeId && n === start.nights && checkIn === start.day ? start.roomTotal : (type?.base_rate ?? 0) * n;
  const total = roomTotal + extrasTotal;
  return (
    <Sheet title={source === "walk_in" ? "Walk-in" : "New booking"} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Booked by" className="grid grid-cols-3 gap-1 bg-track rounded-xl p-1">
          {SOURCES.map((s) => (
            <button key={s.v} role="radio" aria-checked={source === s.v} onClick={() => setSource(s.v)}
              className={`min-h-10 rounded-lg text-sm font-bold ${source === s.v ? "bg-white shadow-[var(--shadow-card)]" : "text-muted"}`}>
              {s.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">
            Check-in
            <input type="date" value={checkIn} min={today} onChange={(e) => e.target.value && setCheckIn(e.target.value)}
              className="min-h-12 rounded-xl border border-line px-3 text-[15px] font-semibold text-ink bg-white" />
          </label>
          <div className="flex flex-col gap-1 text-xs font-bold text-muted">
            Nights
            <Stepper value={n} min={1} max={60} onChange={setN} label="nights" />
          </div>
        </div>
        <p className="-mt-2 text-sm text-muted">Leaves <strong className="text-ink">{dayLabel(checkOut, { weekday: "short", day: "numeric", month: "short" })}</strong> morning</p>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold text-muted">Room type</span>
          <div className="flex flex-wrap gap-2">
            {types.map((t) => (
              <button key={t.id} onClick={() => pickType(t.id)} aria-pressed={t.id === typeId}
                className={`min-h-11 px-4 rounded-full text-sm font-bold border ${t.id === typeId ? "bg-ink text-sand border-ink" : "bg-white border-line"}`}>
                {t.name}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs font-bold text-muted">
          Room ({free.length} free)
          <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="min-h-12 rounded-xl border border-line px-3 text-[15px] font-semibold text-ink bg-white">
            <option value="">Choose at check-in</option>
            {free.map((r) => (
              <option key={r.id} value={r.id}>Room {r.number}{r.status === "dirty" ? " (to clean)" : ""}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-bold text-muted">
          Guest name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">
          Mobile
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1 text-xs font-bold text-muted">Adults<Stepper value={adults} min={1} max={type?.max_adults ?? 10} onChange={setAdults} label="adults" /></div>
          <div className="flex flex-col gap-1 text-xs font-bold text-muted">Children<Stepper value={children} min={0} max={type?.max_children ?? 10} onChange={setChildren} label="children" /></div>
        </div>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">
          Price a night
          <input value={rate} placeholder={`From price list (${money(type?.base_rate ?? 0)} usual)`} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className="min-h-12 rounded-xl border border-line px-3 text-[15px] font-semibold text-ink bg-white" />
        </label>
        {extras.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold text-muted">Extras</span>
            {extras.map((x) => (
              <div key={x.id} className="flex items-center gap-3">
                <span className="flex-1 text-sm"><span className="font-semibold">{x.name}</span> <span className="text-muted">{money(x.price)}{x.per_night ? "/night" : ""}</span></span>
                <Stepper value={picked[x.id] ?? 0} min={0} max={x.stock ?? 20} onChange={(q) => setPicked({ ...picked, [x.id]: q })} label={x.name} />
              </div>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">
          Note (optional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Early arrival, extra bed…" className="min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white" />
        </label>

        {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
        <button disabled={busy || !typeId} onClick={save}
          className="min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px] flex items-center justify-between px-5 disabled:opacity-50">
          <span>{busy ? "Saving…" : source === "walk_in" && checkIn === today ? "Save and check in" : "Save booking"}</span>
          <span>{n} night{n > 1 ? "s" : ""} · {money(total)}</span>
        </button>
      </div>
    </Sheet>
  );
}

export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="flex items-center bg-track rounded-xl h-12">
      <button aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className="size-12 grid place-items-center text-ink disabled:opacity-30"><Minus size={18} /></button>
      <span className="min-w-8 text-center font-extrabold text-ink text-base">{value}</span>
      <button aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className="size-12 grid place-items-center text-brand disabled:opacity-30"><Plus size={18} /></button>
    </div>
  );
}
