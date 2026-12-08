"use client";

import { useEffect, useState } from "react";
import { Search, UserPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { ageText, type PatientRow } from "@/lib/clinic-data";
import { btnLine, btnMain, field, labelCls } from "@/components/clinic/ui";

/** A search typed by staff, made safe for a PostgREST "or" filter. */
function like(s: string) {
  return `%${s.replace(/[%_\\,()."':*]/g, " ").trim().replace(/\s+/g, "%")}%`;
}

export function NewPatientForm({ restaurantId, initialName = "", onSaved, onCancel }: { restaurantId: string; initialName?: string; onSaved: (p: PatientRow) => void; onCancel?: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [f, setF] = useState({ name: initialName, phone: "", sex: "", age: "", allergy: "", alert: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return toast("Enter the patient's name.", "error");
    const age = f.age.trim() ? Number(f.age) : null;
    if (age != null && (!Number.isInteger(age) || age < 0 || age > 130)) return toast("Age must be 0 to 130.", "error");
    setBusy(true);
    const { data, error } = await supabase
      .from("clinic_patients")
      .insert({ restaurant_id: restaurantId, code: "", name: f.name.trim(), phone: f.phone.trim() || null, sex: f.sex || null, age_years: age, allergy: f.allergy.trim(), alert: f.alert.trim() })
      .select("*")
      .single();
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${data.name} added · ${data.code}`);
    onSaved(data as PatientRow);
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <label className={labelCls}>Name<input autoFocus value={f.name} onChange={set("name")} className={field} maxLength={80} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className={labelCls}>Mobile<input value={f.phone} onChange={set("phone")} inputMode="tel" className={field} maxLength={20} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className={labelCls}>Sex
            <select value={f.sex} onChange={set("sex")} className={field}><option value="">—</option><option value="F">F</option><option value="M">M</option><option value="O">Other</option></select>
          </label>
          <label className={labelCls}>Age<input value={f.age} onChange={set("age")} inputMode="numeric" className={field} maxLength={3} /></label>
        </div>
      </div>
      <label className={labelCls}>Allergy<input value={f.allergy} onChange={set("allergy")} placeholder="None" className={field} maxLength={200} /></label>
      <label className={labelCls}>Medical alert<input value={f.alert} onChange={set("alert")} placeholder="Diabetes, BP, pregnancy…" className={field} maxLength={200} /></label>
      <div className="flex gap-2 justify-end">
        {onCancel && <button type="button" onClick={onCancel} className={btnLine}>Back</button>}
        <button disabled={busy} className={btnMain}>{busy ? "Saving…" : "Save patient"}</button>
      </div>
    </form>
  );
}

/** Find a patient by name, mobile or patient number, or add a new one. */
export function PatientPicker({ restaurantId, onPick }: { restaurantId: string; onPick: (p: PatientRow) => void }) {
  const supabase = supabaseBrowser();
  const [q, setQ] = useState("");
  const [list, setList] = useState<PatientRow[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let alive = true;
    const s = q.trim();
    const t = setTimeout(async () => {
      let query = supabase.from("clinic_patients").select("*").eq("restaurant_id", restaurantId).order("created_at", { ascending: false }).limit(8);
      if (s) {
        const digits = s.replace(/\D/g, "");
        const parts = [`name.ilike.${like(s)}`, `code.ilike.${like(s)}`];
        if (digits.length >= 3) parts.push(`phone.ilike.${like(digits)}`);
        query = query.or(parts.join(","));
      }
      const { data } = await query;
      if (alive) setList((data ?? []) as PatientRow[]);
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, supabase, restaurantId]);

  if (adding) return <NewPatientForm restaurantId={restaurantId} initialName={/\d/.test(q) ? "" : q} onSaved={onPick} onCancel={() => setAdding(false)} />;

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 min-h-11 px-3 rounded-xl ring-1 ring-line">
        <Search size={16} className="text-muted" aria-hidden />
        <span className="sr-only">Find patient</span>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or patient no." className="flex-1 min-w-0 bg-transparent outline-none" />
      </label>
      <ul className="flex flex-col max-h-72 overflow-auto">
        {list.map((p) => (
          <li key={p.id}>
            <button onClick={() => onPick(p)} className="w-full text-left flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-sand">
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{p.name}</span>
                <span className="block text-xs text-muted truncate">{[p.code, ageText(p), p.phone].filter(Boolean).join(" · ")}</span>
              </span>
              {p.allergy && <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">Allergy</span>}
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="text-sm text-muted px-2 py-3">No match.</li>}
      </ul>
      <button onClick={() => setAdding(true)} className={btnLine}><UserPlus size={16} aria-hidden /> New patient</button>
    </div>
  );
}
