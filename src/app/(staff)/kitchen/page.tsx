"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellOff, ChefHat, Undo2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import { ORDER_TYPE_LABEL, type KotStatus, type KotTicket, type OrderType } from "@/lib/types";
import { qtyWithUnit } from "@/lib/business";

type Ticket = KotTicket & {
  order: { bill_no: number; order_type: OrderType; order_note: string | null; source: string } | null;
};

type Column = "new" | "preparing" | "ready";

const COLUMNS: { id: Column; title: string; head: string; button: string; action: string; next: KotStatus }[] = [
  { id: "new", title: "New", head: "bg-orange-300 text-ink", button: "bg-brand", action: "Start cooking", next: "preparing" },
  { id: "preparing", title: "Preparing", head: "bg-amber-100 text-amber-900", button: "bg-blue-700", action: "Mark ready", next: "ready" },
  { id: "ready", title: "Ready to serve", head: "bg-green-100 text-green-900", button: "bg-ok", action: "Served", next: "served" },
];
const PREVIOUS: Partial<Record<KotStatus, KotStatus>> = { preparing: "new", ready: "preparing" };
const LATE_MINUTES = 15;

function minutesSince(iso: string, now: number) {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

/** A short two-tone chime made with Web Audio, so no sound file is needed. */
function chime(ctx: AudioContext) {
  const t = ctx.currentTime;
  [880, 1175].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + i * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.18);
    osc.stop(t + i * 0.18 + 0.32);
  });
}

export default function KitchenPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | OrderType>("all");
  const [mobileCol, setMobileCol] = useState<Column>("new");
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const soundRef = useRef(false);
  soundRef.current = soundOn;

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("kot_tickets")
      .select("*, order:orders(bill_no, order_type, order_note, source)")
      .eq("restaurant_id", restaurant.id)
      .in("status", ["new", "preparing", "ready"])
      .order("created_at", { ascending: true });
    if (error) setError(errorText(error));
    else {
      setError("");
      setTickets((data ?? []) as Ticket[]);
    }
    setLoading(false);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("kitchen-display")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "kot_tickets", filter: `restaurant_id=eq.${restaurant.id}` },
        (payload: { eventType: string }) => {
          if (payload.eventType === "INSERT" && soundRef.current && audio.current) chime(audio.current);
          load();
        },
      )
      .subscribe();
    // Timers on the cards, and a safety refresh in case a live update is missed.
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const refresh = window.setInterval(load, 60_000);
    return () => {
      supabase.removeChannel(channel);
      window.clearInterval(tick);
      window.clearInterval(refresh);
    };
  }, [supabase, restaurant.id, load]);

  async function toggleSound() {
    if (!soundOn) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audio.current && Ctx) audio.current = new Ctx();
      await audio.current?.resume();
      if (audio.current) chime(audio.current);
    }
    setSoundOn(!soundOn);
  }

  async function move(t: Ticket, status: KotStatus) {
    setBusy((b) => ({ ...b, [t.id]: true }));
    // Show the change at once; the live update confirms it.
    setTickets((ts) =>
      status === "served" ? ts.filter((x) => x.id !== t.id) : ts.map((x) => (x.id === t.id ? { ...x, status } : x)),
    );
    const { error } = await supabase.rpc("set_kot_status", { p_kot_id: t.id, p_status: status });
    if (error) {
      setError(errorText(error));
      load();
    }
    setBusy((b) => ({ ...b, [t.id]: false }));
  }

  const shown = useMemo(
    () => tickets.filter((t) => filter === "all" || t.order?.order_type === filter),
    [tickets, filter],
  );
  const byColumn = (c: Column) => shown.filter((t) => (t.status as string) === c);

  const filters: { id: "all" | OrderType; label: string }[] = [
    { id: "all", label: "All" },
    { id: "dine_in", label: "Dine-in" },
    { id: "takeaway", label: "Takeaway" },
    { id: "delivery", label: "Delivery" },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] md:min-h-screen bg-[#141311] text-sand p-3 md:p-5 flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <ChefHat size={26} aria-hidden /> Kitchen
        </h1>
        <span className="text-sm text-[#C9C4BA]">
          {byColumn("new").length} new · {byColumn("preparing").length} cooking · {byColumn("ready").length} ready
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`min-h-10 px-3 rounded-full text-sm font-semibold border ${
                filter === f.id ? "bg-orange-300 text-ink border-orange-300" : "border-[#3D3A35]"
              }`}
            >
              {f.label}
            </button>
          ))}
          <button
            onClick={toggleSound}
            aria-pressed={soundOn}
            className={`min-h-10 px-3 rounded-full text-sm font-semibold border flex items-center gap-1.5 ${
              soundOn ? "border-green-400 text-green-300" : "border-[#3D3A35]"
            }`}
          >
            {soundOn ? <Bell size={16} aria-hidden /> : <BellOff size={16} aria-hidden />}
            {soundOn ? "Sound on" : "Tap for sound"}
          </button>
        </div>
      </header>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {/* Phones: one column at a time */}
      <div className="md:hidden grid grid-cols-3 gap-1 bg-[#1F1D1A] rounded-xl p-1" role="tablist">
        {COLUMNS.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={mobileCol === c.id}
            onClick={() => setMobileCol(c.id)}
            className={`min-h-11 rounded-lg text-sm font-semibold ${mobileCol === c.id ? "bg-sand text-ink" : ""}`}
          >
            {c.title.split(" ")[0]} ({byColumn(c.id).length})
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-[#C9C4BA]">Loading orders…</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-3 items-start">
          {COLUMNS.map((col) => {
            const list = byColumn(col.id);
            return (
              <section
                key={col.id}
                aria-label={col.title}
                className={`${mobileCol === col.id ? "flex" : "hidden"} md:flex flex-col gap-3 bg-[#1F1D1A] rounded-2xl p-3`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-bold">{col.title}</h2>
                  <span className={`rounded-full px-2.5 text-sm font-bold ${col.head}`}>{list.length}</span>
                </div>
                {list.length === 0 && <p className="text-sm text-[#8A857C] py-6 text-center">Nothing here</p>}
                {list.map((t) => {
                  const mins = minutesSince(t.created_at, now);
                  const late = col.id !== "ready" && t.kind === "add" && mins >= LATE_MINUTES;
                  const cancel = t.kind === "cancel";
                  const back = PREVIOUS[t.status];
                  return (
                    <article
                      key={t.id}
                      className={`bg-white text-ink rounded-2xl overflow-hidden ${
                        cancel ? "ring-4 ring-red-500" : late ? "ring-4 ring-red-400" : ""
                      }`}
                    >
                      <div className={`flex items-start justify-between gap-2 px-3 py-2 ${cancel ? "bg-red-600 text-white" : col.head}`}>
                        <div className="min-w-0">
                          <div className="font-display text-xl font-bold leading-tight truncate">{t.label}</div>
                          <div className="text-xs font-semibold">
                            {cancel ? "CANCEL — stop preparing" : t.order ? `${ORDER_TYPE_LABEL[t.order.order_type]} · Bill #${t.order.bill_no}` : ""}
                            {t.order?.source === "qr" ? " · QR · Paid" : ""}
                          </div>
                        </div>
                        <span className={`shrink-0 text-sm font-bold ${late ? "text-red-700" : ""}`}>
                          {mins < 1 ? "now" : `${mins} min`}
                        </span>
                      </div>
                      <ul className="px-3 py-2 flex flex-col gap-1.5">
                        {t.items.map((i, idx) => (
                          <li key={idx} className="flex gap-2 text-[15px]">
                            <strong className={`min-w-8 ${cancel ? "text-red-700" : ""}`}>{cancel ? "−" : ""}{qtyWithUnit(Number(i.qty), i.unit)}×</strong>
                            <span className="flex flex-col">
                              <span className={cancel ? "line-through decoration-red-600" : ""}>{i.name}</span>
                              {i.note && <span className="text-sm font-bold text-amber-700">↳ {i.note}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {!cancel && t.order?.order_note && (
                        <p className="mx-3 mb-2 text-sm bg-amber-100 text-amber-900 rounded-lg px-2 py-1">
                          Order note: {t.order.order_note}
                        </p>
                      )}
                      <div className="flex gap-2 px-3 pb-3">
                        {back && !cancel && (
                          <button
                            aria-label="Move back"
                            disabled={busy[t.id]}
                            onClick={() => move(t, back)}
                            className="size-12 grid place-items-center rounded-xl border border-line"
                          >
                            <Undo2 size={18} />
                          </button>
                        )}
                        <button
                          disabled={busy[t.id]}
                          onClick={() => move(t, cancel ? "served" : col.next)}
                          className={`flex-1 min-h-12 rounded-xl text-white font-bold disabled:opacity-60 ${cancel ? "bg-red-600" : col.button}`}
                        >
                          {cancel ? "Got it" : col.action}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
