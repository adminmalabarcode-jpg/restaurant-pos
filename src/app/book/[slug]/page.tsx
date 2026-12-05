"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Check, CheckCircle2, Clock, MapPin, Phone, UserRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { applyTheme } from "@/lib/theme";
import { setCountry } from "@/lib/locale";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { errorText, money } from "@/lib/format";
import { addDays, clock, duration, niceDay, toMin } from "@/lib/salon";

interface Info {
  name: string;
  address: string | null;
  phone: string | null;
  logo_url: string | null;
  brand_color: string;
  sidebar_color: string;
  country?: string;
  time_zone?: string;
  today: string;
  booking: { open: string; close: string; days_off: number[]; max_days: number; note: string | null };
  services: { id: string; name: string; price: number; minutes: number; category: string | null; description: string | null }[];
  stylists: { id: string; name: string; photo_url?: string | null }[];
}
interface Done {
  stylist: string;
  starts_at: string;
  minutes: number;
  total: number;
}

export default function BookPage() {
  const supabase = supabaseBrowser();
  const { slug } = useParams<{ slug: string }>();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [picked, setPicked] = useState<string[]>([]);
  const [stylist, setStylist] = useState<string>("");
  const [day, setDay] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    supabase.rpc("booking_info", { p_slug: slug }).then(({ data }: { data: unknown }) => {
      const i = data as Info | null;
      setInfo(i);
      if (i) {
        setCountry(i.country);
        applyTheme(i.brand_color, i.sidebar_color, "light");
        document.title = `Book · ${i.name}`;
        let d = i.today;
        for (let n = 0; n < 7 && i.booking.days_off.includes(new Date(`${d}T12:00:00Z`).getUTCDay()); n++) d = addDays(d, 1);
        setDay(d);
      }
    });
  }, [supabase, slug]);

  const chosen = info?.services.filter((s) => picked.includes(s.id)) ?? [];
  const minutes = chosen.reduce((n, s) => n + s.minutes, 0);
  const total = chosen.reduce((n, s) => n + Number(s.price), 0);

  useEffect(() => {
    setTime("");
    if (!day || minutes === 0) return setSlots(null);
    let alive = true;
    setSlots(null);
    supabase.rpc("booking_slots", { p_slug: slug, p_day: day, p_stylist: stylist || null, p_minutes: minutes }).then(({ data }: { data: unknown }) => {
      if (alive) setSlots((data as string[] | null) ?? []);
    });
    return () => {
      alive = false;
    };
  }, [supabase, slug, day, stylist, minutes]);

  const days = useMemo(() => {
    if (!info) return [];
    return Array.from({ length: Math.min(info.booking.max_days || 30, 30) + 1 }, (_, i) => addDays(info.today, i));
  }, [info]);
  const groups = useMemo(() => {
    const g: Record<string, Info["services"]> = {};
    (info?.services ?? []).forEach((s) => (g[s.category ?? "Services"] ??= []).push(s));
    return Object.entries(g);
  }, [info]);

  async function book() {
    setError("");
    if (!name.trim()) return setError("Please enter your name.");
    if (phone.replace(/\D/g, "").length < 9) return setError("Please enter your mobile number.");
    setBusy(true);
    const { data, error: e } = await supabase.rpc("book_online", { p_slug: slug, p_name: name, p_phone: phone, p_day: day, p_time: time, p_stylist: stylist || null, p_services: picked });
    setBusy(false);
    if (e) {
      setError(errorText(e));
      // Refresh the times; someone may have taken this one.
      const { data: s } = await supabase.rpc("booking_slots", { p_slug: slug, p_day: day, p_stylist: stylist || null, p_minutes: minutes });
      setSlots((s as string[] | null) ?? []);
      setTime("");
      return;
    }
    setDone(data as Done);
  }

  if (info === undefined) return <div className="min-h-screen grid place-items-center text-muted">Loading…</div>;
  if (info === null)
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center">
        <div className="max-w-sm flex flex-col gap-2">
          <h1 className="font-display text-xl font-bold">Online booking is not open</h1>
          <p className="text-muted">This booking link is off or does not exist. Please call the salon to book.</p>
        </div>
      </div>
    );

  const header = (
    <header className="relative overflow-hidden bg-sidebar text-white px-5 pt-6 pb-5">
      <div aria-hidden className="absolute -right-14 -top-20 size-52 rounded-full bg-brand opacity-50" />
      <div className="relative max-w-xl mx-auto flex items-center gap-3">
        {info.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={info.logo_url} alt="" className="size-12 rounded-2xl object-cover bg-white" />
        ) : (
          <span className="size-12 rounded-2xl bg-white text-brand grid place-items-center font-extrabold text-xl">{info.name.slice(0, 1)}</span>
        )}
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight truncate">{info.name}</h1>
          <p className="text-sm opacity-75 flex items-center gap-1 truncate">
            {info.address && <MapPin size={13} aria-hidden />} {info.address ?? `Open ${clock(toMin(info.booking.open))} – ${clock(toMin(info.booking.close))}`}
          </p>
        </div>
        <a href={`/book/${slug}/me`} className="min-h-11 px-3 rounded-2xl bg-white/15 flex items-center gap-1.5 text-sm font-bold">
          <UserRound size={17} aria-hidden /> My points
        </a>
        {info.phone && (
          <a href={`tel:${info.phone}`} aria-label="Call" className="size-11 rounded-2xl bg-white/15 grid place-items-center">
            <Phone size={18} />
          </a>
        )}
      </div>
    </header>
  );

  if (done) {
    const d = new Date(done.starts_at);
    return (
      <div className="min-h-screen bg-sand">
        {header}
        <main className="max-w-xl mx-auto p-5 flex flex-col gap-4">
          <div className="bg-white rounded-3xl p-6 text-center flex flex-col items-center gap-2 shadow-sm">
            <CheckCircle2 size={44} className="text-ok" aria-hidden />
            <h2 className="font-display text-2xl font-bold">You are booked</h2>
            <p className="text-lg font-semibold">
              {d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: info.time_zone ?? "Asia/Kolkata" })}
              <br />
              {d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: info.time_zone ?? "Asia/Kolkata" })} with {done.stylist}
            </p>
            <p className="text-muted">
              {chosen.map((s) => s.name).join(", ")} · {duration(done.minutes)} · {money(Number(done.total))}
            </p>
            <p className="text-sm text-muted">Pay at the salon. To change or cancel, please call us{info.phone ? ` on ${info.phone}` : ""}.</p>
          </div>
          <button
            onClick={() => {
              setDone(null);
              setPicked([]);
              setTime("");
            }}
            className="min-h-12 rounded-2xl bg-white border border-line font-bold"
          >
            Book another
          </button>
        </main>
      </div>
    );
  }

  const label = "text-xs font-bold tracking-wider text-muted uppercase px-1";

  return (
    <div className="min-h-screen bg-sand pb-64">
      {header}
      <main className="max-w-xl mx-auto px-4 pt-4 flex flex-col gap-4">
        {info.booking.note && <p className="rounded-2xl bg-brand-soft text-brand text-sm font-semibold px-4 py-3">{info.booking.note}</p>}

        {info.services.length === 0 ? (
          <p className="bg-white rounded-2xl p-6 text-center text-muted">No services are open for online booking yet.</p>
        ) : (
          groups.map(([cat, list]) => (
            <section key={cat} className="flex flex-col gap-2">
              <h2 className={label}>{cat}</h2>
              {list.map((s) => {
                const on = picked.includes(s.id);
                return (
                  <button
                    key={s.id}
                    aria-pressed={on}
                    onClick={() => setPicked(on ? picked.filter((x) => x !== s.id) : [...picked, s.id])}
                    className={`flex items-center gap-3 px-4 py-3 rounded-2xl bg-white text-left shadow-sm ${on ? "ring-2 ring-brand" : ""}`}
                  >
                    <span className={`size-6 rounded-lg grid place-items-center shrink-0 ${on ? "bg-brand text-white" : "border-2 border-line"}`}>{on && <Check size={15} />}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold">{s.name}</span>
                      <span className="block text-sm text-muted">
                        {duration(s.minutes)}
                        {s.description ? ` · ${s.description}` : ""}
                      </span>
                    </span>
                    <span className="font-extrabold">{money(Number(s.price))}</span>
                  </button>
                );
              })}
            </section>
          ))
        )}

        {info.stylists.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className={label}>Stylist</h2>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {[{ id: "", name: "Anyone", photo_url: null }, ...info.stylists].map((s) => (
                <button key={s.id || "any"} aria-pressed={stylist === s.id} onClick={() => setStylist(s.id)} className={`shrink-0 w-24 flex flex-col items-center gap-1.5 px-2 py-3 rounded-2xl bg-white shadow-sm text-sm font-bold ${stylist === s.id ? "ring-2 ring-brand" : ""}`}>
                  {s.id ? (
                    <StylistAvatar name={s.name} photo={s.photo_url} size={56} />
                  ) : (
                    <span className="size-14 rounded-full bg-brand-soft text-brand grid place-items-center text-xl">★</span>
                  )}
                  <span className="truncate max-w-full">{s.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className={label}>Day</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {days.map((d) => {
              const off = info.booking.days_off.includes(new Date(`${d}T12:00:00Z`).getUTCDay());
              return (
                <button key={d} disabled={off} aria-pressed={d === day} onClick={() => setDay(d)} className={`shrink-0 w-14 py-2 rounded-2xl flex flex-col items-center disabled:opacity-35 ${d === day ? "bg-brand text-white shadow-md" : "bg-white shadow-sm"}`}>
                  <span className="text-[11px] font-semibold opacity-80">{d === info.today ? "Today" : niceDay(d, { weekday: "short" })}</span>
                  <span className="font-extrabold text-lg">{Number(d.slice(8))}</span>
                  <span className="text-[10px] opacity-70">{niceDay(d, { month: "short" })}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className={label}>Time</h2>
          {minutes === 0 ? (
            <p className="text-sm text-muted px-1">Choose a service to see free times.</p>
          ) : slots === null ? (
            <p className="text-sm text-muted px-1">Finding free times…</p>
          ) : slots.length === 0 ? (
            <p className="text-sm text-muted px-1">No free time on this day. Try another day{stylist ? " or Anyone" : ""}.</p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {slots.map((t) => (
                <button key={t} aria-pressed={t === time} onClick={() => setTime(t)} className={`min-h-11 rounded-xl text-sm font-bold ${t === time ? "bg-brand text-white" : "bg-white shadow-sm"}`}>
                  {clock(toMin(t))}
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      {time && minutes > 0 && (
        <div className="fixed inset-x-0 bottom-0 bg-white rounded-t-[28px] shadow-[0_-10px_30px_rgba(22,21,26,0.12)] p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="max-w-xl mx-auto flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-1.5 font-semibold">
                <Clock size={15} aria-hidden /> {niceDay(day)} · {clock(toMin(time))} · {duration(minutes)}
              </span>
              <span className="text-lg font-extrabold">{money(total)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="sr-only" htmlFor="bk-name">Your name</label>
              <input id="bk-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" className="min-h-12 rounded-xl border border-line px-3" />
              <label className="sr-only" htmlFor="bk-phone">Mobile number</label>
              <input id="bk-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={info.country === "AE" ? "Mobile (05X XXX XXXX)" : "Mobile number"} inputMode="tel" autoComplete="tel" className="min-h-12 rounded-xl border border-line px-3" />
            </div>
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} onClick={book} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
              {busy ? "Booking…" : `Book ${niceDay(day, { weekday: "short", day: "numeric", month: "short" })}, ${clock(toMin(time))}`}
            </button>
            <p className="text-xs text-muted text-center">No advance payment. Pay at the salon.</p>
          </div>
        </div>
      )}
    </div>
  );
}
