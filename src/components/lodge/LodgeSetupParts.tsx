"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { loc } from "@/lib/locale";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import type { ConsentForm, RoomExtra } from "@/lib/types";

const field = "min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white";

const EXTRA_STARTERS = [
  { name: "Extra bed", price: 500, per_night: true },
  { name: "Extra mattress", price: 300, per_night: true },
  { name: "Extra fan", price: 100, per_night: true },
  { name: "Room heater", price: 200, per_night: true },
  { name: "Airport pickup", price: 800, per_night: false },
  { name: "Early check-in", price: 500, per_night: false },
];

/** Extras the front desk can add to a room: name, price, a night or once, how many you own. */
export function ExtrasSetup() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [list, setList] = useState<RoomExtra[]>([]);
  const [edit, setEdit] = useState<Partial<RoomExtra> | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("room_extras").select("*").eq("restaurant_id", restaurant.id).order("active", { ascending: false }).order("sort");
    setList((data ?? []) as RoomExtra[]);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
  }, [load]);
  const starters = EXTRA_STARTERS.filter((x) => !list.some((l) => l.name.toLowerCase() === x.name.toLowerCase()));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold">Extras</h2>
          <p className="text-sm text-muted">Extra bed, fan, pickup… added to a booking and charged on the room bill.</p>
        </div>
        <button onClick={() => setEdit({ name: "", price: 0, per_night: true })} className="min-h-10 px-3 rounded-xl border border-line bg-white text-sm font-bold flex items-center gap-1 shrink-0"><Plus size={16} aria-hidden /> Extra</button>
      </div>
      {list.length > 0 && (
        <ul className="bg-white rounded-2xl shadow-[var(--shadow-card)] divide-y divide-sand">
          {list.map((x) => (
            <li key={x.id} className={`flex items-center gap-3 px-4 py-3 ${x.active ? "" : "opacity-50"}`}>
              <span className="flex-1 min-w-0">
                <span className="font-bold block">{x.name}{!x.active && " (hidden)"}</span>
                <span className="text-sm text-muted">{money(x.price)} {x.per_night ? "a night" : "once"}{x.stock != null ? ` · you have ${x.stock}` : ""}{x.tax_rate != null ? ` · ${loc().taxName} ${x.tax_rate}%` : ""}</span>
              </span>
              <button aria-label={`Edit ${x.name}`} onClick={() => setEdit(x)} className="size-11 grid place-items-center rounded-xl hover:bg-track"><Pencil size={18} /></button>
            </li>
          ))}
        </ul>
      )}
      {starters.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {starters.map((x) => (
            <button key={x.name} onClick={() => setEdit(x)} className="min-h-10 px-3 rounded-full border border-dashed border-line text-sm font-bold">+ {x.name}</button>
          ))}
        </div>
      )}
      {edit && <ExtraSheet x={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </section>
  );
}

function ExtraSheet({ x, onClose, onSaved }: { x: Partial<RoomExtra>; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [name, setName] = useState(x.name ?? "");
  const [price, setPrice] = useState(String(x.price ?? ""));
  const [perNight, setPerNight] = useState(x.per_night ?? true);
  const [stock, setStock] = useState(x.stock == null ? "" : String(x.stock));
  const [tax, setTax] = useState(x.tax_rate == null ? "" : String(x.tax_rate));
  const [error, setError] = useState("");
  async function save(active?: boolean) {
    const { error } = await supabase.rpc("save_room_extra", {
      p_restaurant: restaurant.id, p_id: x.id ?? null,
      p_info: { name, price: Number(price) || 0, per_night: perNight, stock: stock === "" ? "" : Number(stock), tax_rate: tax, ...(active === undefined ? {} : { active }) },
    });
    if (error) setError(errorText(error)); else onSaved();
  }
  return (
    <Sheet title={x.id ? "Edit extra" : "New extra"} onClose={onClose}>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Price<input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} /></label>
      <div role="radiogroup" aria-label="Charged" className="grid grid-cols-2 gap-1 bg-track rounded-xl p-1">
        {[true, false].map((v) => (
          <button key={String(v)} role="radio" aria-checked={perNight === v} onClick={() => setPerNight(v)} className={`min-h-10 rounded-lg text-sm font-bold ${perNight === v ? "bg-white shadow-[var(--shadow-card)]" : "text-muted"}`}>{v ? "Every night" : "Once"}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">How many you have<input value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ""))} placeholder="No limit" inputMode="numeric" className={field} /></label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">{loc().taxName}
          <select value={tax} onChange={(e) => setTax(e.target.value)} className={field}>
            <option value="">Same as room</option>
            {(loc().taxName === "VAT" ? [0, 5] : [0, 5, 12, 18]).map((r) => <option key={r} value={r}>{r}%</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted">With a number, the desk cannot give out more than you have on the same night.</p>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button onClick={() => save()} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold">Save</button>
      {x.id && <button onClick={() => save(!x.active)} className="min-h-11 text-sm font-bold text-muted">{x.active ? "Stop offering this" : "Offer this again"}</button>}
    </Sheet>
  );
}

const FORM_STARTERS = [
  { title: "House rules", body: "1. Check-in from 12 noon, check-out by 11 am.\n2. Smoking is not allowed inside the rooms.\n3. Visitors must register at the front desk.\n4. Loud music after 10 pm is not allowed.\n5. The hotel is not responsible for valuables left in the room.\n\nI have read the house rules and agree to follow them during my stay." },
  { title: "ID and guest details consent", body: "I confirm that the ID and details I have given are true. I agree that the hotel may keep a copy of my ID and share my details with the police or government where the law requires it (for example Form C for foreign guests). The hotel will not use my details for any other purpose." },
  { title: "Damage and loss", body: "I agree to pay for any damage to the room, furniture or fittings, or for any missing items, caused by me or my guests during the stay. The amount will be added to my bill at check-out." },
  { title: "Pool and activities waiver", body: "I understand that the pool, gym and outdoor activities are used at my own risk. Children must be with an adult at all times. I will follow the safety rules and the staff's instructions. The hotel is not responsible for injury caused by not following these rules." },
];

/** The forms a guest reads and signs online before check-in. */
export function ConsentSetup() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [list, setList] = useState<ConsentForm[]>([]);
  const [edit, setEdit] = useState<Partial<ConsentForm> | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("consent_forms").select("*").eq("restaurant_id", restaurant.id).order("active", { ascending: false }).order("sort");
    setList((data ?? []) as ConsentForm[]);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
  }, [load]);
  const starters = FORM_STARTERS.filter((x) => !list.some((l) => l.title.toLowerCase() === x.title.toLowerCase()));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold">Consent forms</h2>
          <p className="text-sm text-muted">Sent to the guest by WhatsApp; they read, tick and sign on their phone. Check-in waits for the required ones.</p>
        </div>
        <button onClick={() => setEdit({ title: "", body: "", needs_signature: true, required: true })} className="min-h-10 px-3 rounded-xl border border-line bg-white text-sm font-bold flex items-center gap-1 shrink-0"><Plus size={16} aria-hidden /> Form</button>
      </div>
      {list.length > 0 && (
        <ul className="bg-white rounded-2xl shadow-[var(--shadow-card)] divide-y divide-sand">
          {list.map((f) => (
            <li key={f.id} className={`flex items-center gap-3 px-4 py-3 ${f.active ? "" : "opacity-50"}`}>
              <span className="flex-1 min-w-0">
                <span className="font-bold block truncate">{f.title}{!f.active && " (off)"}</span>
                <span className="text-sm text-muted">{f.required ? "Needed before check-in" : "Optional"} · {f.needs_signature ? "Signature" : "Tick and name"}</span>
              </span>
              <button aria-label={`Edit ${f.title}`} onClick={() => setEdit(f)} className="size-11 grid place-items-center rounded-xl hover:bg-track"><Pencil size={18} /></button>
            </li>
          ))}
        </ul>
      )}
      {starters.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <span className="text-xs font-bold text-muted w-full">Start from a sample (edit it to fit your hotel):</span>
          {starters.map((x) => (
            <button key={x.title} onClick={() => setEdit({ ...x, needs_signature: true, required: true })} className="min-h-10 px-3 rounded-full border border-dashed border-line text-sm font-bold">+ {x.title}</button>
          ))}
        </div>
      )}
      {edit && <FormSheet f={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </section>
  );
}

function FormSheet({ f, onClose, onSaved }: { f: Partial<ConsentForm>; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [title, setTitle] = useState(f.title ?? "");
  const [body, setBody] = useState(f.body ?? "");
  const [sig, setSig] = useState(f.needs_signature ?? true);
  const [req, setReq] = useState(f.required ?? true);
  const [error, setError] = useState("");
  async function save(active?: boolean) {
    const { error } = await supabase.rpc("save_consent_form", {
      p_restaurant: restaurant.id, p_id: f.id ?? null,
      p_info: { title, body, needs_signature: sig, required: req, ...(active === undefined ? {} : { active }) },
    });
    if (error) setError(errorText(error)); else onSaved();
  }
  return (
    <Sheet title={f.id ? "Edit form" : "New form"} onClose={onClose}>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Title<input value={title} onChange={(e) => setTitle(e.target.value)} className={field} /></label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Text the guest reads
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="rounded-xl border border-line p-3 text-[15px] text-ink bg-white leading-relaxed" />
      </label>
      <label className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" checked={sig} onChange={(e) => setSig(e.target.checked)} className="size-5 accent-[var(--color-brand)]" />Guest signs with a finger (otherwise tick and type name)</label>
      <label className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" checked={req} onChange={(e) => setReq(e.target.checked)} className="size-5 accent-[var(--color-brand)]" />Must be signed before check-in</label>
      {f.id && <p className="text-xs text-muted">Guests who already signed keep the wording they signed.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button onClick={() => save()} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold">Save</button>
      {f.id && <button onClick={() => save(!f.active)} className="min-h-11 text-sm font-bold text-muted">{f.active ? "Turn this form off" : "Turn this form on"}</button>}
    </Sheet>
  );
}
