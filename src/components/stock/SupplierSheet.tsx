"use client";

import { useState } from "react";
import { loc } from "@/lib/locale";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { Sheet } from "@/components/Sheet";

export interface SupplierRow { id: string; name: string; phone: string | null; gstin: string | null; address: string | null; opening_balance: number }

export function SupplierSheet({ supplier, initial, onClose, onDone }: { supplier?: SupplierRow; initial?: { name?: string | null; gstin?: string | null }; onClose: () => void; onDone: (id?: string) => void | Promise<void> }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [f, setF] = useState({
    name: supplier?.name ?? initial?.name ?? "",
    phone: supplier?.phone ?? "",
    gstin: supplier?.gstin ?? initial?.gstin ?? "",
    address: supplier?.address ?? "",
    opening: supplier && Number(supplier.opening_balance) ? String(Number(supplier.opening_balance)) : "",
  });
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.name.trim()) return toast("Enter the supplier name.", "error");
    setBusy(true);
    const row = {
      name: f.name.trim(),
      phone: f.phone.trim() || null,
      gstin: f.gstin.trim().toUpperCase() || null,
      address: f.address.trim() || null,
      opening_balance: Number(f.opening) || 0,
    };
    const { data, error } = supplier
      ? await supabase.from("suppliers").update(row).eq("id", supplier.id).select("id").single()
      : await supabase.from("suppliers").insert({ ...row, restaurant_id: restaurant.id }).select("id").single();
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(supplier ? `${row.name} saved` : `${row.name} added`);
    await onDone((data as { id: string }).id);
    onClose();
  }
  const field = (k: keyof typeof f, label: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="min-h-11 rounded-2xl border border-line px-3 font-normal" {...extra} />
    </label>
  );
  return (
    <Sheet title={supplier ? "Edit supplier" : "Add supplier"} onClose={onClose}>
      {field("name", "Name")}
      <div className="grid grid-cols-2 gap-2">
        {field("phone", "Phone", { inputMode: "tel" })}
        {field("gstin", loc().taxIdName)}
      </div>
      {field("address", "Address")}
      {field("opening", `Old balance you owe (${loc().currency})`, { inputMode: "decimal" })}
      <button disabled={busy} onClick={save} className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-60">
        {busy ? "Saving…" : "Save supplier"}
      </button>
    </Sheet>
  );
}

