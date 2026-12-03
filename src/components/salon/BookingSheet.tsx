"use client";

import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { errorText, money } from "@/lib/format";
import { clock, duration, istIso, toMin } from "@/lib/salon";
import type { Appointment, MenuItem, Stylist } from "@/lib/types";

export interface BookingDraft {
  id?: string;
  day: string;
  time: string; // HH:MM
  stylistId: string;
  name: string;
  phone: string;
  services: string[];
  note: string;
  walkin?: boolean;
}

export function draftFrom(a: Appointment, day: string, time: string): BookingDraft {
  return {
    id: a.id,
    day,
    time,
    stylistId: a.stylist_id ?? "",
    name: a.customer_name ?? "",
    phone: a.customer_phone ?? "",
    services: a.services.map((s) => s.menu_item_id),
    note: a.note ?? "",
  };
}

/** New booking, walk-in or edit. */
export function BookingSheet({
  initial,
  services,
  stylists,
  onClose,
  onSaved,
}: {
  initial: BookingDraft;
  services: MenuItem[];
  stylists: Stylist[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const supabase = supabaseBrowser();
  const { restaurant, settings } = useStaff();
  const { toast, confirm } = useNotify();
  const [d, setD] = useState<BookingDraft>(initial);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const chosen = services.filter((s) => d.services.includes(s.id));
  const minutes = chosen.reduce((n, s) => n + (s.duration_min ?? 30), 0);
  const total = chosen.reduce((n, s) => n + Number(s.price), 0);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return services.filter((s) => !t || s.name.toLowerCase().includes(t));
  }, [services, q]);

  // Time choices across the working day, in booking steps.
  const times = useMemo(() => {
    const out: string[] = [];
    const step = settings.booking.slot || 15;
    for (let m = toMin(settings.booking.open); m < toMin(settings.booking.close); m += step) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    if (d.time && !out.includes(d.time)) out.push(d.time);
    return out.sort();
  }, [settings.booking, d.time]);

  async function lookup() {
    const phone = d.phone.replace(/[^0-9+]/g, "");
    if (phone.length < 10 || d.name.trim()) return;
    const { data } = await supabase.from("customers").select("name").eq("restaurant_id", restaurant.id).eq("phone", phone).maybeSingle();
    const c = data as { name: string | null } | null;
    if (c?.name) setD((x) => ({ ...x, name: c.name ?? "" }));
  }

  async function save(force = false) {
    if (d.services.length === 0) return toast("Choose at least one service.", "error");
    if (!d.walkin && !d.name.trim() && !d.phone.trim()) return toast("Enter the client's name or phone.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("save_appointment", {
      p_restaurant: restaurant.id,
      p_id: d.id ?? null,
      p_info: {
        name: d.name,
        phone: d.phone,
        stylist_id: d.stylistId || null,
        starts_at: istIso(d.day, d.time),
        services: d.services,
        note: d.note,
        source: d.walkin ? "walkin" : "desk",
        force,
      },
    });
    setBusy(false);
    if (error) {
      if ((error as { hint?: string }).hint === "busy") {
        const ok = await confirm({ title: "Stylist is busy", body: `${error.message}. Book anyway?`, confirmLabel: "Book anyway" });
        if (ok) return save(true);
        return;
      }
      return toast(errorText(error), "error");
    }
    toast(d.id ? "Booking updated" : d.walkin ? "Walk-in added" : "Booked");
    onSaved();
  }

  const field = "min-h-11 rounded-xl border border-line px-3 font-normal bg-white";

  return (
    <Sheet title={d.id ? "Edit booking" : d.walkin ? "Walk-in" : "New booking"} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Phone
          <input inputMode="tel" value={d.phone} onBlur={lookup} onChange={(e) => setD({ ...d, phone: e.target.value })} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Name
          <input value={d.name} placeholder={d.walkin ? "Walk-in" : ""} onChange={(e) => setD({ ...d, name: e.target.value })} className={field} />
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Services</span>
        {services.length > 8 && (
          <label className="flex items-center gap-2 rounded-xl border border-line px-3 min-h-10">
            <Search size={16} className="text-muted" aria-hidden />
            <span className="sr-only">Search services</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="flex-1 min-w-0 outline-none text-sm" />
          </label>
        )}
        {services.length === 0 ? (
          <p className="text-sm text-muted">No services with a time yet. Add a time to services on the Services page.</p>
        ) : (
          <ul className="flex flex-col gap-1.5 max-h-56 overflow-auto">
            {shown.map((s) => {
              const on = d.services.includes(s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setD({ ...d, services: on ? d.services.filter((x) => x !== s.id) : [...d.services, s.id] })}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left ${on ? "bg-brand-soft ring-2 ring-brand" : "bg-track"}`}
                  >
                    <span className={`size-5 rounded-md grid place-items-center shrink-0 ${on ? "bg-brand text-white" : "border-2 border-line bg-white"}`}>{on && <Check size={13} />}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">{s.name}</span>
                      <span className="block text-xs text-muted">{duration(s.duration_min ?? 30)}</span>
                    </span>
                    <span className="text-sm font-bold">{money(Number(s.price))}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Stylist</span>
        <div className="flex flex-wrap gap-2">
          {stylists.map((s) => (
            <button key={s.id} type="button" aria-pressed={d.stylistId === s.id} onClick={() => setD({ ...d, stylistId: s.id })} className={`min-h-11 pl-1 pr-4 rounded-full text-sm font-bold flex items-center gap-2 ${d.stylistId === s.id ? "bg-brand text-white" : "bg-track"}`}>
              <StylistAvatar name={s.name} photo={s.photo_url} size={34} />
              {s.name}
            </button>
          ))}
        </div>
      </div>

      {!d.walkin && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Day
            <input type="date" value={d.day} onChange={(e) => e.target.value && setD({ ...d, day: e.target.value })} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Time
            <select value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} className={field}>
              {times.map((t) => <option key={t} value={t}>{clock(toMin(t))}</option>)}
            </select>
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Note
        <input value={d.note} placeholder="e.g. Shade 5.3, prefers short layers" onChange={(e) => setD({ ...d, note: e.target.value })} className={field} />
      </label>

      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="text-sm">
          <div className="text-muted">{minutes ? `${duration(minutes)} · ends ${clock(toMin(d.time) + minutes)}` : "No service chosen"}</div>
          <div className="text-lg font-extrabold">{money(total)}</div>
        </div>
        <button disabled={busy} onClick={() => save()} className="min-h-12 px-6 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
          {busy ? "Saving…" : d.id ? "Save" : d.walkin ? "Add walk-in" : "Book"}
        </button>
      </div>
    </Sheet>
  );
}
