"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plus, Printer, Truck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { ChallanSheet } from "@/components/ChallanSheet";
import { Sheet } from "@/components/Sheet";
import { errorText } from "@/lib/format";
import { qtyWithUnit } from "@/lib/business";

interface Challan {
  id: string;
  challan_no: number;
  customer_name: string | null;
  site_address: string | null;
  vehicle_no: string | null;
  driver_name: string | null;
  items: { name: string; qty: number; unit: string }[];
  status: "dispatched" | "delivered" | "cancelled";
  created_at: string;
  delivered_at: string | null;
}

export default function ChallansPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [rows, setRows] = useState<Challan[]>([]);
  const [pick, setPick] = useState(false);
  const [billNo, setBillNo] = useState("");
  const [forOrder, setForOrder] = useState<{ id: string; no: number; site: string | null } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("challans").select("*").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }).limit(100);
    if (error) toast(errorText(error), "error");
    setRows((data ?? []) as Challan[]);
  }, [supabase, restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function findBill() {
    const n = Number(billNo);
    if (!n) return toast("Enter the bill number.", "error");
    const { data } = await supabase.from("orders").select("id, bill_no, delivery_address, status").eq("restaurant_id", restaurant.id).eq("bill_no", n).maybeSingle();
    const o = data as { id: string; bill_no: number; delivery_address: string | null; status: string } | null;
    if (!o) return toast(`Bill #${n} not found.`, "error");
    if (o.status === "cancelled") return toast(`Bill #${n} is cancelled.`, "error");
    setPick(false);
    setForOrder({ id: o.id, no: o.bill_no, site: o.delivery_address });
  }

  async function delivered(c: Challan) {
    const { error } = await supabase.rpc("set_challan_status", { p_challan: c.id, p_status: "delivered" });
    if (error) return toast(errorText(error), "error");
    toast(`DC-${c.challan_no} delivered`);
    load();
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Delivery challans</h1>
          <p className="text-sm text-muted">{rows.filter((r) => r.status === "dispatched").length} on the way</p>
        </div>
        <button onClick={() => setPick(true)} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
          <Plus size={18} aria-hidden /> New challan
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
          <Truck size={28} aria-hidden /> No challans yet. Make one from a bill or a quotation.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((c) => (
            <li key={c.id} className="bg-white rounded-[24px] p-4 flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <span className="size-10 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0">
                  <Truck size={18} aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold">DC-{c.challan_no} · {c.customer_name || "Customer"}</span>
                  <span className="block text-xs text-muted truncate">
                    {new Date(c.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    {c.vehicle_no ? ` · ${c.vehicle_no}` : ""}
                    {c.driver_name ? ` · ${c.driver_name}` : ""}
                  </span>
                </span>
                <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${c.status === "delivered" ? "bg-[#E7F6EC] text-[#16743A]" : c.status === "cancelled" ? "bg-[#FDECEC] text-[#B42318]" : "bg-[#EAF0FF] text-[#2546B8]"}`}>
                  {c.status === "dispatched" ? "On the way" : c.status === "delivered" ? "Delivered" : "Cancelled"}
                </span>
              </div>
              <div className="text-sm text-muted">{c.items.map((i) => `${i.name} ${qtyWithUnit(Number(i.qty), i.unit)}`).join(" · ")}</div>
              {c.site_address && <div className="text-sm">To: {c.site_address}</div>}
              <div className="flex gap-2">
                <a href={`/print/challan/${c.id}`} target="_blank" rel="noreferrer" className="min-h-10 px-3 rounded-xl bg-track font-bold text-sm flex items-center gap-1.5">
                  <Printer size={15} aria-hidden /> Print
                </a>
                {c.status === "dispatched" && (
                  <button onClick={() => delivered(c)} className="min-h-10 px-3 rounded-xl bg-[#E7F6EC] text-[#16743A] font-bold text-sm flex items-center gap-1.5">
                    <CheckCircle2 size={15} aria-hidden /> Mark delivered
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pick && (
        <Sheet title="Challan for which bill?" onClose={() => setPick(false)}>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Bill number
            <input inputMode="numeric" autoFocus value={billNo} onChange={(e) => setBillNo(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && findBill()} className="min-h-12 rounded-xl border border-line px-3 font-normal text-lg" />
          </label>
          <p className="text-xs text-muted">For a quotation, open it from Quotations and tap Challan.</p>
          <button onClick={findBill} className="min-h-12 rounded-2xl bg-brand text-white font-bold">Next</button>
        </Sheet>
      )}
      {forOrder && (
        <ChallanSheet
          orderId={forOrder.id}
          site={forOrder.site}
          title={`Bill #${forOrder.no}`}
          onClose={() => setForOrder(null)}
          onDone={(cid) => {
            setForOrder(null);
            load();
            window.open(`/print/challan/${cid}`, "_blank");
          }}
        />
      )}
    </div>
  );
}
