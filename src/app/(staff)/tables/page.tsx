"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import type { DiningArea, DiningTable, Order } from "@/lib/types";
import { KITCHEN_BADGE, useKitchenStatus } from "@/lib/useKitchenStatus";
import { TableArt, type TableStatus } from "@/components/tables/TableArt";


export default function TablesPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [areas, setAreas] = useState<DiningArea[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [area, setArea] = useState<string>("all");
  const [error, setError] = useState("");
  const kitchen = useKitchenStatus(restaurant.id);

  const loadOrders = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .eq("order_type", "dine_in")
      .in("status", ["open", "held"]);
    if (error) setError(errorText(error));
    setOrders((data ?? []) as Order[]);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    (async () => {
      const [a, t] = await Promise.all([
        supabase.from("dining_areas").select("*").eq("restaurant_id", restaurant.id).order("sort"),
        supabase.from("dining_tables").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      ]);
      if (a.error || t.error) setError(errorText(a.error || t.error));
      setAreas((a.data ?? []) as DiningArea[]);
      setTables((t.data ?? []) as DiningTable[]);
    })();
    loadOrders();
    const channel = supabase
      .channel("tables-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurant.id}` }, loadOrders)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, restaurant.id, loadOrders]);

  const orderByTable = useMemo(() => {
    const m: Record<string, Order> = {};
    orders.forEach((o) => {
      if (o.table_id) m[o.table_id] = o;
    });
    return m;
  }, [orders]);

  const shown = tables.filter((t) => area === "all" || t.area_id === area);
  const busyCount = tables.filter((t) => orderByTable[t.id]).length;
  const billedCount = tables.filter((t) => orderByTable[t.id]?.bill_printed_at).length;

  const freeCount = tables.length - busyCount;

  return (
    <div className="p-3 md:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold mr-auto">Tables</h1>
        <div className="flex gap-2 overflow-x-auto no-scrollbar text-[13px] font-bold">
          <Legend dot="var(--color-chair)" bg="bg-white" label={`Free ${freeCount}`} />
          <Legend dot="var(--color-brand)" bg="bg-brand-soft" label={`Seated ${busyCount - billedCount}`} />
          <Legend dot="var(--color-warn)" bg="bg-[var(--color-warn-soft)]" label={`Bill out ${billedCount}`} />
        </div>
      </div>

      {areas.length > 0 && (
        <div role="tablist" aria-label="Area" className="flex gap-1 p-1 bg-track rounded-2xl self-start max-w-full overflow-x-auto no-scrollbar">
          {[{ id: "all", name: "All" }, ...areas].map((a) => (
            <button
              key={a.id}
              role="tab"
              aria-selected={area === a.id}
              onClick={() => setArea(a.id)}
              className={`whitespace-nowrap px-4 min-h-10 rounded-xl text-sm font-bold ${area === a.id ? "bg-white text-ink shadow-sm" : "text-muted"}`}
            >
              {a.name}
            </button>
          ))}
        </div>
      )}

      <p className="text-sm text-muted -mt-1">
        Tap a free table to start its bill. It shows as seated once you press <strong>Save to table</strong> or <strong>Send to kitchen</strong>, turns orange when the bill is printed, and becomes free again after payment.
      </p>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <div className="grid gap-2.5 md:gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
        {shown.map((t) => {
          const o = orderByTable[t.id];
          const status: TableStatus = !o ? "free" : o.bill_printed_at ? "billed" : "seated";
          // guests not entered: show the table as full
          const guests = o ? Math.min(t.seats, o.guests && o.guests > 0 ? o.guests : t.seats) : 0;
          const sub = !o ? "Free" : status === "billed" ? "Bill out" : timeAgo(o.created_at);
          return (
            <Link
              key={t.id}
              href={o ? `/pos?order=${o.id}` : `/pos?table=${t.id}`}
              aria-label={`Table ${t.code}, ${o ? `${guests} guests, ${money(o.total)}${status === "billed" ? ", bill printed" : ""}` : `free, ${t.seats} seats`}`}
              className="bg-white rounded-2xl p-2 pb-2.5 flex flex-col gap-1 border-2 border-transparent shadow-[var(--shadow-card)] hover:border-line transition-colors"
            >
              <TableArt seats={t.seats} shape={t.shape} guests={guests} status={status} label={t.code} sub={sub} />
              <span className="flex items-center justify-between gap-2 px-1 text-xs font-bold">
                <span className="text-muted truncate">{o ? `${guests} of ${t.seats} seated` : `${t.seats} seats`}</span>
                {o && <span>{money(o.total)}</span>}
              </span>
              {o && kitchen[o.id] && (
                <span className={`self-start mx-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${KITCHEN_BADGE[kitchen[o.id]].className}`}>
                  {KITCHEN_BADGE[kitchen[o.id]].label}
                </span>
              )}
            </Link>
          );
        })}
      </div>
      {tables.length === 0 && (
        <p className="text-muted text-center py-10">No tables yet. Add them in Settings.</p>
      )}
    </div>
  );
}

function Legend({ dot, bg, label }: { dot: string; bg: string; label: string }) {
  return (
    <span className={`shrink-0 min-h-8 px-3 rounded-full flex items-center gap-1.5 ${bg}`}>
      <span className="size-2.5 rounded-[3px]" style={{ background: dot }} />
      {label}
    </span>
  );
}
