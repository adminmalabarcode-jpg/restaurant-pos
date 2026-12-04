"use client";

import { useState } from "react";
import { loc } from "@/lib/locale";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText } from "@/lib/format";

/** Make a delivery challan for a bill or a quotation. */
export function ChallanSheet({
  orderId,
  quoteId,
  site,
  title,
  onClose,
  onDone,
}: {
  orderId?: string | null;
  quoteId?: string | null;
  site?: string | null;
  title: string;
  onClose: () => void;
  onDone: (challanId: string, challanNo: number) => void;
}) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [f, setF] = useState({ site_address: site ?? "", vehicle_no: "", driver_name: "", driver_phone: "", eway_bill_no: "", note: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { data, error } = await supabase.rpc("create_challan", { p_restaurant: restaurant.id, p_order: orderId ?? null, p_quote: quoteId ?? null, p_info: f });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { challan_id: string; challan_no: number };
    toast(`Challan DC-${r.challan_no} made`);
    onDone(r.challan_id, r.challan_no);
  }
  const field = (k: keyof typeof f, label: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" {...extra} />
    </label>
  );
  return (
    <Sheet title={`Delivery challan · ${title}`} onClose={onClose}>
      {field("site_address", "Deliver to (site address)")}
      <div className="grid grid-cols-2 gap-2">
        {field("vehicle_no", "Vehicle no.", { placeholder: "KL 07 AB 1234" })}
        {loc().code === "IN" && field("eway_bill_no", "E-way bill no.", { placeholder: "If goods over ₹50,000" })}
        {field("driver_name", "Driver")}
        {field("driver_phone", "Driver phone", { inputMode: "tel" })}
      </div>
      {field("note", "Note")}
      <button disabled={busy} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-60">
        {busy ? "Saving…" : "Make challan"}
      </button>
    </Sheet>
  );
}
