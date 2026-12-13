"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, Check, Pencil, QrCode, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import type { QrCallRow, QrOrderRow } from "@/lib/qr";

const ago = (iso: string) => {
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return m === 0 ? "just now" : m === 1 ? "1 min ago" : `${m} min ago`;
};

export default function QrOrdersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, isOwner } = useStaff();
  const { toast } = useNotify();
  const [orders, setOrders] = useState<QrOrderRow[]>([]);
  const [calls, setCalls] = useState<QrCallRow[]>([]);
  const [tables, setTables] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<QrOrderRow | null>(null);
  const [reason, setReason] = useState("");
  const [, tick] = useState(0);
  const confirm = settings.qr?.confirm !== false;

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 12 * 3600_000).toISOString();
    const [o, c, t] = await Promise.all([
      supabase.from("qr_orders").select("id, table_id, status, items, note, guest_name, total, pay, created_at, decided_at").eq("restaurant_id", restaurant.id).gt("created_at", since).order("created_at", { ascending: false }).limit(60),
      supabase.from("qr_calls").select("id, table_id, created_at, done_at").eq("restaurant_id", restaurant.id).is("done_at", null).gt("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).order("created_at"),
      supabase.from("dining_tables").select("id, code").eq("restaurant_id", restaurant.id),
    ]);
    setOrders((o.data ?? []) as QrOrderRow[]);
    setCalls((c.data ?? []) as QrCallRow[]);
    setTables(Object.fromEntries(((t.data ?? []) as { id: string; code: string }[]).map((x) => [x.id, x.code])));
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
    const ring = () => {
      try {
        navigator.vibrate?.([150, 80, 150]);
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        [880, 660, 880].forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          const t = ctx.currentTime + i * 0.18;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
          o.connect(g).connect(ctx.destination);
          o.start(t);
          o.stop(t + 0.35);
        });
      } catch {
        /* no sound */
      }
    };
    const ch = supabase
      .channel("qr-orders-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "qr_orders", filter: `restaurant_id=eq.${restaurant.id}` }, (p: { eventType: string; new: Record<string, unknown> }) => {
        if (p.eventType === "INSERT" && (p.new as { status: string }).status === "pending") ring();
        load();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "qr_calls", filter: `restaurant_id=eq.${restaurant.id}` }, (p: { eventType: string }) => {
        if (p.eventType === "INSERT") ring();
        load();
      })
      .subscribe();
    const id = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => {
      window.clearInterval(id);
      supabase.removeChannel(ch);
    };
  }, [supabase, restaurant.id, load]);

  const pending = useMemo(() => orders.filter((o) => o.status === "pending").reverse(), [orders]);
  const done = useMemo(() => orders.filter((o) => o.status === "accepted" || o.status === "rejected").slice(0, 20), [orders]);

  async function accept(o: QrOrderRow) {
    setBusy(o.id);
    const { error } = await supabase.rpc("qr_accept", { p_id: o.id });
    setBusy(null);
    if (error) return toast(errorText(error), "error");
    toast(`Table ${tables[o.table_id] ?? ""}: sent to the kitchen`);
    load();
  }
  async function reject() {
    if (!rejecting) return;
    setBusy(rejecting.id);
    const { error } = await supabase.rpc("qr_reject", { p_id: rejecting.id, p_reason: reason });
    setBusy(null);
    if (error) return toast(errorText(error), "error");
    setRejecting(null);
    setReason("");
    load();
  }
  async function callDone(c: QrCallRow) {
    const { error } = await supabase.rpc("qr_call_done", { p_id: c.id });
    if (error) return toast(errorText(error), "error");
    load();
  }

  return (
    <main className="p-4 md:p-6 flex flex-col gap-4 max-w-4xl">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <h1 className="text-2xl font-bold">Table orders</h1>
          <p className="text-sm text-muted">
            {confirm ? "Guests order from their phones. Check each order, then send it to the kitchen." : "Guest orders go straight to the kitchen. Calls from tables show here."}
          </p>
        </div>
        {isOwner && (
          <Link href="/settings#qr" className="min-h-10 px-4 rounded-full border border-line bg-white text-sm font-bold inline-flex items-center gap-1.5">
            <QrCode size={15} aria-hidden /> QR settings
          </Link>
        )}
      </div>

      {calls.length > 0 && (
        <section aria-label="Waiter calls" className="flex flex-col gap-2">
          {calls.map((c) => (
            <div key={c.id} className="rounded-[20px] bg-[#FFF4E5] border border-[#f5c98a] px-4 py-3 flex items-center gap-3">
              <BellRing size={22} className="text-brand shrink-0" aria-hidden />
              <div className="flex-1">
                <div className="font-bold">Table {tables[c.table_id] ?? "?"} is calling</div>
                <div className="text-xs text-muted">{ago(c.created_at)}</div>
              </div>
              <button onClick={() => callDone(c)} className="min-h-11 px-4 rounded-full bg-ink text-white text-sm font-bold">
                On my way
              </button>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Waiting for you" className="flex flex-col gap-3">
        <h2 className="text-sm font-bold text-muted uppercase tracking-wide">Waiting ({pending.length})</h2>
        {pending.length === 0 && <p className="bg-white rounded-[20px] p-6 text-center text-muted">No new orders from tables.</p>}
        {pending.map((o) => (
          <article key={o.id} className="bg-white rounded-[24px] p-4 flex flex-col gap-3 border-2 border-brand/30">
            <div className="flex items-start gap-3">
              <span className="size-12 rounded-2xl bg-ink text-white grid place-items-center font-extrabold text-lg shrink-0">{tables[o.table_id] ?? "?"}</span>
              <div className="flex-1 min-w-0">
                <div className="font-bold">Table {tables[o.table_id] ?? "?"}{o.guest_name ? ` · ${o.guest_name}` : ""}</div>
                <div className="text-xs text-muted">
                  {ago(o.created_at)} · {o.pay === "online" ? "Paid online ✓" : "Pays at the counter"}
                </div>
              </div>
              <span className="font-extrabold text-lg">{money(o.total)}</span>
            </div>
            <ul className="text-[15px] flex flex-col gap-1 bg-sand rounded-2xl px-4 py-3">
              {o.items.map((x, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-bold w-8">{x.qty}×</span>
                  <span className="flex-1">
                    {x.name}
                    {x.note ? <span className="text-muted"> · {x.note}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
            {o.note && <p className="text-sm rounded-xl bg-[#FFF4E5] px-3 py-2">Note: {o.note}</p>}
            <div className="flex flex-wrap gap-2 justify-end">
              <button onClick={() => setRejecting(o)} disabled={busy === o.id} className="min-h-11 px-4 rounded-full border border-line text-sm font-bold inline-flex items-center gap-1.5">
                <X size={16} aria-hidden /> Can&apos;t take
              </button>
              <Link href={`/tables`} className="min-h-11 px-4 rounded-full border border-line text-sm font-bold inline-flex items-center gap-1.5">
                <Pencil size={15} aria-hidden /> Change after
              </Link>
              <button onClick={() => accept(o)} disabled={busy === o.id} className="min-h-11 px-5 rounded-full bg-brand text-white text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
                <Check size={16} aria-hidden /> {busy === o.id ? "Sending…" : "Accept · send KOT"}
              </button>
            </div>
          </article>
        ))}
      </section>

      {done.length > 0 && (
        <section aria-label="Earlier" className="flex flex-col gap-2">
          <h2 className="text-sm font-bold text-muted uppercase tracking-wide">Earlier today</h2>
          <ul className="bg-white rounded-[20px] divide-y divide-line">
            {done.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="font-bold w-16">T {tables[o.table_id] ?? "?"}</span>
                <span className="flex-1 truncate text-muted">{o.items.map((x) => `${x.qty} ${x.name}`).join(", ")}</span>
                <span className={`font-bold ${o.status === "accepted" ? "text-ok" : "text-[#B42318]"}`}>{o.status === "accepted" ? (o.pay === "online" ? "Paid online ✓" : "Sent") : "Not taken"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {rejecting && (
        <div role="dialog" aria-modal="true" aria-labelledby="rej-h" className="fixed inset-0 z-50 bg-black/40 grid place-items-end md:place-items-center p-3">
          <div className="bg-white rounded-[24px] p-5 w-full max-w-md flex flex-col gap-3">
            <h2 id="rej-h" className="text-lg font-bold">Can&apos;t take this order?</h2>
            <p className="text-sm text-muted">The guest sees this message on their phone.</p>
            <div className="flex flex-wrap gap-2">
              {["Item finished", "Kitchen closing", "Please order with the waiter"].map((r) => (
                <button key={r} onClick={() => setReason(r)} className={`min-h-10 px-3 rounded-full text-sm font-semibold ${reason === r ? "bg-ink text-white" : "bg-sand"}`}>
                  {r}
                </button>
              ))}
            </div>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder="Or type a reason" className="min-h-12 border border-line rounded-2xl px-4" />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setRejecting(null)} className="min-h-11 px-4 rounded-full border border-line font-bold text-sm">
                Back
              </button>
              <button onClick={reject} disabled={busy === rejecting.id} className="min-h-11 px-5 rounded-full bg-[#B42318] text-white font-bold text-sm">
                Tell the guest
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
