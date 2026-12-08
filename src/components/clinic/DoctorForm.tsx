"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { Section, btnLine, btnMain, field, labelCls } from "@/components/clinic/ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Doctors: login, specialty, timings, fee and share. */
export function DoctorForm({ onSaved }: { onSaved?: () => void }) {
  const { toast } = useNotify();
  const [days, setDays] = useState<string[]>(DAYS.slice(0, 6));
  const [online, setOnline] = useState(true);
  return (
    <Section title="New doctor" className="ring-2 ring-brand">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <label className={labelCls}>Name<input placeholder="Dr. full name" className={field} /></label>
        <label className={labelCls}>Specialty
          <select className={field}><option>General dentist</option><option>Orthodontist</option><option>Endodontist</option><option>Oral surgeon</option><option>General physician</option><option>Pediatrician</option><option>Gynecologist</option></select>
        </label>
        <label className={labelCls}>Medical reg. no.<input placeholder="Printed on prescriptions" className={field} /></label>
        <label className={labelCls}>WhatsApp no. (login)<input inputMode="tel" placeholder="+91" className={field} /></label>
        <label className={labelCls}>Consultation fee (₹)<input inputMode="numeric" className={field} /></label>
        <label className={labelCls}>Free follow-up within
          <select className={field}><option>7 days</option><option>14 days</option><option>No free follow-up</option></select>
        </label>
        <label className={labelCls}>Doctor share
          <select className={field}><option>Salaried (no share)</option><option>% of consultation</option><option>% of procedures</option><option>% after lab cost</option><option>Fixed per patient</option></select>
        </label>
        <label className={labelCls}>Token prefix<input maxLength={2} placeholder="D" className={field} /></label>
        <label className={labelCls}>Room<input placeholder="Room 1" className={field} /></label>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-ink-2 mb-2">OPD days</legend>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((d) => {
            const on = days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])} className={`min-w-[52px] min-h-11 rounded-xl text-sm font-bold ring-1 ${on ? "bg-brand text-white ring-brand" : "bg-white ring-line text-ink-2"}`}>
                {d}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <label className={labelCls}>Morning<input defaultValue="09:00 – 13:00" className={`${field} w-40`} /></label>
        <label className={labelCls}>Evening<input defaultValue="16:00 – 20:00" className={`${field} w-40`} /></label>
        <label className={labelCls}>Slot length<select className={`${field} w-32`}><option>15 min</option><option>20 min</option><option>30 min</option></select></label>
        <label className={labelCls}>Max walk-ins / session<input defaultValue="15" inputMode="numeric" className={`${field} w-32`} /></label>
      </div>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} className="size-5 accent-brand" />Show on the online booking page</label>
      <div className="flex flex-wrap justify-end gap-2">
        <button onClick={() => toast("Saved. Add the next doctor.")} className={btnLine}>Save &amp; add another</button>
        <button onClick={() => { toast("Saved. Login link sent on WhatsApp."); onSaved?.(); }} className={btnMain}><Send size={16} aria-hidden /> Save &amp; send login</button>
      </div>
    </Section>
  );
}
