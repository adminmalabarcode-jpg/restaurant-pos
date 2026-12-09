"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Printer, XCircle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import { ORDER_TYPE_LABEL, type Order } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { usePrintQueue } from "@/components/PrintQueue";
import { KITCHEN_BADGE, useKitchenStatus } from "@/lib/useKitchenStatus";

type Row = Order & { table: { code: string } | null };

export default function OpenBillsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast, confirm } = useNotify();
  const { enqueue, frame } = usePrintQueue();
  const kitchen = useKitchenStatus(restaurant.id);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("*, table:dining_tables(code)")
      .eq("restaurant_id", restaurant.id)
      .in("status", ["open", "held"])
        .is("stay_id", null)
      .order("created_at", { ascending: false });
    if (error) setError(errorText(error));
    setRows((data ?? []) as Row[]);
    setLoading(false);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("open-bills")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load, supabase, restaurant.id]);

  async function cancel(o: Row) {
    const ok = await confirm({
      title: `Cancel bill #${o.bill_no}?`,
      body: "The kitchen gets a cancel slip for anything not served. This cannot be undone.",
      confirmLabel: "Cancel bill",
      cancelLabel: "Keep bill",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.rpc("cancel_order", { p_order_id: o.id });
    if (error) toast(errorText(error), "error");
    else {
      toast(`Bill #${o.bill_no} cancelled`);
      load();
    }
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <h1 className="font-display text-2xl font-bold">Open bills</h1>
      <p className="text-sm text-muted -mt-2">Held and unpaid bills. Tap one to add items or settle it.</p>
      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted py-10 text-center bg-white rounded-[24px]">No open bills right now.</p>
      ) : (
        <ul className="bg-white rounded-[24px] overflow-hidden divide-y divide-sand">
          {rows.map((o) => (
            <li key={o.id} className="flex items-center gap-2 pr-3">
              <Link href={(o as { patient_id?: string | null }).patient_id ? "/clinic/billing?tab=unpaid" : `/pos?order=${o.id}`} className="flex-1 min-w-0 flex items-center justify-between gap-3 p-4">
                <span className="flex flex-col gap-0.5 min-w-0">
                  <strong className="truncate">
                    {o.order_type === "dine_in" && o.table ? `Table ${o.table.code}` : `Token #${o.token_no}`}
                    <span className="text-muted font-normal"> · Bill #{o.bill_no}</span>
                  </strong>
                  {kitchen[o.id] && (
                    <span className={`self-start mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${KITCHEN_BADGE[kitchen[o.id]].className}`}>
                      {KITCHEN_BADGE[kitchen[o.id]].label}
                    </span>
                  )}
                  <span className="text-xs text-muted">
                    {ORDER_TYPE_LABEL[o.order_type]} · {o.status === "held" ? "Held" : "Open"} · {timeAgo(o.created_at)}
                    {o.customer_name ? ` · ${o.customer_name}` : ""}
                  </span>
                </span>
                <span className="text-lg font-bold">{money(o.total)}</span>
              </Link>
              <button
                aria-label={`Print bill ${o.bill_no}`}
                onClick={() => enqueue(`/print/bill/${o.id}?auto=1`)}
                className="size-11 grid place-items-center rounded-full border border-line"
              >
                <Printer size={18} />
              </button>
              {can("cancel_bill") && (
                <button
                  aria-label={`Cancel bill ${o.bill_no}`}
                  onClick={() => cancel(o)}
                  className="size-11 grid place-items-center rounded-full border border-line text-nonveg"
                >
                  <XCircle size={18} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {frame}
    </div>
  );
}
