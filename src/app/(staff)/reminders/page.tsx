"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import { Bell, Cake, CalendarCheck, Check, Heart, MessageCircle, RefreshCw, Repeat, Settings2, X } from "lucide-react";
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
  const [kind, setKind] = useState<ReminderKind | "all">("all");
  const [status, setStatus] = useState<Record<string, "opened" | "skipped" | "failed">>({});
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
    setStatus({});
    setSentToday(count ?? 0);
  }, [supabase, restaurant.id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const keyOf = (q: QueueItem) => `${q.kind}-${q.phone}-${q.ref}`;

  async function done(q: QueueItem, skipped: boolean) {
    const key = keyOf(q);
    setStatus((m) => ({ ...m, [key]: skipped ? "skipped" : "opened" }));
    const { error } = await supabase.rpc("log_reminder", {
      p_restaurant: restaurant.id,
      p_kind: q.kind,
      p_phone: q.phone,
      p_ref: q.ref,
      p_customer: q.customer_id,
      p_appointment: q.appointment_id,
      p_skipped: skipped,
    });
    if (error) {
      setStatus((m) => ({ ...m, [key]: "failed" }));
      toast(errorText(error), "error", { title: "Not marked as done", action: { label: "Try again", onClick: () => done(q, skipped) } });
      return;
    }
    if (!skipped) setSentToday((n) => n + 1);
  }

  function send(q: QueueItem) {
    const text = fillText(r.texts[q.kind] || DEFAULT_TEXTS[q.kind], q, restaurant.name, link);
    const w = window.open(waLink(q.phone, text), "_blank");
    if (!w) {
      setStatus((m) => ({ ...m, [keyOf(q)]: "failed" }));
      return toast("Your browser blocked WhatsApp from opening. Allow pop-ups for this site and try again.", "error", { title: "WhatsApp did not open" });
    }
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
  const all = queue ?? [];
  const list = kind === "all" ? all : all.filter((q) => q.kind === kind);
  const doneN = list.filter((q) => status[keyOf(q)] === "opened" || status[keyOf(q)] === "skipped").length;
  const next = list.find((q) => !status[keyOf(q)] || status[keyOf(q)] === "failed");
  const TONE: Record<ReminderKind, [string, string]> = {
    confirm: ["#E0E7FF", "#3730A3"],
    before: ["#FFF4E8", "#C2410C"],
    rebook: ["#DCFCE7", "#15803D"],
    birthday: ["#FCE7F3", "#BE185D"],
    miss: ["#FEF3C7", "#8A5A00"],
  };

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">Client alerts</h1>
          <p className="text-sm text-ink-2 mt-1">
            WhatsApp messages to send today · {all.length} waiting{sentToday ? ` · ${sentToday} sent` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} aria-label="Refresh" className="size-[46px] grid place-items-center rounded-2xl bg-white border border-line mc-tap">
            <RefreshCw size={18} />
          </button>
          {can("settings") && (
            <button onClick={() => setSetup(true)} className="flex items-center gap-2 h-[46px] px-4 rounded-2xl bg-white border border-line font-bold text-sm mc-tap">
              <Settings2 size={16} aria-hidden /> Set up
            </button>
          )}
        </div>
      </header>

      <div className="mc-rise grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <button aria-pressed={kind === "all"} onClick={() => setKind("all")} className={`rounded-[20px] p-3.5 text-left flex flex-col gap-1 border transition-colors ${kind === "all" ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>
          <span className="text-xs font-bold opacity-80">All</span>
          <span className="font-display text-[28px] leading-none">{all.length}</span>
        </button>
        {REMINDER_KINDS.map((k) => {
          const Icon = ICON[k.kind];
          const n = all.filter((q) => q.kind === k.kind).length;
          const sel = kind === k.kind;
          return (
            <button key={k.kind} aria-pressed={sel} onClick={() => setKind(k.kind)} className={`rounded-[20px] p-3.5 text-left flex flex-col gap-1 border transition-colors ${sel ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"} ${r[k.kind] ? "" : "opacity-50"}`}>
              <span className="flex items-center gap-1.5 text-xs font-bold">
                <span style={{ background: TONE[k.kind][0], color: TONE[k.kind][1] }} className="size-6 rounded-lg grid place-items-center">
                  <Icon size={13} aria-hidden />
                </span>
                {k.short}
              </span>
              <span className="font-display text-[28px] leading-none">{r[k.kind] ? n : "Off"}</span>
            </button>
          );
        })}
      </div>

      {list.length > 0 && (
        <div className="mc-rise bg-white border border-line rounded-[22px] p-4 flex flex-wrap items-center gap-4">
          <div className="flex-[1_1_220px] flex flex-col gap-1.5">
            <span className="text-sm font-bold">
              {doneN} of {list.length} done
            </span>
            <span className="h-2.5 rounded-full bg-track overflow-hidden">
              <span style={{ width: `${(doneN / list.length) * 100}%` }} className="block h-full rounded-full bg-[#1FA855] transition-[width] duration-500" />
            </span>
          </div>
          {next ? (
            <button onClick={() => send(next)} className="h-12 px-5 rounded-2xl bg-[#1FA855] text-white font-bold flex items-center gap-2 mc-tap">
              <MessageCircle size={17} aria-hidden /> Send next · {next.name || next.phone}
            </button>
          ) : (
            <span className="h-12 px-5 rounded-2xl bg-[#ECFDF3] text-[#15803D] font-bold flex items-center gap-2 mc-pop">
              <Check size={17} aria-hidden /> All done
            </span>
          )}
        </div>
      )}

      {queue === null ? (
        <p className="text-muted text-center py-6">Loading…</p>
      ) : list.length === 0 ? (
        <div className="bg-white border border-line rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
          <MessageCircle size={28} aria-hidden />
          {on.length === 0 ? "All alerts are off. Tap Set up to turn some on." : "All done for today. New ones appear as bookings come in."}
        </div>
      ) : (
        <ul className="grid lg:grid-cols-2 gap-3">
          {list.map((q, i) => {
            const Icon = ICON[q.kind];
            const st = status[keyOf(q)];
            const text = fillText(r.texts[q.kind] || DEFAULT_TEXTS[q.kind], q, restaurant.name, link);
            return (
              <li key={keyOf(q)} style={{ animationDelay: `${Math.min(i, 10) * 0.03}s` }} className={`mc-rise bg-white border rounded-[22px] p-4 flex flex-col gap-3 transition-opacity ${st === "failed" ? "border-[#FCA5A5]" : "border-line"} ${st === "opened" || st === "skipped" ? "opacity-60" : ""}`}>
                <div className="flex items-center gap-3">
                  <span style={{ background: TONE[q.kind][0], color: TONE[q.kind][1] }} className="size-11 rounded-2xl grid place-items-center shrink-0">
                    <Icon size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold truncate">{q.name || q.phone}</span>
                    <span className="block text-xs text-muted truncate">
                      {REMINDER_KINDS.find((k) => k.kind === q.kind)?.label} · {why(q)}
                    </span>
                  </span>
                  {st === "opened" && <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] mc-pop">Opened in WhatsApp</span>}
                  {st === "skipped" && <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-track text-ink-2">Skipped</span>}
                  {st === "failed" && <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-[#FDECEC] text-[#B91C1C] animate-[mc-shake_.4s_ease]">Failed</span>}
                </div>
                <p className="text-[13px] leading-snug rounded-2xl rounded-tl-md bg-[#E7F6EC] text-[#14532D] px-3 py-2.5 line-clamp-3">{text}</p>
                {(!st || st === "failed") && (
                  <div className="flex gap-2">
                    <button onClick={() => done(q, true)} className="h-10 px-3.5 rounded-xl border border-line font-bold text-sm flex items-center gap-1.5 mc-tap">
                      <X size={15} aria-hidden /> Skip
                    </button>
                    <button onClick={() => send(q)} className="flex-1 h-10 px-3 rounded-xl bg-[#1FA855] text-white font-bold text-sm flex items-center justify-center gap-1.5 mc-tap">
                      <MessageCircle size={15} aria-hidden /> {st === "failed" ? "Try again" : "Send on WhatsApp"}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted px-1">
        Send opens WhatsApp with the message ready; tap send there. The app can see that WhatsApp opened, not whether you pressed send. Sending fully by itself needs a paid WhatsApp Business API plan.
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
      <ul className="flex flex-col divide-y divide-sand">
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
