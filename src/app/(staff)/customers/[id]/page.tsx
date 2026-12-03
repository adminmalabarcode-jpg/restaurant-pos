"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BookOpen, Cake, CalendarDays, Gift, MessageCircle, Phone, ShieldCheck, Star } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { ClientLoginCard } from "@/components/salon/ClientLoginCard";
import { errorText, money, timeAgo } from "@/lib/format";
import { clock, minOfDay, niceDay, dayKey, APPT_STATUS } from "@/lib/salon";
import type { Appointment, ClientOffer, Customer } from "@/lib/types";

interface Bill {
  id: string;
  bill_no: number;
  total: number;
  status: string;
  settled_at: string | null;
  created_at: string;
}
interface Move {
  id: string;
  points: number;
  kind: string;
  note: string | null;
  created_at: string;
}

function daysUntilBirthday(b: string) {
  const now = new Date();
  const [, m, d] = b.split("-").map(Number);
  const next = new Date(now.getFullYear(), m - 1, d);
  if (next < new Date(now.getFullYear(), now.getMonth(), now.getDate())) next.setFullYear(now.getFullYear() + 1);
  return Math.round((next.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
}

export default function ClientPage() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const { restaurant, settings, can } = useStaff();
  const { toast, confirm } = useNotify();
  const mods = settings.modules;
  const [c, setC] = useState<Customer | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [offers, setOffers] = useState<ClientOffer[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [edit, setEdit] = useState<{ birthday: string; notes: string; vip: boolean } | null>(null);
  const [adjust, setAdjust] = useState<{ points: string; note: string } | null>(null);

  const load = useCallback(async () => {
    const [cu, b, o, m, a] = await Promise.all([
      supabase.from("customers").select("*").eq("id", id).single(),
      supabase.from("orders").select("id, bill_no, total, status, settled_at, created_at").eq("customer_id", id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(50),
      supabase.from("client_offers").select("*").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("loyalty_moves").select("id, points, kind, note, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(20),
      mods.appointments ? supabase.from("appointments").select("*").eq("customer_id", id).order("starts_at", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    ]);
    if (cu.error) return toast(errorText(cu.error), "error");
    setC(cu.data as Customer);
    setBills(((b.data ?? []) as Bill[]).map((x) => ({ ...x, total: Number(x.total) })));
    setOffers((o.data ?? []) as ClientOffer[]);
    setMoves((m.data ?? []) as Move[]);
    setAppts((a.data ?? []) as Appointment[]);
  }, [supabase, id, mods.appointments, toast]);
  useEffect(() => {
    load();
  }, [load]);

  if (!c) return <div className="p-6 text-muted">Loading…</div>;

  const paid = bills.filter((b) => b.status === "settled");
  const spent = paid.reduce((n, b) => n + b.total, 0);
  const last = paid[0]?.settled_at ?? null;
  const sinceDays = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  const vip = (c.tags ?? []).includes("VIP");
  const today = new Date().toISOString().slice(0, 10);
  const liveOffers = offers.filter((o) => o.status === "active" && (!o.expires_on || o.expires_on >= today));
  const oldOffers = offers.filter((o) => !liveOffers.includes(o));
  const upcoming = appts.filter((a) => new Date(a.starts_at) > new Date() && a.status === "booked").reverse();
  const pv = settings.loyalty.point_value;
  const phone10 = c.phone.replace(/\D/g, "").slice(-10);

  async function saveEdit() {
    if (!edit || !c) return;
    const tags = (c.tags ?? []).filter((t) => t !== "VIP");
    if (edit.vip) tags.push("VIP");
    const { error } = await supabase.from("customers").update({ birthday: edit.birthday || null, notes: edit.notes.trim() || null, tags }).eq("id", c.id);
    if (error) return toast(errorText(error), "error");
    setEdit(null);
    toast("Saved");
    load();
  }
  async function saveAdjust() {
    if (!adjust || !c) return;
    const n = Math.round(Number(adjust.points));
    if (!n) return toast("Enter points, e.g. 50 or -50.", "error");
    const { error } = await supabase.rpc("adjust_points", { p_customer: c.id, p_points: n, p_note: adjust.note });
    if (error) return toast(errorText(error), "error");
    setAdjust(null);
    toast(n > 0 ? `${n} points added` : `${-n} points taken away`);
    load();
  }
  async function stop(o: ClientOffer) {
    if (!(await confirm({ title: `Stop ${o.name}?`, body: "The client can no longer use it. Money is not refunded here.", confirmLabel: "Stop it", danger: true }))) return;
    const { error } = await supabase.rpc("cancel_client_offer", { p_id: o.id });
    if (error) return toast(errorText(error), "error");
    load();
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex items-center gap-3">
        <Link href="/customers" aria-label="Back" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-bold truncate">{c.name || c.phone}</h1>
          <p className="text-sm text-muted">Client since {new Date((c as Customer & { created_at?: string }).created_at ?? Date.now()).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</p>
        </div>
        <button onClick={() => setEdit({ birthday: c.birthday ?? "", notes: c.notes ?? "", vip })} className="min-h-11 px-4 rounded-2xl bg-white border border-line font-bold text-sm">
          Edit
        </button>
      </div>

      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="size-14 rounded-full bg-brand-soft text-brand font-extrabold text-lg grid place-items-center shrink-0">{(c.name || "?").slice(0, 2).toUpperCase()}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-lg">{c.phone}</span>
              {vip && <span className="text-[11px] font-extrabold rounded-full px-2 py-0.5 bg-[#FFF4DC] text-[#8A5A00]">VIP</span>}
            </div>
            {c.birthday && (
              <div className="text-sm text-muted flex items-center gap-1.5">
                <Cake size={15} aria-hidden /> Birthday {new Date(`${c.birthday}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}
                {(() => {
                  const d = daysUntilBirthday(c.birthday);
                  return d === 0 ? " · today!" : d <= 30 ? ` · in ${d} days` : "";
                })()}
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 text-center border-t border-line pt-3">
          <div>
            <div className="text-xl font-extrabold">{paid.length}</div>
            <div className="text-xs text-muted">visits</div>
          </div>
          <div>
            <div className="text-xl font-extrabold">{money(spent)}</div>
            <div className="text-xs text-muted">spent</div>
          </div>
          <div>
            <div className="text-xl font-extrabold">{sinceDays === null ? "–" : `${sinceDays} d`}</div>
            <div className="text-xs text-muted">since last</div>
          </div>
        </div>
        {c.notes && <p className="text-sm rounded-xl bg-sand px-3 py-2">{c.notes}</p>}
        <div className="grid grid-cols-3 gap-2">
          <a href={`tel:${c.phone}`} className="min-h-11 rounded-xl bg-track font-bold text-sm flex items-center justify-center gap-1.5">
            <Phone size={16} aria-hidden /> Call
          </a>
          <a href={`https://wa.me/91${phone10}`} target="_blank" rel="noreferrer" className="min-h-11 rounded-xl bg-[#1FA855] text-white font-bold text-sm flex items-center justify-center gap-1.5">
            <MessageCircle size={16} aria-hidden /> WhatsApp
          </a>
          {mods.appointments ? (
            <Link href={`/calendar?phone=${encodeURIComponent(c.phone)}&name=${encodeURIComponent(c.name ?? "")}`} className="min-h-11 rounded-xl bg-brand text-white font-bold text-sm flex items-center justify-center gap-1.5">
              <CalendarDays size={16} aria-hidden /> Book
            </Link>
          ) : mods.khata ? (
            <Link href={`/khata/${c.id}`} className="min-h-11 rounded-xl bg-brand text-white font-bold text-sm flex items-center justify-center gap-1.5">
              <BookOpen size={16} aria-hidden /> Khata
            </Link>
          ) : (
            <span />
          )}
        </div>
      </section>

      {mods.loyalty && (
        <div className="grid grid-cols-2 gap-3">
          <section className="rounded-2xl bg-sidebar text-white p-4 flex flex-col gap-1">
            <span className="text-xs font-bold opacity-75 flex items-center gap-1.5">
              <Star size={14} className="text-sidebar-accent" aria-hidden /> Points
            </span>
            <span className="text-3xl font-extrabold">{c.points ?? 0}</span>
            <span className="text-xs opacity-75">= {money((c.points ?? 0) * pv)} off</span>
            {can("customers") && (
              <button onClick={() => setAdjust({ points: "", note: "" })} className="self-start mt-1 text-xs font-bold underline opacity-90">
                Add or take away
              </button>
            )}
          </section>
          {(() => {
            const m = liveOffers.find((o) => o.kind === "membership");
            return m ? (
              <section className="rounded-2xl bg-[#FFF4DC] p-4 flex flex-col gap-1">
                <span className="text-xs font-bold text-[#8A5A00] flex items-center gap-1.5">
                  <ShieldCheck size={14} aria-hidden /> {m.name}
                </span>
                <span className="text-2xl font-extrabold">{Number(m.discount_pct)}% off</span>
                <span className="text-xs text-[#6B4A12]">{m.expires_on ? `till ${new Date(m.expires_on).toLocaleDateString("en-IN")}` : "no end date"}</span>
              </section>
            ) : (
              <section className="rounded-2xl bg-white border border-line p-4 flex flex-col gap-1 text-sm text-muted">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <ShieldCheck size={14} aria-hidden /> No membership
                </span>
                Sell one by adding it to a bill.
              </section>
            );
          })()}
        </div>
      )}

      {liveOffers.filter((o) => o.kind === "pack").map((o) => (
        <section key={o.id} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold flex items-center gap-2">
              <Gift size={16} className="text-brand" aria-hidden /> {o.name}
            </span>
            <span className="text-sm font-bold text-brand">
              {o.sessions_left} of {o.sessions_total} left
            </span>
          </div>
          <div className="h-2 rounded-full bg-track overflow-hidden">
            <div className="h-full bg-brand rounded-full" style={{ width: `${((o.sessions_left ?? 0) / (o.sessions_total || 1)) * 100}%` }} />
          </div>
          <div className="flex justify-between text-xs text-muted">
            <span>{o.expires_on ? `Ends ${new Date(o.expires_on).toLocaleDateString("en-IN")}` : ""}</span>
            {can("customers") && <button onClick={() => stop(o)} className="font-bold text-nonveg">Stop</button>}
          </div>
        </section>
      ))}

      {upcoming.length > 0 && (
        <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-2">
          <h2 className="text-xs font-bold tracking-wider text-muted">COMING UP</h2>
          {upcoming.map((a) => (
            <div key={a.id} className="flex justify-between text-sm">
              <span>{a.services.map((s) => s.name).join(" + ")}</span>
              <span className="font-semibold">{niceDay(dayKey(new Date(a.starts_at)))} · {clock(minOfDay(a.starts_at))}</span>
            </div>
          ))}
        </section>
      )}

      {(can("customers") || can("billing")) && <ClientLoginCard customerId={c.id} name={c.name} phone={c.phone} />}

      <section className="bg-white border border-line rounded-2xl overflow-hidden">
        <h2 className="text-xs font-bold tracking-wider text-muted px-4 pt-4 pb-2">VISITS AND BILLS</h2>
        {bills.length === 0 && appts.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted">No visits yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {bills.slice(0, 20).map((b) => {
              const a = appts.find((x) => x.order_id === b.id);
              return (
                <li key={b.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{a ? a.services.map((s) => s.name).join(" + ") : `Bill #${b.bill_no}`}</span>
                    <span className="block text-xs text-muted">
                      {timeAgo(b.settled_at ?? b.created_at)}
                      {b.status !== "settled" ? " · not paid yet" : ""}
                    </span>
                  </span>
                  <span className="font-bold">{money(b.total)}</span>
                  <a href={`/print/bill/${b.id}`} target="_blank" rel="noreferrer" className="text-xs font-bold text-brand">Bill</a>
                </li>
              );
            })}
            {appts.filter((a) => a.status === "no_show" || a.status === "cancelled").slice(0, 5).map((a) => (
              <li key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="text-muted">{niceDay(dayKey(new Date(a.starts_at)))} · {a.services.map((s) => s.name).join(" + ")}</span>
                <span className="text-xs font-bold" style={{ color: APPT_STATUS[a.status].fg }}>{APPT_STATUS[a.status].label}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {mods.loyalty && moves.length > 0 && (
        <section className="bg-white border border-line rounded-2xl overflow-hidden">
          <h2 className="text-xs font-bold tracking-wider text-muted px-4 pt-4 pb-2">POINTS HISTORY</h2>
          <ul className="divide-y divide-line">
            {moves.map((m) => (
              <li key={m.id} className="flex justify-between px-4 py-2 text-sm">
                <span>
                  {m.note ?? m.kind}
                  <span className="text-xs text-muted"> · {timeAgo(m.created_at)}</span>
                </span>
                <span className={`font-bold ${m.points > 0 ? "text-ok" : "text-nonveg"}`}>{m.points > 0 ? `+${m.points}` : m.points}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {oldOffers.length > 0 && (
        <p className="text-xs text-muted px-1">Past: {oldOffers.map((o) => `${o.name} (${o.status === "used" ? "used up" : o.status === "cancelled" ? "stopped" : "ended"})`).join(", ")}</p>
      )}

      {edit && (
        <Sheet title="Client details" onClose={() => setEdit(null)}>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Birthday
            <input type="date" value={edit.birthday} onChange={(e) => setEdit({ ...edit, birthday: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Notes
            <textarea rows={3} value={edit.notes} placeholder="Preferences, colour shade, allergies to products…" onChange={(e) => setEdit({ ...edit, notes: e.target.value })} className="rounded-xl border border-line p-3 font-normal" />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={edit.vip} onChange={(e) => setEdit({ ...edit, vip: e.target.checked })} className="size-5 accent-brand" />
            VIP client
          </label>
          <button onClick={saveEdit} className="min-h-12 rounded-2xl bg-brand text-white font-bold">Save</button>
        </Sheet>
      )}
      {adjust && (
        <Sheet title="Points" onClose={() => setAdjust(null)}>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Points (use − to take away)
            <input inputMode="numeric" autoFocus value={adjust.points} placeholder="e.g. 100 or -50" onChange={(e) => setAdjust({ ...adjust, points: e.target.value.replace(/[^0-9-]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Reason
            <input value={adjust.note} placeholder="Birthday gift, welcome bonus…" onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
          </label>
          <button onClick={saveAdjust} className="min-h-12 rounded-2xl bg-brand text-white font-bold">Save</button>
        </Sheet>
      )}
    </div>
  );
}
