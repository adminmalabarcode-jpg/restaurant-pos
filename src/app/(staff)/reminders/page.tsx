"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import { Bell, Cake, CalendarCheck, Heart, MessageCircle, RefreshCw, Repeat, Settings2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText } from "@/lib/format";
import { DEFAULT_TEXTS, PLACEHOLDERS, REMINDER_KINDS, fillText, waLink, type QueueItem } from "@/lib/reminders";
import type { ReminderKind, ReminderSettings } from "@/lib/types";

const ICON: Record<ReminderKind, typeof Bell> = { confirm: CalendarCheck, before: Bell, rebook: Repeat, birthday: Cake, miss: Heart };

export default function RemindersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can } = useStaff();
  const { toast } = useNotify();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [sentToday, setSentToday] = useState(0);
  const [setup, setSetup] = useState(false);
  const r = settings.reminders;

  const link =
    typeof window !== "undefined" && restaurant.booking_slug && settings.booking.online
      ? `${window.location.origin}/book/${restaurant.booking_slug}`
      : restaurant.phone ?? "";

  const load = useCallback(async () => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const [{ data, error }, { count }] = await Promise.all([
      supabase.rpc("reminder_queue", { p_restaurant: restaurant.id }),
      supabase.from("reminder_log").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id).eq("skipped", false).gte("created_at", start.toISOString()),
    ]);
    if (error) toast(errorText(error), "error");
    setQueue((data ?? []) as QueueItem[]);
    setSentToday(count ?? 0);
  }, [supabase, restaurant.id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function done(q: QueueItem, skipped: boolean) {
    setQueue((l) => (l ?? []).filter((x) => !(x.kind === q.kind && x.phone === q.phone && x.ref === q.ref)));
    if (!skipped) setSentToday((n) => n + 1);
    const { error } = await supabase.rpc("log_reminder", {
      p_restaurant: restaurant.id,
      p_kind: q.kind,
      p_phone: q.phone,
      p_ref: q.ref,
      p_customer: q.customer_id,
      p_appointment: q.appointment_id,
      p_skipped: skipped,
    });
    if (error) toast(errorText(error), "error");
  }

  function send(q: QueueItem) {
    const text = fillText(r.texts[q.kind] || DEFAULT_TEXTS[q.kind], q, restaurant.name, link);
    window.open(waLink(q.phone, text), "_blank");
    done(q, false);
  }

  function why(q: QueueItem) {
    const at = q.starts_at ? new Date(q.starts_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: loc().timeZone }) : "";
    const day = q.day ? new Date(`${q.day}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
    switch (q.kind) {
      case "confirm":
        return `Booked for ${at}${q.stylist ? ` · ${q.stylist}` : ""}`;
      case "before":
        return `Coming ${at}${q.stylist ? ` · ${q.stylist}` : ""}`;
      case "birthday":
        return `Birthday ${day}`;
      default:
        return `Last visit ${day}`;
    }
  }

  const on = REMINDER_KINDS.filter((k) => r[k.kind]);

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Client alerts</h1>
          <p className="text-sm text-muted">
            WhatsApp messages to send today{sentToday ? ` · ${sentToday} sent` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} aria-label="Refresh" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
            <RefreshCw size={18} />
          </button>
          {can("settings") && (
            <button onClick={() => setSetup(true)} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white border border-line font-bold">
              <Settings2 size={16} aria-hidden /> Set up
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {REMINDER_KINDS.map((k) => {
          const Icon = ICON[k.kind];
          const n = (queue ?? []).filter((q) => q.kind === k.kind).length;
          return (
            <span key={k.kind} className={`flex items-center gap-1.5 px-3 min-h-9 rounded-full text-xs font-bold ${r[k.kind] ? "bg-white border border-line" : "bg-track text-muted line-through"}`}>
              <Icon size={14} aria-hidden /> {k.short}
              {r[k.kind] && n > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-brand text-white grid place-items-center">{n}</span>}
            </span>
          );
        })}
      </div>

      {queue === null ? (
        <p className="text-muted text-center py-6">Loading…</p>
      ) : queue.length === 0 ? (
        <div className="bg-white border border-line rounded-2xl p-8 text-center text-muted flex flex-col items-center gap-2">
          <MessageCircle size={28} aria-hidden />
          {on.length === 0 ? "All alerts are off. Tap Set up to turn some on." : "All done for today. New ones appear as bookings come in."}
        </div>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {queue.map((q) => {
            const Icon = ICON[q.kind];
            return (
              <li key={`${q.kind}-${q.phone}-${q.ref}`} className="flex items-center gap-3 px-4 py-3">
                <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0">
                  <Icon size={17} aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{q.name || q.phone}</span>
                  <span className="block text-xs text-muted truncate">
                    {REMINDER_KINDS.find((k) => k.kind === q.kind)?.label} · {why(q)}
                  </span>
                </span>
                <button onClick={() => done(q, true)} aria-label={`Skip ${q.name ?? q.phone}`} className="size-10 grid place-items-center rounded-xl text-muted">
                  <X size={18} />
                </button>
                <button onClick={() => send(q)} className="min-h-10 px-3 rounded-xl bg-[#1FA855] text-white font-bold text-sm flex items-center gap-1.5">
                  <MessageCircle size={15} aria-hidden /> Send
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted px-1">
        Send opens WhatsApp with the message ready; tap send there. It is free. Sending fully by itself needs a paid WhatsApp Business API plan.
      </p>

      {setup && <SetupSheet initial={r} onClose={() => setSetup(false)} onSaved={() => { setSetup(false); load(); }} />}
    </div>
  );
}

function SetupSheet({ initial, onClose, onSaved }: { initial: ReminderSettings; onClose: () => void; onSaved: () => void }) {
  const { updateSettings, restaurant } = useStaff();
  const { toast } = useNotify();
  const [r, setR] = useState<ReminderSettings>(initial);
  const [edit, setEdit] = useState<ReminderKind | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const texts = Object.fromEntries(Object.entries(r.texts).filter(([k, v]) => v && v.trim() && v.trim() !== DEFAULT_TEXTS[k as ReminderKind]));
      await updateSettings({ reminders: { ...r, texts } });
      toast("Client alerts saved");
      onSaved();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Number(v.replace(/\D/g, "")) || min));
  const sample: QueueItem = { kind: "confirm", customer_id: null, name: "Priya", phone: "", ref: "", appointment_id: null, starts_at: new Date(Date.now() + 86_400_000).toISOString(), day: null, stylist: "Anu" };

  return (
    <Sheet title="Client alerts" onClose={onClose}>
      <ul className="flex flex-col divide-y divide-line">
        {REMINDER_KINDS.map((k) => (
          <li key={k.kind} className="py-3 flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <label className="flex-1 flex items-center gap-3 font-semibold">
                <input type="checkbox" checked={r[k.kind]} onChange={(e) => setR({ ...r, [k.kind]: e.target.checked })} className="size-5 accent-brand" />
                {k.label}
              </label>
              <button onClick={() => setEdit(edit === k.kind ? null : k.kind)} className="text-sm font-bold text-brand">
                {edit === k.kind ? "Done" : "Message"}
              </button>
            </div>
            {k.kind === "before" && r.before && (
              <label className="flex items-center gap-2 text-sm pl-8">
                Send
                <select value={r.before_hours} onChange={(e) => setR({ ...r, before_hours: Number(e.target.value) })} className="min-h-9 rounded-lg border border-line px-2 bg-white">
                  {[2, 3, 6, 12, 24, 48].map((h) => <option key={h} value={h}>{h} hours</option>)}
                </select>
                before
              </label>
            )}
            {k.kind === "rebook" && r.rebook && (
              <label className="flex items-center gap-2 text-sm pl-8">
                After
                <input inputMode="numeric" value={r.rebook_days} onChange={(e) => setR({ ...r, rebook_days: num(e.target.value, 1, 365) })} className="w-16 min-h-9 rounded-lg border border-line px-2 text-center" />
                days from last visit
              </label>
            )}
            {k.kind === "miss" && r.miss && (
              <label className="flex items-center gap-2 text-sm pl-8">
                No visit for
                <input inputMode="numeric" value={r.miss_days} onChange={(e) => setR({ ...r, miss_days: num(e.target.value, 7, 730) })} className="w-16 min-h-9 rounded-lg border border-line px-2 text-center" />
                days
              </label>
            )}
            {k.kind === "birthday" && r.birthday && <p className="text-xs text-muted pl-8">Shows up to a week before. Add birthdays on each client&apos;s page.</p>}
            {edit === k.kind && (
              <div className="flex flex-col gap-1.5 pl-8">
                <textarea rows={3} value={r.texts[k.kind] ?? DEFAULT_TEXTS[k.kind]} onChange={(e) => setR({ ...r, texts: { ...r.texts, [k.kind]: e.target.value } })} className="rounded-xl border border-line p-2 text-sm" />
                <p className="text-xs text-muted">Filled in for each client: {PLACEHOLDERS.join(" ")}</p>
                <p className="text-xs rounded-xl bg-[#E7F6EC] p-2">{fillText(r.texts[k.kind] ?? DEFAULT_TEXTS[k.kind], { ...sample, kind: k.kind }, restaurant.name, "…/book")}</p>
                <button onClick={() => setR({ ...r, texts: { ...r.texts, [k.kind]: DEFAULT_TEXTS[k.kind] } })} className="self-start text-xs font-bold text-muted">
                  Use the standard message
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button disabled={busy} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
        {busy ? "Saving…" : "Save"}
      </button>
    </Sheet>
  );
}
