"use client";

import { useCallback, useEffect, useState } from "react";
import { loc, setCountry } from "@/lib/locale";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CalendarDays, Gift, KeyRound, LogOut, Phone, ShieldCheck, Star } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { applyTheme } from "@/lib/theme";
import { errorText, money } from "@/lib/format";

interface Portal {
  name: string | null;
  phone: string;
  points: number;
  business: { name: string; phone: string | null; address: string | null; logo_url: string | null; brand_color: string; sidebar_color: string; country?: string; time_zone?: string };
  loyalty: { earn_per_100: number; point_value: number; min_redeem: number; max_pct: number } | null;
  offers: { id: string; kind: "pack" | "membership"; name: string; sessions_total: number | null; sessions_left: number | null; discount_pct: number | null; expires_on: string | null; status: string }[];
  upcoming: { id: string; starts_at: string; status: string; services: string[] | null; stylist: string | null; total: number }[];
  visits: { at: string; bill_no: number; total: number; items: string | null }[];
  points_history: { created_at: string; points: number; kind: string; note: string | null }[];
}

let TZ = "Asia/Kolkata";
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string | null) {
  try {
    if (v) window.localStorage.setItem(key, v);
    else window.localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

export default function ClientHome() {
  const supabase = supabaseBrowser();
  const { slug } = useParams<{ slug: string }>();
  const key = `client-token:${slug}`;
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [me, setMe] = useState<Portal | null>(null);
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setToken(read(key));
  }, [key]);

  const load = useCallback(async (t: string) => {
    const { data } = await supabase.rpc("client_portal", { p_token: t });
    if (!data) {
      write(key, null);
      setToken(null);
      return;
    }
    const p = data as Portal;
    setCountry(p.business.country);
    TZ = p.business.time_zone ?? "Asia/Kolkata";
    setMe(p);
    applyTheme(p.business.brand_color, p.business.sidebar_color, "light");
    document.title = `${p.business.name} · My account`;
  }, [supabase, key]);

  useEffect(() => {
    if (token) load(token);
  }, [token, load]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const { data, error: err } = await supabase.rpc("client_login", { p_slug: slug, p_phone: phone, p_pin: pin });
    setBusy(false);
    if (err) return setError(errorText(err));
    const r = data as { token?: string; error?: string };
    if (r.error) return setError(r.error);
    write(key, r.token!);
    setPin("");
    setToken(r.token!);
  }

  async function signOut() {
    if (token) await supabase.rpc("client_logout", { p_token: token });
    write(key, null);
    setMe(null);
    setToken(null);
  }

  async function cancel(id: string) {
    if (!token || !window.confirm("Cancel this booking?")) return;
    const { error: err } = await supabase.rpc("client_cancel_booking", { p_token: token, p_appointment: id });
    if (err) return setError(errorText(err));
    load(token);
  }

  if (token === undefined || (token && !me)) return <div className="min-h-screen grid place-items-center text-muted">Loading…</div>;

  if (!token || !me) {
    return (
      <div className="min-h-screen bg-sand grid place-items-center p-5">
        <form onSubmit={signIn} className="w-full max-w-sm bg-white rounded-[28px] p-6 shadow-[var(--shadow-float)] flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="size-12 rounded-2xl bg-brand-soft text-brand grid place-items-center">
              <KeyRound size={22} aria-hidden />
            </span>
            <h1 className="font-display text-2xl font-bold">My account</h1>
            <p className="text-sm text-muted">See your points, packages and bookings. Use the PIN we sent you on WhatsApp.</p>
          </div>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Mobile number
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" className="min-h-12 rounded-2xl border border-line px-4 font-normal" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            PIN
            <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" type="password" className="min-h-12 rounded-2xl border border-line px-4 font-normal tracking-[0.5em] text-lg" />
          </label>
          {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
          <button disabled={busy || (pin.length !== 4 && pin.length !== 6)} className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-50">
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <Link href={`/book/${slug}`} className="text-center text-sm font-bold text-brand">Book an appointment</Link>
          <p className="text-xs text-muted text-center">No PIN yet? Ask us at the counter or on WhatsApp.</p>
        </form>
      </div>
    );
  }

  const worth = me.loyalty ? me.points * Number(me.loyalty.point_value) : 0;
  const active = me.offers.filter((o) => o.status === "active");

  return (
    <div className="min-h-screen bg-sand pb-10">
      <header className="relative overflow-hidden bg-sidebar text-white px-5 pt-6 pb-16">
        <div aria-hidden className="absolute -right-14 -top-20 size-52 rounded-full bg-bright opacity-40" />
        <div className="relative max-w-xl mx-auto flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm opacity-75 truncate">{me.business.name}</p>
            <h1 className="text-2xl font-extrabold tracking-tight truncate">Hi {(me.name ?? "").split(" ")[0] || "there"}</h1>
          </div>
          <button onClick={signOut} aria-label="Sign out" className="size-11 rounded-full bg-white/15 grid place-items-center">
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 -mt-12 relative flex flex-col gap-4">
        {me.loyalty && (
          <section className="bg-white rounded-3xl p-5 shadow-sm flex flex-col gap-1">
            <span className="text-sm font-bold text-muted flex items-center gap-1.5">
              <Star size={15} className="text-brand" aria-hidden /> Your points
            </span>
            <span className="text-4xl font-extrabold">{me.points}</span>
            <span className="text-sm text-muted">
              Worth {money(worth)} off · earn {Number(me.loyalty.earn_per_100)} points on every {loc().symbol}100
              {me.points < me.loyalty.min_redeem ? ` · use from ${me.loyalty.min_redeem} points` : ""}
            </span>
          </section>
        )}

        {active.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-bold tracking-wider text-muted uppercase px-1">Packages and membership</h2>
            {active.map((o) => (
              <div key={o.id} className="bg-white rounded-[24px] p-4 shadow-sm flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 font-bold">
                    {o.kind === "pack" ? <Gift size={16} className="text-brand" aria-hidden /> : <ShieldCheck size={16} className="text-brand" aria-hidden />}
                    {o.name}
                  </span>
                  <span className="text-sm font-bold text-brand">{o.kind === "pack" ? `${o.sessions_left} of ${o.sessions_total} left` : `${Number(o.discount_pct)}% off`}</span>
                </div>
                {o.kind === "pack" && o.sessions_total ? (
                  <div className="h-2 rounded-full bg-track overflow-hidden">
                    <div className="h-full bg-brand rounded-full" style={{ width: `${((o.sessions_left ?? 0) / o.sessions_total) * 100}%` }} />
                  </div>
                ) : null}
                {o.expires_on && <span className="text-xs text-muted">Valid till {fmtDay(o.expires_on)}</span>}
              </div>
            ))}
          </section>
        )}

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold tracking-wider text-muted uppercase">Bookings</h2>
            <Link href={`/book/${slug}`} className="text-sm font-bold text-brand">Book now</Link>
          </div>
          {me.upcoming.length === 0 ? (
            <p className="bg-white rounded-[24px] p-4 shadow-sm text-sm text-muted">No bookings coming up.</p>
          ) : (
            me.upcoming.map((a) => (
              <div key={a.id} className="bg-white rounded-[24px] p-4 shadow-sm flex items-center gap-3">
                <span className="size-10 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0">
                  <CalendarDays size={18} aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold">{fmtWhen(a.starts_at)}</span>
                  <span className="block text-sm text-muted truncate">
                    {(a.services ?? []).join(", ")}
                    {a.stylist ? ` · ${a.stylist}` : ""}
                  </span>
                </span>
                {a.status === "booked" && new Date(a.starts_at).getTime() - Date.now() > 2 * 3600_000 && (
                  <button onClick={() => cancel(a.id)} className="text-sm font-bold text-nonveg">Cancel</button>
                )}
              </div>
            ))
          )}
          {error && <p role="alert" className="text-sm text-nonveg px-1">{error}</p>}
        </section>

        {me.visits.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-bold tracking-wider text-muted uppercase px-1">Past visits</h2>
            <ul className="bg-white rounded-[24px] overflow-hidden divide-y divide-sand">
              {me.visits.map((v) => (
                <li key={v.bill_no} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{v.items ?? `Bill #${v.bill_no}`}</span>
                    <span className="block text-xs text-muted">{fmtDay(v.at)}</span>
                  </span>
                  <span className="font-bold">{money(Number(v.total))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {me.loyalty && me.points_history.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-bold tracking-wider text-muted uppercase px-1">Points history</h2>
            <ul className="bg-white rounded-[24px] overflow-hidden divide-y divide-sand">
              {me.points_history.map((m, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">{m.note ?? (m.kind === "earn" ? "Earned" : m.kind === "redeem" ? "Used" : "Added")}</span>
                    <span className="block text-xs text-muted">{fmtDay(m.created_at)}</span>
                  </span>
                  <span className={`font-bold ${m.points > 0 ? "text-ok" : "text-nonveg"}`}>{m.points > 0 ? `+${m.points}` : m.points}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {me.business.phone && (
          <a href={`tel:${me.business.phone}`} className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
            <Phone size={16} aria-hidden /> Call {me.business.name}
          </a>
        )}
      </main>
    </div>
  );
}
