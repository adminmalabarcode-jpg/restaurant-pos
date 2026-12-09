"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { SHARE_RULES, TONES, WEEKDAYS, type DoctorRow, type ShareRule } from "@/lib/clinic-data";
import { Section, btnLine, btnMain, field, labelCls } from "@/components/clinic/ui";

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIME = /^\d{2}:\d{2}$/;

type Login = { user_id: string; label: string };

/** Add or edit a doctor: login, specialty, timings, fee and share. */
export function DoctorForm({ restaurantId, doctor, taken, onSaved, onCancel }: { restaurantId: string; doctor?: DoctorRow; taken: DoctorRow[]; onSaved: () => void; onCancel?: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [logins, setLogins] = useState<Login[]>([]);
  const usedPrefixes = taken.filter((d) => d.id !== doctor?.id).map((d) => d.prefix);
  const nextPrefix = "ABCDEFGHJKLMNPRSTUVWXYZ".split("").find((c) => !usedPrefixes.includes(c)) ?? "Z";
  const [f, setF] = useState({
    name: doctor?.name ?? "",
    specialty: doctor?.specialty ?? "",
    reg_no: doctor?.reg_no ?? "",
    room: doctor?.room ?? "",
    prefix: doctor?.prefix ?? nextPrefix,
    fee: doctor ? String(doctor.fee) : "",
    follow_up_days: String(doctor?.follow_up_days ?? 7),
    share_rule: (doctor?.share_rule ?? "salaried") as ShareRule,
    share_value: doctor ? String(doctor.share_value) : "",
    user_id: doctor?.user_id ?? "",
    m1: doctor?.sessions?.[0]?.[0] ?? "09:00",
    m2: doctor?.sessions?.[0]?.[1] ?? "13:00",
    e1: doctor?.sessions?.[1]?.[0] ?? "16:00",
    e2: doctor?.sessions?.[1]?.[1] ?? "20:00",
    evening: doctor ? (doctor.sessions?.length ?? 0) > 1 : true,
    slot_minutes: String(doctor?.slot_minutes ?? 15),
    max_walkins: String(doctor?.max_walkins ?? 15),
    online: doctor?.online ?? true,
    tone: doctor?.tone ?? TONES[taken.length % TONES.length][0],
  });
  const [days, setDays] = useState<number[]>(doctor?.days ?? [1, 2, 3, 4, 5, 6]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    supabase
      .from("staff_members")
      .select("user_id, email, display_name, title, role")
      .eq("restaurant_id", restaurantId)
      .eq("active", true)
      .then(({ data }) => setLogins((data ?? []).map((s: { user_id: string; email: string | null; display_name: string | null; title: string | null }) => ({ user_id: s.user_id, label: `${s.display_name || s.email || "Login"}${s.title ? ` · ${s.title}` : ""}` }))));
  }, [supabase, restaurantId]);

  async function save() {
    if (!f.name.trim()) return toast("Enter the doctor's name.", "error");
    const prefix = f.prefix.trim().toUpperCase();
    if (!/^[A-Z]{1,2}$/.test(prefix)) return toast("Token prefix is one or two letters.", "error");
    if (usedPrefixes.includes(prefix)) return toast(`Prefix ${prefix} is used by another doctor.`, "error");
    if (days.length === 0) return toast("Pick at least one OPD day.", "error");
    const sessions: [string, string][] = [[f.m1, f.m2], ...(f.evening ? [[f.e1, f.e2] as [string, string]] : [])];
    if (sessions.some(([a, b]) => !TIME.test(a) || !TIME.test(b) || a >= b)) return toast("Check the timings: start must be before end.", "error");
    const fee = Number(f.fee || 0);
    const share = Number(f.share_value || 0);
    if (!(fee >= 0) || !(share >= 0)) return toast("Fee and share must be numbers.", "error");
    const row = {
      restaurant_id: restaurantId,
      name: f.name.trim(),
      specialty: f.specialty.trim(),
      reg_no: f.reg_no.trim(),
      room: f.room.trim(),
      prefix,
      fee,
      follow_up_days: Number(f.follow_up_days),
      share_rule: f.share_rule,
      share_value: f.share_rule === "salaried" ? 0 : share,
      user_id: f.user_id || null,
      days,
      sessions,
      slot_minutes: Number(f.slot_minutes),
      max_walkins: Math.max(0, Math.min(200, Number(f.max_walkins) || 0)),
      online: f.online,
      tone: f.tone,
      sort: doctor?.sort ?? taken.length,
    };
    setBusy(true);
    const { error } = doctor
      ? await supabase.from("clinic_doctors").update(row).eq("id", doctor.id)
      : await supabase.from("clinic_doctors").insert(row);
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(doctor ? "Doctor saved" : `${row.name} added · tokens ${prefix}-01, ${prefix}-02…`);
    onSaved();
  }

  return (
    <Section title={doctor ? `Edit ${doctor.name}` : "New doctor"} className="ring-2 ring-brand">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <label className={labelCls}>Name<input value={f.name} onChange={set("name")} placeholder="Dr. full name" className={field} maxLength={80} /></label>
        <label className={labelCls}>Specialty<input value={f.specialty} onChange={set("specialty")} list="clinic-specialties" placeholder="General dentist" className={field} maxLength={60} /></label>
        <datalist id="clinic-specialties">
          {["General dentist", "Orthodontist", "Endodontist", "Oral surgeon", "Pedodontist", "General physician", "Pediatrician", "Gynecologist", "Dermatologist", "Ophthalmologist", "ENT surgeon", "Orthopedic surgeon", "Physiotherapist"].map((s) => <option key={s} value={s} />)}
        </datalist>
        <label className={labelCls}>Medical reg. no.<input value={f.reg_no} onChange={set("reg_no")} placeholder="Printed on prescriptions" className={field} maxLength={40} /></label>
        <label className={labelCls}>Consultation fee (₹)<input value={f.fee} onChange={set("fee")} inputMode="decimal" className={field} /></label>
        <label className={labelCls}>Free follow-up within
          <select value={f.follow_up_days} onChange={set("follow_up_days")} className={field}><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="0">No free follow-up</option></select>
        </label>
        <label className={labelCls}>Login for this doctor
          <select value={f.user_id} onChange={set("user_id")} className={field}>
            <option value="">No login yet</option>
            {logins.map((l) => <option key={l.user_id} value={l.user_id}>{l.label}</option>)}
          </select>
        </label>
        <label className={labelCls}>Doctor share
          <select value={f.share_rule} onChange={set("share_rule")} className={field}>{SHARE_RULES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
        </label>
        {f.share_rule !== "salaried" && (
          <label className={labelCls}>{f.share_rule === "per_patient" ? "Amount per patient (₹)" : "Share (%)"}<input value={f.share_value} onChange={set("share_value")} inputMode="decimal" className={field} /></label>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className={labelCls}>Token prefix<input value={f.prefix} onChange={set("prefix")} maxLength={2} className={`${field} uppercase`} /></label>
          <label className={labelCls}>Room<input value={f.room} onChange={set("room")} placeholder="Room 1" className={field} maxLength={30} /></label>
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-ink-2 mb-2">OPD days</legend>
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map((d) => {
            const on = days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])} className={`min-w-[52px] min-h-11 rounded-xl text-sm font-bold ring-1 ${on ? "bg-brand text-white ring-brand" : "bg-white ring-line text-ink-2"}`}>
                {WEEKDAYS[d]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-3 items-end">
        <label className={labelCls}>Morning from<input type="time" value={f.m1} onChange={set("m1")} className={`${field} w-32`} /></label>
        <label className={labelCls}>to<input type="time" value={f.m2} onChange={set("m2")} className={`${field} w-32`} /></label>
        <label className="flex items-center gap-2 text-sm font-semibold min-h-11"><input type="checkbox" checked={f.evening} onChange={(e) => setF({ ...f, evening: e.target.checked })} className="size-5 accent-brand" />Evening</label>
        {f.evening && (
          <>
            <label className={labelCls}>Evening from<input type="time" value={f.e1} onChange={set("e1")} className={`${field} w-32`} /></label>
            <label className={labelCls}>to<input type="time" value={f.e2} onChange={set("e2")} className={`${field} w-32`} /></label>
          </>
        )}
        <label className={labelCls}>Slot<select value={f.slot_minutes} onChange={set("slot_minutes")} className={`${field} w-28`}><option value="10">10 min</option><option value="15">15 min</option><option value="20">20 min</option><option value="30">30 min</option></select></label>
        <label className={labelCls}>Walk-ins / session<input value={f.max_walkins} onChange={set("max_walkins")} inputMode="numeric" className={`${field} w-28`} /></label>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <span className="text-sm font-semibold text-ink-2">Colour</span>
        <div className="flex gap-2">
          {TONES.map(([t, ink]) => (
            <button key={t} type="button" aria-label={`Colour ${t}`} aria-pressed={f.tone === t} onClick={() => setF({ ...f, tone: t })} style={{ background: t, color: ink }} className={`size-9 rounded-full font-extrabold text-xs ring-2 ${f.tone === t ? "ring-ink" : "ring-transparent"}`}>Aa</button>
          ))}
        </div>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.online} onChange={(e) => setF({ ...f, online: e.target.checked })} className="size-5 accent-brand" />Show on the online booking page</label>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <button onClick={onCancel} className={btnLine}>Cancel</button>}
        <button onClick={save} disabled={busy} className={btnMain}>{busy ? "Saving…" : doctor ? "Save" : "Add doctor"}</button>
      </div>
    </Section>
  );
}
