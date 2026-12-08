"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, RefreshCw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, timeAgo } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Stepper } from "@/components/lodge/BookingSheet";
import { channelSetup, pushChannel } from "@/lib/lodge";
import type { RoomType } from "@/lib/types";

type Ch = { zs_property_id: number | null; enabled: boolean; hold_back: number; last_push_at: string | null; last_push_error: string | null; last_event_at: string | null };
type Ev = { id: string; type: string; received_at: string; result: string | null };

const SITES = [
  { key: "booking_com", label: "Booking.com", color: "#003580" },
  { key: "agoda", label: "Agoda", color: "#b91c1c" },
  { key: "expedia", label: "Expedia", color: "#a16207" },
  { key: "mmt", label: "MakeMyTrip / Goibibo", color: "#c2410c" },
  { key: "airbnb", label: "Airbnb", color: "#be123c" },
];

/** Three steps, one at a time: create the hotel at the channel manager, send room types, connect each site. */
export default function ChannelsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const [ch, setCh] = useState<Ch | null>(null);
  const [types, setTypes] = useState<RoomType[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [sandbox, setSandbox] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    await supabase.rpc("save_channel_settings", { p_restaurant: restaurant.id, p_info: {} });
    const [c, t, e] = await Promise.all([
      supabase.from("channel_settings").select("*").eq("restaurant_id", restaurant.id).single(),
      supabase.from("room_types").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("channel_events").select("id, type, received_at, result").eq("restaurant_id", restaurant.id).order("received_at", { ascending: false }).limit(12),
    ]);
    setCh((c.data ?? null) as Ch | null);
    setTypes((t.data ?? []) as RoomType[]);
    setEvents((e.data ?? []) as Ev[]);
    try {
      const s = await channelSetup<{ configured: boolean; sandbox?: boolean }>(restaurant.id, "status");
      setConfigured(s.configured !== false);
      setSandbox(Boolean(s.sandbox));
    } catch {
      setConfigured(false);
    }
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!can("settings")) return <p className="p-6 text-muted">Only the owner or a manager can connect booking sites.</p>;

  async function testBooking() {
    setBusy("test_booking");
    try {
      const r = await channelSetup<{ reference?: string; guest?: string; checkIn?: string }>(restaurant.id, "test_booking");
      toast(`Test booking ${r.reference ?? ""} for ${r.guest ?? "a guest"} sent. It should appear here in a few seconds.`, "ok");
      setTimeout(() => load(), 6000);
    } catch (e) {
      toast(errorText(e), "error");
    }
    setBusy("");
  }

  async function run(action: string, extra: Record<string, unknown> = {}, ok?: string) {
    setBusy(action);
    try {
      const res = await channelSetup<{ url?: string }>(restaurant.id, action, extra);
      if (res.url) window.open(res.url, "_blank", "noopener");
      if (ok) toast(ok, "ok");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    }
    setBusy("");
  }

  async function save(info: Record<string, unknown>) {
    const { error } = await supabase.rpc("save_channel_settings", { p_restaurant: restaurant.id, p_info: info });
    if (error) return toast(errorText(error), "error");
    await load();
  }

  const mapped = types.length > 0 && types.every((t) => t.zs_room_type_id && t.zs_rate_plan_id);
  const step = !ch?.zs_property_id ? 1 : !mapped ? 2 : 3;

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 max-w-2xl w-full mx-auto flex flex-col gap-4">
      <header>
        <h1 className="font-display">Online bookings</h1>
        <p className="text-sm text-muted">Booking.com, Agoda and other sites get your free rooms and prices from here, and their bookings come straight to the front desk. A room sold on one site closes on all of them.</p>
      </header>

      {configured === false && (
        <div className="rounded-[20px] bg-warn-soft text-warn-ink p-4 text-sm">The channel manager is not switched on for this app yet. Ask your software provider; nothing else is needed from you.</div>
      )}

      <Step n={1} done={step > 1} title="Create your hotel at the channel manager" active={step === 1}>
        <p className="text-sm text-muted">Uses your hotel name, address and room types. Done once.</p>
        <button disabled={!configured || busy !== "" || types.length === 0} onClick={() => run("property", {}, "Hotel created")} className="min-h-12 px-5 rounded-full bg-brand text-white font-bold disabled:opacity-50">{busy === "property" ? "Creating…" : "Create hotel"}</button>
        {types.length === 0 && <p className="text-xs text-muted">Add room types in Rooms and prices first.</p>}
      </Step>

      <Step n={2} done={step > 2} title="Send your room types" active={step === 2}>
        <p className="text-sm text-muted">Each room type gets a room-only price plan. Run it again after you add a room type.</p>
        <ul className="text-sm flex flex-col gap-1">
          {types.map((t) => (
            <li key={t.id} className="flex justify-between"><span className="font-semibold">{t.name}</span><span className={t.zs_room_type_id ? "text-ok font-bold" : "text-muted"}>{t.zs_room_type_id ? `Matched #${t.zs_room_type_id}` : "Not sent"}</span></li>
          ))}
        </ul>
        <button disabled={!ch?.zs_property_id || busy !== ""} onClick={() => run("catalog", {}, "Room types sent")} className="min-h-12 px-5 rounded-full bg-brand text-white font-bold disabled:opacity-50">{busy === "catalog" ? "Sending…" : "Send room types"}</button>
      </Step>

      <Step n={3} done={false} title="Connect each booking site" active={step === 3}>
        <p className="text-sm text-muted">Opens a secure page where you sign in to the site and approve the link. Your password never comes to this app.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SITES.map((s) => (
            <button key={s.key} disabled={step < 3 || busy !== ""} onClick={() => run("connect", { channel: s.key })} className="min-h-12 rounded-full bg-white font-bold flex items-center gap-3 px-4 disabled:opacity-50">
              <span className="size-3 rounded-full" style={{ background: s.color }} aria-hidden />{s.label}<ExternalLink size={15} className="ml-auto text-muted" aria-hidden />
            </button>
          ))}
        </div>
      </Step>

      {ch?.zs_property_id && (
        <section className="bg-white rounded-[24px] p-5 flex flex-col gap-4">
          <label className="flex items-center gap-3 min-h-12">
            <input type="checkbox" checked={ch.enabled} onChange={(e) => save({ enabled: e.target.checked })} className="size-5 accent-[var(--color-brand)]" />
            <span className="flex-1"><span className="font-bold block">Sell rooms online</span><span className="text-sm text-muted">Off: the sites show you as full; bookings already made still come in.</span></span>
          </label>
          <div className="flex items-center gap-3">
            <span className="flex-1"><span className="font-bold block">Keep rooms for walk-ins</span><span className="text-sm text-muted">These rooms of each type never go online.</span></span>
            <Stepper value={ch.hold_back} min={0} max={10} onChange={(v) => save({ hold_back: v })} label="rooms kept" />
          </div>
          <div className="text-sm text-muted flex flex-col gap-1">
            <span>Last sent: <strong className="text-ink">{ch.last_push_at ? timeAgo(ch.last_push_at) : "not yet"}</strong></span>
            <span>Last message from the sites: <strong className="text-ink">{ch.last_event_at ? timeAgo(ch.last_event_at) : "none yet"}</strong></span>
            {ch.last_push_error && <span className="text-nonveg font-semibold">Problem: {ch.last_push_error}</span>}
          </div>
          <button disabled={busy !== ""} onClick={async () => { setBusy("push"); const r = await pushChannel(restaurant.id, { rates: true }); setBusy(""); toast(r?.ok ? "Rooms and prices sent to every site" : r?.error ?? r?.skipped ?? "Could not send", r?.ok ? "ok" : "error"); load(); }}
            className="min-h-12 rounded-full bg-white font-bold flex items-center justify-center gap-2"><RefreshCw size={16} aria-hidden /> {busy === "push" ? "Sending…" : "Send all rooms and prices now"}</button>
          <p className="text-xs text-muted">Everything is also sent again every night at 3 am, in case anything was missed.</p>
        </section>
      )}

      {sandbox && step >= 3 && (
        <section className="bg-white rounded-[24px] p-5 flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-bold">Test mode</h2>
            <p className="text-sm text-muted">You are on a test key. Make a pretend Booking.com booking a week from today and watch it reach the front desk.</p>
          </div>
          <button onClick={testBooking} disabled={busy !== ""} className="min-h-12 rounded-full bg-ink text-white font-bold disabled:opacity-50">
            {busy === "test_booking" ? "Sending…" : "Make a test booking"}
          </button>
        </section>
      )}

      {events.length > 0 && (
        <section className="bg-white rounded-[24px] p-5">
          <h2 className="text-lg font-bold mb-2">Recent messages</h2>
          <ul className="text-sm flex flex-col gap-1.5">
            {events.map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span>{e.type.replace("channel.booking.", "Booking ").replace("channel.", "").replace(/\./g, " ")}</span>
                <span className="text-muted shrink-0">{e.result ?? ""} · {timeAgo(e.received_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Step({ n, title, done, active, children }: { n: number; title: string; done: boolean; active: boolean; children: React.ReactNode }) {
  return (
    <section className={`rounded-[24px] p-5 flex flex-col gap-3 ${active ? "bg-white ring-2 ring-[var(--color-bright)]" : "bg-white/70"}`}>
      <div className="flex items-center gap-3">
        <span className={`size-8 rounded-full grid place-items-center font-bold text-sm ${done ? "bg-ok text-white" : active ? "bg-bright text-on-bright" : "bg-sand text-muted"}`}>{done ? <Check size={16} /> : n}</span>
        <h2 className={`text-lg font-bold ${active || done ? "" : "text-muted"}`}>{title}</h2>
      </div>
      {(active || n === 3) && <div className="flex flex-col gap-3 pl-11">{children}</div>}
    </section>
  );
}
