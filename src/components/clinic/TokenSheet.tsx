"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText } from "@/lib/format";
import { ageText, clock12, doctorSlots, niceDate, useTokens, type DoctorRow, type PatientRow, type TokenRow } from "@/lib/clinic-data";
import { PatientPicker } from "@/components/clinic/PatientPicker";
import { btnLine, btnMain, field, labelCls } from "@/components/clinic/ui";

/**
 * Walk-in token (no time) or appointment (with a time) for a patient.
 * `day` is the clinic's date; `taken` are the day's tokens, used to hide booked times.
 */
export function TokenSheet({
  restaurantId, doctors, day, today, mode, taken, presetDoctor, presetSlot, presetPatient, onClose, onDone,
}: {
  restaurantId: string;
  doctors: DoctorRow[];
  day: string;
  today: string;
  mode: "walkin" | "appointment";
  taken: TokenRow[];
  presetDoctor?: string;
  presetSlot?: string;
  presetPatient?: PatientRow;
  onClose: () => void;
  onDone: (token: string) => void;
}) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [patient, setPatient] = useState<PatientRow | null>(presetPatient ?? null);
  const [doctor, setDoctor] = useState(presetDoctor ?? doctors[0]?.id ?? "");
  const [slot, setSlot] = useState(presetSlot ?? "");
  const [source, setSource] = useState<"desk" | "phone" | "walkin">(mode === "walkin" ? "walkin" : "phone");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [chosenDay, setChosenDay] = useState(day);
  const { tokens: dayTokens } = useTokens(restaurantId, chosenDay);
  const doc = doctors.find((d) => d.id === doctor);

  const free = useMemo(() => {
    if (!doc || mode === "walkin") return [];
    const list = chosenDay === day && taken.length ? taken : dayTokens ?? [];
    const used = new Set(list.filter((t) => t.doctor_id === doc.id && t.slot && t.status !== "cancelled" && t.status !== "noshow").map((t) => t.slot));
    const now = new Date();
    const nowHm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    return doctorSlots(doc, chosenDay).filter((s) => !used.has(s) && (chosenDay !== today || s > nowHm));
  }, [doc, chosenDay, day, today, taken, dayTokens, mode]);

  useEffect(() => {
    if (mode === "appointment" && slot && !free.includes(slot) && !(slot === presetSlot && chosenDay === day)) setSlot("");
  }, [free, slot, mode, presetSlot, chosenDay, day]);

  async function save() {
    if (!patient) return toast("Pick a patient.", "error");
    if (!doc) return toast("Pick a doctor.", "error");
    if (mode === "appointment" && !slot) return toast("Pick a time.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("clinic_issue_token", {
      p_doctor: doc.id, p_patient: patient.id, p_day: chosenDay, p_slot: mode === "appointment" ? slot : null, p_source: source, p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const t = data as TokenRow;
    toast(mode === "walkin" ? `Token ${t.token} for ${patient.name}` : `${patient.name} booked · ${niceDate(chosenDay)} ${clock12(slot)} · ${t.token}`);
    onDone(t.token);
  }

  return (
    <Sheet title={mode === "walkin" ? "Walk-in token" : `Book · ${niceDate(chosenDay)}`} onClose={onClose}>
      {!patient ? (
        <PatientPicker restaurantId={restaurantId} onPick={setPatient} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 rounded-2xl bg-sand px-3 py-2.5">
            <div className="flex-1 min-w-0">
              <div className="font-bold truncate">{patient.name}</div>
              <div className="text-xs text-muted">{[patient.code, ageText(patient), patient.phone].filter(Boolean).join(" · ")}</div>
            </div>
            <button onClick={() => setPatient(null)} className="text-sm font-bold text-brand">Change</button>
          </div>
          {patient.allergy && <div className="rounded-xl bg-rose-100 text-rose-800 text-sm font-bold px-3 py-2">Allergy: {patient.allergy}</div>}
          <label className={labelCls}>Doctor
            <select value={doctor} onChange={(e) => setDoctor(e.target.value)} className={field}>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialty ? ` · ${d.specialty}` : ""}</option>)}
            </select>
          </label>
          {mode === "appointment" && (
            <label className={labelCls}>Day<input type="date" value={chosenDay} min={today} onChange={(e) => e.target.value && setChosenDay(e.target.value)} className={field} /></label>
          )}
          {mode === "appointment" && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-ink-2">Time</span>
              {free.length === 0 && !(presetSlot && chosenDay === day) ? (
                <p className="text-sm text-muted">No free time for this doctor on this day.</p>
              ) : (
                <div className="grid grid-cols-4 gap-1.5 max-h-48 overflow-auto">
                  {(presetSlot && chosenDay === day && !free.includes(presetSlot) ? [presetSlot, ...free] : free).map((s) => (
                    <button key={s} type="button" onClick={() => setSlot(s)} aria-pressed={slot === s} className={`min-h-10 rounded-lg text-sm font-bold ring-1 ${slot === s ? "bg-brand text-white ring-brand" : "bg-white ring-line"}`}>
                      {clock12(s).replace(" AM", "").replace(" PM", "")}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-2 text-sm">
                {(["phone", "desk"] as const).map((s) => (
                  <label key={s} className="inline-flex items-center gap-1.5"><input type="radio" checked={source === s} onChange={() => setSource(s)} className="accent-brand" />{s === "phone" ? "Phone call" : "At the desk"}</label>
                ))}
              </div>
            </div>
          )}
          <label className={labelCls}>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Tooth pain, follow-up, check-up…" className={field} maxLength={120} /></label>
          <div className="flex gap-2 justify-end">
            <button onClick={onClose} className={btnLine}>Cancel</button>
            <button onClick={save} disabled={busy} className={btnMain}>{busy ? "Saving…" : mode === "walkin" ? "Give token" : "Book"}</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
