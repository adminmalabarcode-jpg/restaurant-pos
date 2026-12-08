"use client";

import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { SAMPLE_DOCTORS } from "@/lib/clinic";

const SLOTS = ["9:00", "9:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "4:00", "4:30", "5:00", "5:30"];
const TAKEN = ["9:30", "10:30", "4:30"];

/** Patient's booking page for a clinic: doctor → day → time → name and WhatsApp. */
export default function VisitPage() {
  const days = useMemo(
    () => Array.from({ length: 6 }, (_, i) => new Date(Date.now() + i * 86_400_000)),
    [],
  );
  const [doc, setDoc] = useState(SAMPLE_DOCTORS[0].id);
  const [day, setDay] = useState(0);
  const [slot, setSlot] = useState("11:30");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState(false);
  const d = SAMPLE_DOCTORS.find((x) => x.id === doc)!;
  const when = `${days[day].toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}, ${slot}`;

  if (done) {
    return (
      <main className="min-h-screen grid place-items-center p-6 bg-sand">
        <div className="w-full max-w-sm bg-white rounded-[24px] p-6 flex flex-col items-center text-center gap-3">
          <CheckCircle2 size={48} className="text-[#0B6E6E]" aria-hidden />
          <h1 className="font-display text-xl font-extrabold">Booked</h1>
          <p className="text-sm text-muted">{d.name} · {when}. Your token number comes on WhatsApp a day before.</p>
          <button onClick={() => setDone(false)} className="min-h-11 px-4 rounded-xl ring-1 ring-line font-bold">Book another</button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-sand flex flex-col">
      <header className="bg-[#0B6E6E] text-white px-5 py-5">
        <div className="max-w-md mx-auto flex items-center gap-3">
          <span className="size-11 rounded-xl bg-white text-[#0B6E6E] grid place-items-center font-extrabold">+</span>
          <div><h1 className="font-bold text-lg">Book an appointment</h1><p className="text-sm text-[#CFE7E6]">Sample clinic page · preview</p></div>
        </div>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && phone.replace(/\D/g, "").length >= 10) setDone(true);
        }}
        className="flex-1 w-full max-w-md mx-auto p-4 flex flex-col gap-4"
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">1 · Doctor</legend>
          {SAMPLE_DOCTORS.map((x) => (
            <button type="button" key={x.id} onClick={() => setDoc(x.id)} aria-pressed={doc === x.id} className={`flex items-center gap-3 p-3 rounded-2xl bg-white text-left ring-2 ${doc === x.id ? "ring-[#0B6E6E]" : "ring-transparent"}`}>
              <span style={{ background: x.tone, color: x.ink }} className="size-10 rounded-full grid place-items-center font-extrabold text-sm">{x.initials}</span>
              <span className="flex-1"><span className="block font-bold">{x.name}</span><span className="block text-xs text-muted">{x.specialty}</span></span>
              <span className="text-sm font-bold text-[#0B6E6E]">₹{x.fee}</span>
            </button>
          ))}
        </fieldset>
        <fieldset>
          <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">2 · Day</legend>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {days.map((x, i) => (
              <button type="button" key={i} onClick={() => setDay(i)} aria-pressed={day === i} className={`min-w-[56px] min-h-14 rounded-xl flex flex-col items-center justify-center ring-1 ${day === i ? "bg-[#0E1B22] text-white ring-[#0E1B22]" : "bg-white ring-line"}`}>
                <span className="text-[11px]">{x.toLocaleDateString("en-IN", { weekday: "short" })}</span>
                <span className="font-extrabold">{x.getDate()}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">3 · Time</legend>
          <div className="grid grid-cols-4 gap-1.5">
            {SLOTS.map((t) => {
              const off = TAKEN.includes(t);
              return (
                <button type="button" key={t} disabled={off} onClick={() => setSlot(t)} aria-pressed={slot === t} className={`min-h-11 rounded-xl text-sm font-bold ring-1 ${slot === t ? "bg-[#0B6E6E] text-white ring-[#0B6E6E]" : off ? "bg-sand text-muted line-through ring-line" : "bg-white ring-line"}`}>
                  {t}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} required className="min-h-11 rounded-xl border border-line bg-white px-3 text-base text-ink" /></label>
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">WhatsApp<input value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" placeholder="+91" className="min-h-11 rounded-xl border border-line bg-white px-3 text-base text-ink" /></label>
        </div>
        <button className="mt-auto min-h-[52px] rounded-2xl bg-[#0B6E6E] text-white font-extrabold">Confirm · {when}</button>
      </form>
    </main>
  );
}
