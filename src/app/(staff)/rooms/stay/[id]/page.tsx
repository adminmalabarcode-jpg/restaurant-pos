"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Copy, ExternalLink, Printer, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, round2 } from "@/lib/format";
import { loc } from "@/lib/locale";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { Stepper } from "@/components/lodge/BookingSheet";
import { StayExtras } from "@/components/lodge/StayExtras";
import { StayConsents } from "@/components/lodge/StayConsents";
import { SOURCE, addDay, dayLabel, formCText, isOta, nights, pushChannel } from "@/lib/lodge";
import type { Order, OrderItem, Room, RoomType, Stay, StayPayment } from "@/lib/types";

type Panel = null | "checkin" | "pay" | "move" | "dates" | "charge" | "advance";
const ID_TYPES = ["Aadhaar", "Driving licence", "Voter ID", "Passport", "PAN card", "Other"];

export default function StayPage() {
  const { id } = useParams<{ id: string }>();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings, can } = useStaff();
  const consentOn = Boolean(settings.modules.consent) && restaurant.allowed_modules?.consent === true;
  const [pending, setPending] = useState<string[]>([]);
  const { toast, confirm } = useNotify();
  const [stay, setStay] = useState<Stay | null>(null);
  const [types, setTypes] = useState<RoomType[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [busyRooms, setBusyRooms] = useState<{ room_id: string; check_in: string; check_out: string }[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [lines, setLines] = useState<OrderItem[]>([]);
  const [advances, setAdvances] = useState<StayPayment[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const uae = restaurant.country === "AE";

  const load = useCallback(async () => {
    const { data: s, error: sErr } = await supabase.from("stays").select("*").eq("id", id).single();
    if (sErr || !s) return setError(errorText(sErr));
    const st = s as Stay;
    setStay(st);
    const [t, r, b, p] = await Promise.all([
      supabase.from("room_types").select("*").eq("restaurant_id", st.restaurant_id).order("sort"),
      supabase.from("rooms").select("*").eq("restaurant_id", st.restaurant_id).order("sort").order("number"),
      supabase.from("stays").select("room_id, check_in, check_out").eq("restaurant_id", st.restaurant_id).in("status", ["booked", "in_house"]).neq("id", st.id).not("room_id", "is", null).lt("check_in", st.check_out).gt("check_out", st.check_in),
      supabase.from("stay_payments").select("*").eq("stay_id", st.id).order("created_at"),
    ]);
    setTypes((t.data ?? []) as RoomType[]);
    setRooms((r.data ?? []) as Room[]);
    setBusyRooms((b.data ?? []) as typeof busyRooms);
    setAdvances((p.data ?? []) as StayPayment[]);
    if (st.order_id) {
      const [o, i] = await Promise.all([
        supabase.from("orders").select("*").eq("id", st.order_id).single(),
        supabase.from("order_items").select("*").eq("order_id", st.order_id).order("name"),
      ]);
      setOrder((o.data ?? null) as Order | null);
      setLines((i.data ?? []) as OrderItem[]);
    } else {
      setOrder(null);
      setLines([]);
    }
  }, [supabase, id]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("checkin") === "1") setPanel("checkin");
  }, []);

  const room = rooms.find((r) => r.id === stay?.room_id);
  const type = types.find((t) => t.id === stay?.room_type_id);
  const paidBefore = round2(advances.reduce((a, p) => a + Number(p.amount), 0));
  const total = Number(order?.total ?? stay?.total ?? 0);
  const due = round2(Math.max(total - paidBefore, 0));
  const freeRooms = useMemo(
    () => rooms.filter((r) => r.status !== "out_of_order" && r.id !== stay?.room_id && !busyRooms.some((b) => b.room_id === r.id)),
    [rooms, busyRooms, stay?.room_id],
  );

  async function act(action: string, info: Record<string, unknown> = {}, done?: string) {
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("stay_action", { p_stay: id, p_action: action, p_info: info });
    setBusy(false);
    if (error) {
      setError(errorText(error));
      return false;
    }
    if (done) toast(done, "ok");
    setPanel(null);
    if (["check_out", "cancel", "no_show", "move", "change_dates", "check_in"].includes(action)) pushChannel(restaurant.id);
    await load();
    return true;
  }

  if (!stay) return <p className="p-6 text-muted">{error || "Loading…"}</p>;
  const n = nights(stay);
  const ota = isOta(stay);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 max-w-3xl w-full mx-auto flex flex-col gap-4 pb-32 md:pb-8">
      <header className="flex items-start gap-2">
        <button aria-label="Back" onClick={() => router.back()} className="size-11 grid place-items-center rounded-xl hover:bg-track"><ArrowLeft size={22} /></button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-extrabold tracking-tight truncate">{stay.guest_name}</h1>
          <p className="text-sm text-muted">
            {room ? `Room ${room.number}` : "No room yet"} · {type?.name} · {dayLabel(stay.check_in)} – {dayLabel(stay.check_out)} · {n} night{n > 1 ? "s" : ""}
          </p>
        </div>
        <StatusPill s={stay} />
      </header>

      {stay.conflict && (
        <div role="alert" className="flex gap-3 rounded-2xl bg-nonveg/10 border border-nonveg/30 p-3 text-sm">
          <AlertTriangle size={20} className="text-nonveg shrink-0" aria-hidden />
          <div className="flex-1">
            <p>{stay.conflict}</p>
            <div className="flex gap-2 mt-2">
              <button onClick={() => setPanel("move")} className="min-h-10 px-3 rounded-xl bg-white border border-line font-bold">Choose a room</button>
              <button onClick={() => act("resolve", {}, "Marked as sorted")} className="min-h-10 px-3 rounded-xl font-bold text-muted">It is sorted</button>
            </div>
          </div>
        </div>
      )}

      <section className="bg-white rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm shadow-[var(--shadow-card)]">
        <Fact label="Booked via" value={`${SOURCE[stay.source].label}${stay.source_ref ? ` · ${stay.source_ref}` : ""}`} />
        <Fact label="Guests" value={`${stay.adults} adult${stay.adults > 1 ? "s" : ""}${stay.children ? `, ${stay.children} child` : ""}`} />
        <Fact label="Mobile" value={stay.guest_phone ?? "–"} />
        <Fact label="Payment" value={stay.payment_collect === "ota" ? `Paid to ${SOURCE[stay.source].label}` : "Pay at hotel"} />
        {stay.notes && <div className="col-span-full text-ink-2">Note: {stay.notes}</div>}
      </section>

      {consentOn && <StayConsents stay={stay} hotel={restaurant.name} onPending={setPending} />}

      <StayExtras stay={stay} nights={n} editable={(stay.status === "booked" || stay.status === "in_house") && (!order || order.status === "open")} onChanged={load} />

      {(stay.status === "booked" || stay.status === "in_house") && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setPanel("move")} className="min-h-11 px-4 rounded-xl border border-line bg-white font-bold text-sm">{room ? "Change room" : "Choose room"}</button>
          <button onClick={() => setPanel("dates")} className="min-h-11 px-4 rounded-xl border border-line bg-white font-bold text-sm">{stay.status === "in_house" ? "Extend or shorten" : "Change dates"}</button>
          {can("settle") && <button onClick={() => setPanel("advance")} className="min-h-11 px-4 rounded-xl border border-line bg-white font-bold text-sm">Take advance</button>}
          {stay.status === "booked" && !ota && (
            <button onClick={async () => { if (await confirm({ title: "Cancel this booking?", body: "The room opens for sale again.", confirmLabel: "Cancel booking", cancelLabel: "Keep", danger: true })) act("cancel", {}, "Booking cancelled"); }}
              className="min-h-11 px-4 rounded-xl font-bold text-sm text-nonveg">Cancel booking</button>
          )}
          {stay.status === "booked" && stay.check_in <= new Date().toISOString().slice(0, 10) && (
            <button onClick={() => act("no_show", {}, "Marked as no-show")} className="min-h-11 px-4 rounded-xl font-bold text-sm text-muted">No-show</button>
          )}
        </div>
      )}

      {order && (
        <section aria-label="Guest bill" className="bg-white rounded-2xl shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between px-4 pt-4">
            <h2 className="text-lg font-bold">Bill #{order.bill_no}</h2>
            <a href={`/print/bill/${order.id}`} target="_blank" rel="noreferrer" className="min-h-10 px-3 rounded-xl text-sm font-bold text-brand flex items-center gap-1.5"><Printer size={16} aria-hidden /> Print</a>
          </div>
          <ul className="px-4">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2.5 border-b border-line last:border-0 text-sm">
                <span className="flex-1 min-w-0">
                  <span className="font-semibold block truncate">{l.name}</span>
                  <span className="text-xs text-muted">{Number(l.qty) > 1 ? `${l.qty} × ${money(l.unit_price)} · ` : ""}{loc().taxName} {Number(l.tax_rate)}%{l.note?.startsWith("from bill") ? ` · ${l.note}` : ""}</span>
                </span>
                <span className="font-bold">{money(Number(l.unit_price) * Number(l.qty))}</span>
                {order.status === "open" && !String(l.note).startsWith("auto:") && can("cancel_bill") && (
                  <button aria-label={`Remove ${l.name}`} onClick={async () => { const { error } = await supabase.rpc("remove_stay_charge", { p_line: l.id }); if (error) toast(errorText(error), "error"); else load(); }}
                    className="size-9 grid place-items-center rounded-lg text-muted hover:text-nonveg"><Trash2 size={16} /></button>
                )}
              </li>
            ))}
          </ul>
          {order.status === "open" && (
            <div className="px-4 pb-2"><button onClick={() => setPanel("charge")} className="min-h-11 text-sm font-bold text-brand">+ Add charge (laundry, extra bed…)</button></div>
          )}
          <div className="border-t border-line px-4 py-3 flex flex-col gap-1 text-sm">
            <Row label="Before tax" value={money(Number(order.subtotal) - (order.tax_inclusive ? Number(order.tax) + Number(order.service_charge ?? 0) + Number(order.municipality_fee ?? 0) : 0))} muted />
            {Number(order.service_charge) > 0 && <Row label="Service charge" value={money(order.service_charge)} muted />}
            {Number(order.municipality_fee) > 0 && <Row label="Municipality fee" value={money(order.municipality_fee)} muted />}
            <Row label={`${loc().taxName}${order.tax_inclusive ? " (included)" : ""}`} value={money(order.tax)} muted />
            {advances.map((p) => <Row key={p.id} label={`Advance · ${p.method.toUpperCase()} · ${dayLabel(p.created_at.slice(0, 10))}`} value={`− ${money(p.amount)}`} muted />)}
            <div className="flex justify-between items-baseline pt-2 mt-1 border-t border-line">
              <span className="font-bold">{order.status === "settled" ? "Paid" : "To pay"}</span>
              <span className="font-display text-2xl font-extrabold">{money(order.status === "settled" ? total : due)}</span>
            </div>
          </div>
        </section>
      )}

      {stay.status === "booked" && advances.length > 0 && (
        <p className="text-sm text-muted">Advance taken: <strong className="text-ink">{money(paidBefore)}</strong></p>
      )}

      {stay.foreign_guest && (stay.status === "in_house" || stay.status === "checked_out") && !uae && (
        <section id="form-c" aria-label="Form C" className="bg-white rounded-2xl p-4 flex flex-col gap-3 shadow-[var(--shadow-card)]">
          <h2 className="text-lg font-bold">Form C (foreign guest)</h2>
          <p className="text-sm text-muted">Submit on the FRRO site within 24 hours of check-in{stay.status === "checked_out" ? ", and again for check-out" : ""}.</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { navigator.clipboard?.writeText(formCText(stay, room?.number ?? "", restaurant.name)); toast("Details copied", "ok"); }} className="min-h-11 px-4 rounded-xl border border-line font-bold text-sm flex items-center gap-2"><Copy size={16} aria-hidden /> Copy details</button>
            <a href="https://indianfrro.gov.in/frro/FormC" target="_blank" rel="noreferrer" className="min-h-11 px-4 rounded-xl border border-line font-bold text-sm flex items-center gap-2"><ExternalLink size={16} aria-hidden /> Open FRRO site</a>
            {!stay.form_c_in_at ? <button onClick={() => act("form_c_in", {}, "Check-in Form C marked sent")} className="min-h-11 px-4 rounded-xl bg-ink text-sand font-bold text-sm">Mark check-in sent</button>
              : <span className="min-h-11 px-3 grid place-items-center text-sm text-ok font-bold">Check-in sent</span>}
            {stay.status === "checked_out" && (!stay.form_c_out_at ? <button onClick={() => act("form_c_out", {}, "Check-out Form C marked sent")} className="min-h-11 px-4 rounded-xl bg-ink text-sand font-bold text-sm">Mark check-out sent</button>
              : <span className="min-h-11 px-3 grid place-items-center text-sm text-ok font-bold">Check-out sent</span>)}
          </div>
        </section>
      )}

      {error && !panel && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

      {/* One clear next step, always in the same place (thumb reach on phones). */}
      {(stay.status === "booked" || stay.status === "in_house") && (
        <div className="fixed left-0 right-0 bottom-[calc(86px+env(safe-area-inset-bottom))] z-20 bg-white/95 backdrop-blur border-t border-line p-3 md:static md:bg-transparent md:border-0 md:p-0 md:backdrop-blur-none">
          <div className="max-w-3xl mx-auto">
            {stay.status === "booked" ? (
              <button onClick={() => setPanel("checkin")} className="w-full min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px]">Check in</button>
            ) : (
              <button onClick={() => setPanel("pay")} className="w-full min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px] flex items-center justify-between px-5">
                <span>{order?.status === "settled" ? "Check out" : "Take payment & check out"}</span><span>{money(due)}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {panel === "checkin" && <CheckIn stay={stay} rooms={rooms} busyRooms={busyRooms} busy={busy} error={error} pending={consentOn ? pending : []} canSkip={can("settings")} onClose={() => { setPanel(null); setError(""); }}
        onSubmit={(info) => act("check_in", info, "Checked in")} />}
      {panel === "move" && (
        <Sheet title="Choose a room" onClose={() => { setPanel(null); setError(""); }}>
          <p className="text-sm text-muted">Rooms free for {dayLabel(stay.check_in)} – {dayLabel(stay.check_out)}.</p>
          <div className="grid grid-cols-3 gap-2">
            {freeRooms.map((r) => (
              <button key={r.id} disabled={busy} onClick={() => act("move", { room_id: r.id }, `Moved to room ${r.number}`)}
                className="min-h-16 rounded-2xl border border-line bg-white flex flex-col items-center justify-center">
                <span className="font-extrabold text-lg">{r.number}</span>
                <span className="text-[11px] text-muted font-bold">{types.find((t) => t.id === r.room_type_id)?.name}{r.status === "dirty" ? " · to clean" : ""}</span>
              </button>
            ))}
          </div>
          {freeRooms.length === 0 && <p className="text-sm text-muted">No other room is free for these nights.</p>}
          {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
        </Sheet>
      )}
      {panel === "dates" && <Dates stay={stay} busy={busy} error={error} onClose={() => { setPanel(null); setError(""); }} onSubmit={(out) => act("change_dates", { check_out: out }, "Dates changed")} />}
      {panel === "charge" && <Charge busy={busy} error={error} onClose={() => { setPanel(null); setError(""); }}
        onSubmit={async (name, amount, rate) => {
          setBusy(true);
          const { error } = await supabase.rpc("add_stay_charge", { p_stay: stay.id, p_name: name, p_amount: amount, p_qty: 1, p_tax_rate: rate });
          setBusy(false);
          if (error) return setError(errorText(error));
          setPanel(null);
          load();
        }} />}
      {panel === "advance" && <Advance uae={uae} busy={busy} error={error} onClose={() => { setPanel(null); setError(""); }}
        onSubmit={async (method, amount, ref) => {
          setBusy(true);
          const { error } = await supabase.rpc("add_stay_payment", { p_stay: stay.id, p_method: method, p_amount: amount, p_reference: ref });
          setBusy(false);
          if (error) return setError(errorText(error));
          toast("Advance saved", "ok");
          setPanel(null);
          load();
        }} />}
      {panel === "pay" && order && (
        <Pay stay={stay} order={order} due={due} advances={advances} uae={uae} busy={busy} error={error} onClose={() => { setPanel(null); setError(""); }}
          onSubmit={async (payments) => {
            setBusy(true);
            setError("");
            if (order.status === "open") {
              const { error } = await supabase.rpc("settle_order", { p_order_id: order.id, p_payments: payments, p_discount: 0, p_benefits: null });
              if (error) {
                setBusy(false);
                return setError(errorText(error));
              }
            }
            setBusy(false);
            const ok = await act("check_out", {}, "Checked out. Room marked to clean.");
            if (ok) window.open(`/print/bill/${order.id}`, "_blank");
          }} />
      )}
    </div>
  );
}

function StatusPill({ s }: { s: Stay }) {
  const map = { booked: ["Booked", "bg-[#2563eb]/10 text-[#1d4ed8]"], in_house: ["In house", "bg-brand text-white"], checked_out: ["Checked out", "bg-track text-muted"], cancelled: ["Cancelled", "bg-nonveg/10 text-nonveg"], no_show: ["No-show", "bg-track text-muted"] } as const;
  const [label, cls] = map[s.status];
  return <span className={`shrink-0 text-xs font-extrabold rounded-full px-3 py-1.5 ${cls}`}>{label}</span>;
}
function Fact({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-col"><span className="text-xs font-bold text-muted">{label}</span><span className="font-semibold break-words">{value}</span></div>;
}
function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return <div className={`flex justify-between gap-3 ${muted ? "text-muted" : ""}`}><span>{label}</span><span>{value}</span></div>;
}
const field = "min-h-12 rounded-xl border border-line px-3 text-[15px] text-ink bg-white";

function CheckIn({ stay, rooms, busyRooms, busy, error, pending, canSkip, onClose, onSubmit }: {
  stay: Stay; rooms: Room[]; busyRooms: { room_id: string }[]; busy: boolean; error: string; pending: string[]; canSkip: boolean; onClose: () => void; onSubmit: (info: Record<string, unknown>) => void;
}) {
  const [skip, setSkip] = useState(false);
  const [foreign, setForeign] = useState(stay.foreign_guest || (stay.guest_country ? stay.guest_country !== "IN" && stay.guest_country !== "AE" : false));
  const [name, setName] = useState(stay.guest_name);
  const [phone, setPhone] = useState(stay.guest_phone ?? "");
  const [idType, setIdType] = useState("Aadhaar");
  const [idNo, setIdNo] = useState("");
  const [nationality, setNationality] = useState(stay.nationality ?? "");
  const [passport, setPassport] = useState("");
  const [visa, setVisa] = useState("");
  const [adults, setAdults] = useState(stay.adults);
  const [children, setChildren] = useState(stay.children);
  const free = rooms.filter((r) => r.room_type_id === stay.room_type_id && r.status !== "out_of_order" && !busyRooms.some((b) => b.room_id === r.id));
  const [roomId, setRoomId] = useState(stay.room_id ?? free.find((r) => r.status === "ready")?.id ?? free[0]?.id ?? "");
  const chosen = rooms.find((r) => r.id === roomId);
  return (
    <Sheet title="Check in" onClose={onClose}>
      <div role="radiogroup" aria-label="Guest from" className="grid grid-cols-2 gap-1 bg-track rounded-xl p-1">
        {[false, true].map((f) => (
          <button key={String(f)} role="radio" aria-checked={foreign === f} onClick={() => setForeign(f)}
            className={`min-h-10 rounded-lg text-sm font-bold ${foreign === f ? "bg-white shadow-[var(--shadow-card)]" : "text-muted"}`}>{f ? "Foreign guest" : "From this country"}</button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name as on ID<input value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Mobile<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={field} /></label>
      {foreign ? (
        <>
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">Nationality<input value={nationality} onChange={(e) => setNationality(e.target.value)} className={field} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">Passport no.<input value={passport} onChange={(e) => setPassport(e.target.value)} className={field} /></label>
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">Visa no.<input value={visa} onChange={(e) => setVisa(e.target.value)} className={field} /></label>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">ID type
            <select value={idType} onChange={(e) => setIdType(e.target.value)} className={field}>{ID_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-muted">ID number<input value={idNo} onChange={(e) => setIdNo(e.target.value)} className={field} /></label>
        </div>
      )}
      {!foreign && <p className="-mt-1 text-xs text-muted">Only the last 4 characters of the ID number are saved.</p>}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1 text-xs font-bold text-muted">Adults<Stepper value={adults} min={1} max={20} onChange={setAdults} label="adults" /></div>
        <div className="flex flex-col gap-1 text-xs font-bold text-muted">Children<Stepper value={children} min={0} max={20} onChange={setChildren} label="children" /></div>
      </div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Room
        <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className={field}>
          {stay.room_id && <option value={stay.room_id}>Room {rooms.find((r) => r.id === stay.room_id)?.number}</option>}
          {free.filter((r) => r.id !== stay.room_id).map((r) => <option key={r.id} value={r.id}>Room {r.number}{r.status === "dirty" ? " (to clean)" : ""}</option>)}
        </select>
      </label>
      {pending.length > 0 && (
        <div role="alert" className="rounded-xl bg-warn-soft text-warn-ink p-3 text-sm flex flex-col gap-2">
          <span><strong>Not signed yet:</strong> {pending.join(", ")}. Close this and use WhatsApp or Sign here in Consent forms.</span>
          {canSkip && (
            <label className="flex items-center gap-2 font-bold">
              <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="size-5 accent-[var(--color-brand)]" />
              Check in without them (manager)
            </label>
          )}
        </div>
      )}
      {chosen?.status === "dirty" && <p className="text-xs font-bold text-warn-ink">Room {chosen.number} is not cleaned yet. Checking in anyway marks it as the guest&apos;s.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || !roomId || (pending.length > 0 && !skip)} onClick={() => onSubmit({
        room_id: roomId, guest_name: name, guest_phone: phone, foreign_guest: foreign, id_type: foreign ? "Passport" : idType, id_number: foreign ? passport : idNo,
        nationality, passport_no: passport, visa_no: visa, adults, children, allow_dirty: chosen?.status === "dirty", skip_consent: skip,
      })} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px] disabled:opacity-50">{busy ? "Checking in…" : `Check in to room ${chosen?.number ?? ""}`}</button>
    </Sheet>
  );
}

function Dates({ stay, busy, error, onClose, onSubmit }: { stay: Stay; busy: boolean; error: string; onClose: () => void; onSubmit: (out: string) => void }) {
  const [n, setN] = useState(nights(stay));
  const out = addDay(stay.check_in, n);
  return (
    <Sheet title={stay.status === "in_house" ? "Extend or shorten" : "Change dates"} onClose={onClose}>
      <p className="text-sm text-muted">Arrived {dayLabel(stay.check_in)}. Set how many nights in all.</p>
      <Stepper value={n} min={1} max={120} onChange={setN} label="nights" />
      <p className="text-sm">Leaves <strong>{dayLabel(out, { weekday: "short", day: "numeric", month: "short" })}</strong></p>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || out === stay.check_out} onClick={() => onSubmit(out)} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">Save {n} night{n > 1 ? "s" : ""}</button>
    </Sheet>
  );
}

function Charge({ busy, error, onClose, onSubmit }: { busy: boolean; error: string; onClose: () => void; onSubmit: (name: string, amount: number, rate: number) => void }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState(loc().taxName === "VAT" ? 5 : 18);
  const quick = ["Laundry", "Extra bed", "Mini bar", "Airport pickup", "Late check-out"];
  return (
    <Sheet title="Add charge" onClose={onClose}>
      <div className="flex flex-wrap gap-2">{quick.map((q) => <button key={q} onClick={() => setName(q)} className={`min-h-10 px-3 rounded-full border text-sm font-bold ${name === q ? "bg-ink text-sand border-ink" : "border-line bg-white"}`}>{q}</button>)}</div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">What for<input value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Amount (before tax)<input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} /></label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">{loc().taxName} %
          <select value={rate} onChange={(e) => setRate(Number(e.target.value))} className={field}>{[0, 5, 12, 18].map((r) => <option key={r} value={r}>{r}%</option>)}</select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || !name.trim() || !(Number(amount) > 0)} onClick={() => onSubmit(name.trim(), Number(amount), rate)} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">Add to bill</button>
    </Sheet>
  );
}

function methodsFor(uae: boolean) {
  return uae ? (["cash", "card"] as const) : (["cash", "upi", "card"] as const);
}

function Advance({ uae, busy, error, onClose, onSubmit }: { uae: boolean; busy: boolean; error: string; onClose: () => void; onSubmit: (m: string, a: number, ref: string) => void }) {
  const [method, setMethod] = useState<string>("cash");
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  return (
    <Sheet title="Take advance" onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">{methodsFor(uae).map((m) => <button key={m} onClick={() => setMethod(m)} className={`min-h-12 rounded-xl font-bold border ${method === m ? "bg-ink text-sand border-ink" : "bg-white border-line"}`}>{m.toUpperCase()}</button>)}</div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Amount<input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} /></label>
      {method !== "cash" && <label className="flex flex-col gap-1 text-xs font-bold text-muted">Reference (optional)<input value={ref} onChange={(e) => setRef(e.target.value)} className={field} /></label>}
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || !(Number(amount) > 0)} onClick={() => onSubmit(method, Number(amount), ref)} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">Save advance</button>
    </Sheet>
  );
}

function Pay({ stay, order, due, advances, uae, busy, error, onClose, onSubmit }: {
  stay: Stay; order: Order; due: number; advances: StayPayment[]; uae: boolean; busy: boolean; error: string; onClose: () => void; onSubmit: (p: Record<string, unknown>[]) => void;
}) {
  const ota = isOta(stay) && stay.payment_collect === "ota";
  const [method, setMethod] = useState<string>(ota ? "online" : "cash");
  const [tendered, setTendered] = useState("");
  const change = method === "cash" && Number(tendered) > due ? round2(Number(tendered) - due) : 0;
  const settled = order.status === "settled";
  const payments = [
    ...advances.map((a) => ({ method: a.method, amount: Number(a.amount), reference: a.reference ?? "advance" })),
    ...(due > 0 ? [{ method, amount: due, reference: method === "online" ? `${SOURCE[stay.source].label} ${stay.source_ref ?? ""}`.trim() : "", tendered: method === "cash" && tendered ? Number(tendered) : undefined }] : []),
  ];
  return (
    <Sheet title={settled ? "Check out" : "Take payment"} onClose={onClose}>
      {!settled && (
        <>
          <div className="flex items-baseline justify-between"><span className="text-muted font-bold">To pay now</span><span className="font-display text-3xl font-extrabold">{money(due)}</span></div>
          {due > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {methodsFor(uae).map((m) => <button key={m} onClick={() => setMethod(m)} className={`min-h-12 rounded-xl font-bold border ${method === m ? "bg-ink text-sand border-ink" : "bg-white border-line"}`}>{m.toUpperCase()}</button>)}
              {isOta(stay) && <button onClick={() => setMethod("online")} className={`col-span-2 min-h-12 rounded-xl font-bold border ${method === "online" ? "bg-ink text-sand border-ink" : "bg-white border-line"}`}>Paid to {SOURCE[stay.source].label}</button>}
            </div>
          )}
          {method === "cash" && due > 0 && (
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">Cash given (optional)
              <input value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className={field} />
            </label>
          )}
          {change > 0 && <p className="rounded-xl bg-brand/10 text-ink p-3 font-bold flex justify-between"><span>Give back</span><span>{money(change)}</span></p>}
          {ota && <p className="text-xs text-muted">{SOURCE[stay.source].label} took the money for this booking; it pays you after the stay.</p>}
        </>
      )}
      {settled && <p className="text-sm text-muted">The bill is paid. Check the guest out and the room goes to housekeeping.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy} onClick={() => onSubmit(payments)} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px] disabled:opacity-50">
        {busy ? "Saving…" : settled ? "Check out" : `Take ${money(due)} & check out`}
      </button>
    </Sheet>
  );
}
