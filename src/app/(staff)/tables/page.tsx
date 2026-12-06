"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import type { DiningArea, DiningTable, Order, TableReservation } from "@/lib/types";
import { KITCHEN_BADGE, useKitchenStatus } from "@/lib/useKitchenStatus";
import { TableArt, type TableStatus } from "@/components/tables/TableArt";
import { TablePanel, ReserveSheet } from "@/components/tables/TablePanel";
import { Sheet } from "@/components/Sheet";

const STATUS: Record<TableStatus, { label: string; dot: string }> = {
  free: { label: "Free", dot: "#22c55e" },
  seated: { label: "Eating", dot: "var(--color-bright)" },
  billed: { label: "Bill printed", dot: "var(--color-ink)" },
  reserved: { label: "Reserved", dot: "#3b82f6" },
  cleaning: { label: "Cleaning", dot: "#a3a39c" },
};

/** The floor: who sits where, with one panel to pay, add, split, move or join. */
export default function TablesPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [areas, setAreas] = useState<DiningArea[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bookings, setBookings] = useState<TableReservation[]>([]);
  const [area, setArea] = useState<string>("all");
  const [pick, setPick] = useState<string | null>(null);
  const [reserve, setReserve] = useState<{ tableId?: string } | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const kitchen = useKitchenStatus(restaurant.id);

  const load = useCallback(async () => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const [t, o, r] = await Promise.all([
      supabase.from("dining_tables").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("orders").select("*").eq("restaurant_id", restaurant.id).eq("order_type", "dine_in").in("status", ["open", "held"]).order("created_at"),
      supabase.from("table_reservations").select("*").eq("restaurant_id", restaurant.id).eq("status", "booked")
        .gte("at", new Date(Date.now() - 2 * 3600_000).toISOString()).lte("at", end.toISOString()).order("at"),
    ]);
    if (t.error || o.error) setError(errorText(t.error || o.error));
    setTables((t.data ?? []) as DiningTable[]);
    setOrders((o.data ?? []) as Order[]);
    setBookings((r.data ?? []) as TableReservation[]);
    setNow(Date.now());
  }, [supabase, restaurant.id]);

  useEffect(() => {
    supabase.from("dining_areas").select("*").eq("restaurant_id", restaurant.id).order("sort").then(({ data }) => setAreas((data ?? []) as DiningArea[]));
    load();
    const ch = supabase
      .channel("tables-floor")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "dining_tables", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "table_reservations", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .subscribe();
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      supabase.removeChannel(ch);
      window.clearInterval(tick);
    };
  }, [supabase, restaurant.id, load]);

  const billsBy = useMemo(() => {
    const m: Record<string, Order[]> = {};
    orders.forEach((o) => o.table_id && (m[o.table_id] ??= []).push(o));
    return m;
  }, [orders]);

  const statusOf = useCallback(
    (t: DiningTable): TableStatus => {
      const bills = billsBy[t.id];
      if (bills?.length) return bills.every((b) => b.bill_printed_at) ? "billed" : "seated";
      const soon = bookings.find((b) => b.table_id === t.id && new Date(b.at).getTime() - now < 60 * 60_000);
      if (soon) return "reserved";
      if (t.cleaning_since) return "cleaning";
      return "free";
    },
    [billsBy, bookings, now],
  );

  const shown = tables.filter((t) => area === "all" || t.area_id === area);
  const counts = useMemo(() => {
    const c: Record<TableStatus, number> = { free: 0, seated: 0, billed: 0, reserved: 0, cleaning: 0 };
    tables.forEach((t) => c[statusOf(t)]++);
    return c;
  }, [tables, statusOf]);
  const picked = tables.find((t) => t.id === pick) ?? null;
  const panelProps = {
      table: picked,
      status: (picked ? statusOf(picked) : "free") as TableStatus,
      bills: picked ? billsBy[picked.id] ?? [] : [],
      bookings: picked ? bookings.filter((b) => b.table_id === picked.id) : bookings,
      tables,
      billsBy,
      statusOf,
      onReserve: (tableId?: string) => setReserve({ tableId }),
      onChanged: load,
      onClose: () => setPick(null),
  };

  return (
    <div className="px-3 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[28px] md:text-[32px] font-semibold tracking-[-0.03em] mr-1">Tables</h1>
        {areas.length > 0 && (
          <div role="tablist" aria-label="Area" className="flex gap-2 overflow-x-auto no-scrollbar max-w-full">
            {[{ id: "all", name: "All" }, ...areas].map((a) => (
              <button key={a.id} role="tab" aria-selected={area === a.id} onClick={() => setArea(a.id)}
                className={`shrink-0 h-10 px-4 rounded-full text-sm font-bold border transition-colors ${area === a.id ? "bg-brand text-white border-brand" : "bg-white border-line hover:border-[#d6d6d1]"}`}>{a.name}</button>
            ))}
          </div>
        )}
        <button onClick={() => setReserve({})} className="ml-auto h-10 pl-3 pr-4 rounded-full bg-white border border-line text-sm font-bold flex items-center gap-2">
          <CalendarClock size={17} aria-hidden /> Book a table
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {(Object.keys(STATUS) as TableStatus[]).map((k) => (
          <span key={k} className="shrink-0 h-9 px-3 rounded-full bg-white flex items-center gap-2 text-[13px] font-semibold">
            <span className="size-2.5 rounded-full" style={{ background: STATUS[k].dot }} />{STATUS[k].label}<strong>{counts[k]}</strong>
          </span>
        ))}
      </div>

      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

      <div className="flex gap-4 items-start">
        <section aria-label="Floor" className="flex-1 min-w-0 bg-white rounded-[24px] p-3 md:p-5">
          <div className="grid gap-2 md:gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
            {shown.map((t) => {
              const bills = billsBy[t.id] ?? [];
              const st = statusOf(t);
              const total = bills.reduce((a, b) => a + Number(b.total), 0);
              const guests = Math.min(t.seats, bills.reduce((a, b) => a + (b.guests && b.guests > 0 ? b.guests : 0), 0) || (bills.length ? t.seats : 0));
              const booking = bookings.find((b) => b.table_id === t.id);
              const sub = bills.length
                ? `${bills.length > 1 ? `${bills.length} bills · ` : ""}${timeAgo(bills[0].created_at)}`
                : st === "reserved" && booking ? new Date(booking.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })
                : st === "cleaning" ? "Cleaning" : `${t.seats} seats`;
              const k = bills[0] ? kitchen[bills[0].id] : undefined;
              return (
                <button key={t.id} onClick={() => setPick(t.id)} aria-pressed={pick === t.id}
                  aria-label={`Table ${t.code}, ${STATUS[st].label}${bills.length ? `, ${money(total)}` : ""}`}
                  className={`rounded-[20px] p-2 pb-2.5 flex flex-col gap-1 text-left border-2 transition-colors ${pick === t.id ? "border-ink" : "border-transparent hover:bg-sand"}`}>
                  <TableArt seats={t.seats} shape={t.shape} guests={guests} status={st} label={t.code} sub={sub} />
                  <span className="flex items-center justify-between gap-2 px-1 min-h-5 text-xs font-bold">
                    <span className="text-muted truncate">{bills.length ? `${guests} of ${t.seats} seated` : booking ? `${booking.guest_name} · ${booking.guests}` : STATUS[st].label}</span>
                    {bills.length > 0 && <span>{money(total)}</span>}
                  </span>
                  {k && <span className={`self-start mx-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${KITCHEN_BADGE[k].className}`}>{KITCHEN_BADGE[k].label}</span>}
                </button>
              );
            })}
          </div>
          {tables.length === 0 && (
            <div className="text-center py-12 flex flex-col items-center gap-3">
              <p className="text-muted">No tables yet.</p>
              <Link href="/settings" className="h-11 px-4 rounded-full bg-brand text-white font-bold text-sm flex items-center gap-2"><Plus size={17} aria-hidden /> Add tables in Settings</Link>
            </div>
          )}
        </section>

        <aside aria-label={picked ? `Table ${picked.code}` : "Today's bookings"} className="hidden lg:block w-[380px] shrink-0 sticky top-[calc(var(--topbar-h)+12px)]"><TablePanel {...panelProps} /></aside>
      </div>

      {picked && (
        <div className="lg:hidden">
          <Sheet title={`Table ${picked.code}`} onClose={() => setPick(null)}><TablePanel {...panelProps} bare /></Sheet>
        </div>
      )}
      {reserve && <ReserveSheet tables={tables} tableId={reserve.tableId} onClose={() => setReserve(null)} onSaved={() => { setReserve(null); load(); }} />}
    </div>
  );
}
