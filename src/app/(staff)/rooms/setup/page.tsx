"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, todayLocal } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { useLodge } from "@/lib/useLodge";
import { addDay, pushChannel } from "@/lib/lodge";
import type { LodgeSettings, Room, RoomType } from "@/lib/types";
import { ExtrasSetup, ConsentSetup } from "@/components/lodge/LodgeSetupParts";

const field = "min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white";

export default function RoomSetupPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, updateSettings, can } = useStaff();
  const { toast, confirm } = useNotify();
  const { types, rooms, reload } = useLodge(restaurant.id);
  const [editType, setEditType] = useState<Partial<RoomType> | null>(null);
  const [addRooms, setAddRooms] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const lodge: LodgeSettings = settings.lodge ?? {};
  const uae = restaurant.country === "AE";

  if (!can("settings")) return <p className="p-6 text-muted">Only the owner or a manager can change rooms.</p>;

  async function saveLodge(patch: Partial<LodgeSettings>) {
    try {
      await updateSettings({ lodge: { ...lodge, ...patch } });
      toast("Saved", "ok");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function removeRoom(r: Room) {
    if (!(await confirm({ title: `Delete room ${r.number}?`, body: "Only rooms that were never booked can be deleted.", confirmLabel: "Delete", cancelLabel: "Keep", danger: true }))) return;
    const { error } = await supabase.rpc("delete_room", { p_room: r.id });
    if (error) toast(errorText(error), "error");
    else { reload(); pushChannel(restaurant.id); }
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 max-w-3xl w-full mx-auto flex flex-col gap-5">
      <header>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Rooms and prices</h1>
        <p className="text-sm text-muted">Room types, room numbers, prices by date and front desk rules.</p>
      </header>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Room types</h2>
          <button onClick={() => setEditType({ name: "", base_rate: 0, max_adults: 2, max_children: 1 })} className="min-h-10 px-3 rounded-xl border border-line bg-white text-sm font-bold flex items-center gap-1"><Plus size={16} aria-hidden /> Room type</button>
        </div>
        {types.map((t) => {
          const list = rooms.filter((r) => r.room_type_id === t.id);
          return (
            <div key={t.id} className="bg-white rounded-2xl p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold text-lg">{t.name}</div>
                  <div className="text-sm text-muted">{money(t.base_rate)} a night · up to {t.max_adults} adults{t.max_children ? `, ${t.max_children} child` : ""} · {list.length} room{list.length === 1 ? "" : "s"}</div>
                </div>
                <button aria-label={`Edit ${t.name}`} onClick={() => setEditType(t)} className="size-11 grid place-items-center rounded-xl hover:bg-track"><Pencil size={18} /></button>
              </div>
              <div className="flex flex-wrap gap-2">
                {list.map((r) => (
                  <span key={r.id} className="inline-flex items-center gap-1 min-h-9 pl-3 pr-1 rounded-full bg-sand text-sm font-bold">
                    {r.number}{r.floor ? <span className="text-muted font-semibold">· {r.floor}</span> : null}
                    <button aria-label={`Delete room ${r.number}`} onClick={() => removeRoom(r)} className="size-7 grid place-items-center rounded-full text-muted hover:text-nonveg"><Trash2 size={14} /></button>
                  </span>
                ))}
                <button onClick={() => setAddRooms(t.id)} className="min-h-9 px-3 rounded-full border border-dashed border-line text-sm font-bold text-brand">+ Rooms</button>
              </div>
              <button onClick={() => setPrice(t.id)} className="self-start text-sm font-bold text-brand min-h-9">Set a price for some dates</button>
            </div>
          );
        })}
      </section>

      <section className="bg-white rounded-2xl p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
        <h2 className="text-lg font-bold">Front desk rules</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">Check-in from<input type="time" defaultValue={lodge.check_in_time ?? "12:00"} onBlur={(e) => saveLodge({ check_in_time: e.target.value })} className={field} /></label>
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">Check-out by<input type="time" defaultValue={lodge.check_out_time ?? "11:00"} onBlur={(e) => saveLodge({ check_out_time: e.target.value })} className={field} /></label>
        </div>
        {uae ? (
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">
            Tourism fee per room per night (AED, up to 30 nights; 0 if none)
            <input inputMode="decimal" defaultValue={String(lodge.tourism_fee ?? 0)} onBlur={(e) => saveLodge({ tourism_fee: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })} className={field} />
          </label>
        ) : (
          <label className="flex items-center gap-3 min-h-12 text-sm">
            <input type="checkbox" checked={Boolean(lodge.low_exempt)} onChange={(e) => saveLodge({ low_exempt: e.target.checked })} className="size-5 accent-[var(--color-brand)]" />
            <span>No GST on rooms up to ₹1,000 a night <span className="text-muted">(ask your CA; otherwise 5% up to ₹7,500 and 18% above)</span></span>
          </label>
        )}
      </section>

      <ExtrasSetup />
      {restaurant.allowed_modules?.consent === true && settings.modules.consent && <ConsentSetup />}

      {editType && <TypeSheet t={editType} onClose={() => setEditType(null)} onSaved={() => { setEditType(null); reload(); pushChannel(restaurant.id, { rates: true }); }} />}
      {addRooms && <AddRoomsSheet typeId={addRooms} typeName={types.find((t) => t.id === addRooms)?.name ?? ""} existing={rooms} onClose={() => setAddRooms(null)} onSaved={() => { setAddRooms(null); reload(); pushChannel(restaurant.id); }} />}
      {price && <PriceSheet type={types.find((t) => t.id === price)!} onClose={() => setPrice(null)} />}
    </div>
  );
}

function TypeSheet({ t, onClose, onSaved }: { t: Partial<RoomType>; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [name, setName] = useState(t.name ?? "");
  const [rate, setRate] = useState(String(t.base_rate ?? ""));
  const [adults, setAdults] = useState(String(t.max_adults ?? 2));
  const [kids, setKids] = useState(String(t.max_children ?? 1));
  const [error, setError] = useState("");
  async function save() {
    const { error } = await supabase.rpc("save_room_type", { p_restaurant: restaurant.id, p_id: t.id ?? null, p_info: { name, base_rate: Number(rate) || 0, max_adults: Number(adults) || 2, max_children: Number(kids) || 0 } });
    if (error) setError(errorText(error)); else onSaved();
  }
  return (
    <Sheet title={t.id ? "Edit room type" : "New room type"} onClose={onClose}>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Deluxe" className={field} /></label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Usual price a night<input value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Max adults<input value={adults} onChange={(e) => setAdults(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={field} /></label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Max children<input value={kids} onChange={(e) => setKids(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={field} /></label>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button onClick={save} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold">Save</button>
    </Sheet>
  );
}

/** "101-110" or "101, 102, 105" — adds several rooms at once. */
function AddRoomsSheet({ typeId, typeName, existing, onClose, onSaved }: { typeId: string; typeName: string; existing: Room[]; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [text, setText] = useState("");
  const [floor, setFloor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const numbers = text.split(",").flatMap((part) => {
    const m = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      return b >= a && b - a < 100 ? Array.from({ length: b - a + 1 }, (_, i) => String(a + i)) : [];
    }
    return part.trim() ? [part.trim()] : [];
  }).filter((n, i, all) => all.indexOf(n) === i && !existing.some((r) => r.number === n));
  async function save() {
    setBusy(true);
    for (const [i, number] of numbers.entries()) {
      const { error } = await supabase.rpc("save_room", { p_restaurant: restaurant.id, p_id: null, p_info: { room_type_id: typeId, number, floor, sort: existing.length + i } });
      if (error) { setBusy(false); return setError(`${number}: ${errorText(error)}`); }
    }
    setBusy(false);
    onSaved();
  }
  return (
    <Sheet title={`Add ${typeName} rooms`} onClose={onClose}>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Room numbers<input value={text} onChange={(e) => setText(e.target.value)} placeholder="101-108 or 201, 202" className={field} /></label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Floor (optional)<input value={floor} onChange={(e) => setFloor(e.target.value)} placeholder="First floor" className={field} /></label>
      <p className="text-sm text-muted">{numbers.length ? `Adds ${numbers.join(", ")}` : "Type numbers, or a range like 101-108."}</p>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || numbers.length === 0} onClick={save} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">Add {numbers.length || ""} room{numbers.length === 1 ? "" : "s"}</button>
    </Sheet>
  );
}

function PriceSheet({ type, onClose }: { type: RoomType; onClose: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const today = todayLocal();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDay(today, 6));
  const [rate, setRate] = useState(String(type.base_rate));
  const [error, setError] = useState("");
  async function save(clear: boolean) {
    const { error } = await supabase.rpc("set_room_rates", { p_restaurant: restaurant.id, p_type: type.id, p_from: from, p_to: to, p_rate: clear ? null : Number(rate) });
    if (error) return setError(errorText(error));
    toast(clear ? "Back to the usual price" : "Price saved", "ok");
    pushChannel(restaurant.id, { from, to: addDay(to, 1), rates: true });
    onClose();
  }
  return (
    <Sheet title={`${type.name} price for dates`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">From<input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} className={field} /></label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">To (night of)<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={field} /></label>
      </div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Price a night<input value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} /></label>
      <p className="text-xs text-muted">Usual price: {money(type.base_rate)}. New prices go to the booking sites too.</p>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button onClick={() => save(false)} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold">Save price</button>
      <button onClick={() => save(true)} className="min-h-11 text-sm font-bold text-muted">Use the usual price for these dates</button>
    </Sheet>
  );
}
