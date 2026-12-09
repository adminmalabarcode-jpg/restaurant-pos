"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, MapPin, Phone } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

interface Info {
  name: string;
  address: string | null;
  phone: string | null;
  logo_url: string | null;
  brand_color: string;
  today: string;
  max_days: number;
  doctors: { id: string; name: string; specialty: string; fee: number; tone: string; days: number[] }[];
}

const INK: Record<string, string> = { "#cfe7e6": "#084F4F", "#fbe6cf": "#8A4307", "#e4e6f7": "#33388A", "#f3e8b5": "#5E4806", "#fce1e1": "#9B1C1C", "#dcefd8": "#24572A" };
const addDays = (day: string, n: number) => {
  const d = new Date(day + "T00:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const clock = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const initials = (n: string) => {
  const w = n.replace(/^dr\.?\s+/i, "").trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase();
};

/** Patient's booking page for a clinic: doctor → day → time → name and mobile. */
export default function VisitPage() {
  const supabase = supabaseBrowser();
  const { slug } = useParams<{ slug: string }>();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [doc, setDoc] = useState("");
  const [day, setDay] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slot, setSlot] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ token: string; day: string; slot: string; doctor: string } | null>(null);

  useEffect(() => {
    supabase.rpc("clinic_booking_info", { p_slug: slug }).then(({ data }) => {
      const i = (data as Info | null) ?? null;
      setInfo(i);
      if (i?.doctors.length) setDoc(i.doctors[0].id);
      if (i) setDay(i.today);
    });
  }, [supabase, slug]);

  const doctor = info?.doctors.find((d) => d.id === doc);
  const days = useMemo(() => {
    if (!info || !doctor) return [];
    return Array.from({ length: Math.min(info.max_days, 30) }, (_, i) => addDays(info.today, i))
      .filter((d) => doctor.days.includes(new Date(d + "T00:00:00").getDay()))
      .slice(0, 14);
  }, [info, doctor]);

  useEffect(() => {
    if (days.length && !days.includes(day)) setDay(days[0]);
  }, [days, day]);

  useEffect(() => {
    if (!doc || !day) return;
    let alive = true;
    setSlots(null);
    setSlot("");
    supabase.rpc("clinic_booking_slots", { p_slug: slug, p_doctor: doc, p_day: day }).then(({ data }) => {
      if (alive) setSlots((data as string[] | null) ?? []);
    });
    return () => { alive = false; };
  }, [supabase, slug, doc, day]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!slot) return setErr("Pick a time.");
    setBusy(true);
    const { data, error } = await supabase.rpc("clinic_book", { p_slug: slug, p_doctor: doc, p_day: day, p_slot: slot, p_name: name, p_phone: phone });
    setBusy(false);
    if (error) {
      setErr(errorText(error));
      supabase.rpc("clinic_booking_slots", { p_slug: slug, p_doctor: doc, p_day: day }).then(({ data: s }) => setSlots((s as string[] | null) ?? []));
      return;
    }
    setDone(data as { token: string; day: string; slot: string; doctor: string });
  }

  const brand = info?.brand_color || "#0B6E6E";
  if (info === undefined) return <main className="min-h-screen grid place-items-center bg-sand text-muted">Loading…</main>;
  if (info === null)
    return (
      <main className="min-h-screen grid place-items-center p-6 bg-sand">
        <div className="max-w-sm bg-white rounded-[24px] p-6 text-center"><h1 className="font-bold text-lg">Online booking is not open</h1><p className="text-sm text-muted mt-1">Please call the clinic to book.</p></div>
      </main>
    );

  if (done)
    return (
      <main className="min-h-screen grid place-items-center p-6 bg-sand">
        <div className="w-full max-w-sm bg-white rounded-[24px] p-6 flex flex-col items-center text-center gap-3">
          <CheckCircle2 size={48} style={{ color: brand }} aria-hidden />
          <h1 className="font-display text-xl font-extrabold">You&apos;re booked</h1>
          <div className="font-display text-4xl font-extrabold" style={{ color: brand }}>{done.token}</div>
          <p className="text-sm text-muted">{done.doctor} · {new Date(done.day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })} · {clock(done.slot)}</p>
          <p className="text-sm text-muted">Show this token number at the front desk. Please come 10 minutes early.</p>
          {info.phone && <a href={`tel:${info.phone}`} className="min-h-11 px-4 rounded-xl ring-1 ring-line font-bold inline-flex items-center gap-2"><Phone size={16} aria-hidden /> Call the clinic</a>}
        </div>
      </main>
    );

  return (
    <main className="min-h-screen bg-sand flex flex-col">
      <header className="text-white px-5 py-5" style={{ background: brand }}>
        <div className="max-w-md mx-auto flex items-center gap-3">
          {info.logo_url ? <img src={info.logo_url} alt="" className="size-11 rounded-xl bg-white object-cover" /> : <span className="size-11 rounded-xl bg-white/20 grid place-items-center font-extrabold">{initials(info.name)}</span>}
          <div className="min-w-0">
            <h1 className="font-bold text-lg truncate">{info.name}</h1>
            {info.address && <p className="text-sm text-white/80 truncate inline-flex items-center gap-1"><MapPin size={13} aria-hidden />{info.address}</p>}
          </div>
        </div>
      </header>
      {info.doctors.length === 0 ? (
        <p className="p-6 text-center text-muted">No doctors are taking online bookings right now.</p>
      ) : (
        <form onSubmit={book} className="flex-1 w-full max-w-md mx-auto p-4 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">1 · Doctor</legend>
            {info.doctors.map((x) => (
              <button type="button" key={x.id} onClick={() => setDoc(x.id)} aria-pressed={doc === x.id} className="flex items-center gap-3 p-3 rounded-2xl bg-white text-left" style={doc === x.id ? { boxShadow: `0 0 0 2px ${brand}` } : undefined}>
                <span style={{ background: x.tone, color: INK[x.tone.toLowerCase()] ?? "#0E1B22" }} className="size-10 rounded-full grid place-items-center font-extrabold text-sm">{initials(x.name)}</span>
                <span className="flex-1 min-w-0"><span className="block font-bold truncate">{x.name}</span><span className="block text-xs text-muted">{x.specialty}</span></span>
                {Number(x.fee) > 0 && <span className="text-sm font-bold" style={{ color: brand }}>₹{Number(x.fee)}</span>}
              </button>
            ))}
          </fieldset>
          <fieldset>
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">2 · Day</legend>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {days.map((d) => {
                const dt = new Date(d + "T00:00:00");
                const on = d === day;
                return (
                  <button type="button" key={d} onClick={() => setDay(d)} aria-pressed={on} className="min-w-[56px] min-h-14 rounded-xl flex flex-col items-center justify-center ring-1 ring-line" style={on ? { background: "#0E1B22", color: "#fff" } : { background: "#fff" }}>
                    <span className="text-[11px]">{d === info.today ? "Today" : dt.toLocaleDateString("en-IN", { weekday: "short" })}</span>
                    <span className="font-extrabold">{dt.getDate()}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-xs font-extrabold uppercase tracking-wider text-muted mb-2">3 · Time</legend>
            {slots === null ? <p className="text-sm text-muted">Loading times…</p> : slots.length === 0 ? <p className="text-sm text-muted">No free times on this day. Try another day.</p> : (
              <div className="grid grid-cols-4 gap-1.5">
                {slots.map((t) => (
                  <button type="button" key={t} onClick={() => setSlot(t)} aria-pressed={slot === t} className="min-h-11 rounded-xl text-sm font-bold ring-1 ring-line" style={slot === t ? { background: brand, color: "#fff" } : { background: "#fff" }}>
                    {clock(t).replace(" AM", "").replace(" PM", "")}
                  </button>
                ))}
              </div>
            )}
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" className="min-h-11 rounded-xl border border-line bg-white px-3 text-base text-ink" /></label>
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">Mobile<input value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" autoComplete="tel" className="min-h-11 rounded-xl border border-line bg-white px-3 text-base text-ink" /></label>
          </div>
          {err && <p role="alert" className="text-sm font-semibold text-rose-700">{err}</p>}
          <button disabled={busy || !slot} className="mt-auto min-h-[52px] rounded-2xl text-white font-extrabold disabled:opacity-60" style={{ background: brand }}>
            {busy ? "Booking…" : slot ? `Confirm · ${new Date(day + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${clock(slot)}` : "Pick a time"}
          </button>
        </form>
      )}
    </main>
  );
}
