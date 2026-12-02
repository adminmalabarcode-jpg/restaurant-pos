"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import type { DiningArea, DiningTable, Order } from "@/lib/types";
import { KITCHEN_BADGE, useKitchenStatus } from "@/lib/useKitchenStatus";

type Status = "free" | "occupied" | "billed";

const LOOK: Record<Status, string> = {
  free: "bg-white text-ink border-line",
  occupied: "bg-brand text-white border-brand",
  billed: "bg-blue-700 text-white border-blue-700",
};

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

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Tables</h1>
          <p className="text-sm text-muted">
            {busyCount} of {tables.length} occupied · {billedCount} bill printed
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-ink-2">
          <Legend className="bg-white border border-line" label="Free" />
          <Legend className="bg-brand" label="Occupied" />
          <Legend className="bg-blue-700" label="Bill printed" />
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {[{ id: "all", name: "All" }, ...areas].map((a) => (
          <button
            key={a.id}
            onClick={() => setArea(a.id)}
            className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-semibold border ${
              area === a.id ? "bg-ink text-white border-ink" : "bg-white border-line"
            }`}
          >
            {a.name}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(110px,1fr))]">
        {shown.map((t) => {
          const o = orderByTable[t.id];
          const status: Status = !o ? "free" : o.bill_printed_at ? "billed" : "occupied";
          return (
            <Link
              key={t.id}
              href={o ? `/pos?order=${o.id}` : `/pos?table=${t.id}`}
              className={`min-h-24 rounded-2xl border-[1.5px] p-3 flex flex-col gap-0.5 ${LOOK[status]}`}
            >
              <span className="font-display text-xl font-bold">{t.code}</span>
              <span className="text-xs opacity-90">{t.seats} seats</span>
              <span className="text-xs font-semibold">
                {o ? `${money(o.total)} · ${timeAgo(o.created_at)}` : "Free"}
              </span>
              {o && kitchen[o.id] && (
                <span className={`self-start mt-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${KITCHEN_BADGE[kitchen[o.id]].className}`}>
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

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-3 rounded ${className}`} />
      {label}
    </span>
  );
}
