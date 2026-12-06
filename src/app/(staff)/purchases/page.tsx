"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { Phone, Plus, Truck, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import { Sheet } from "@/components/Sheet";
import { SupplierSheet } from "@/components/stock/SupplierSheet";

interface Purchase {
  id: string;
  bill_no: string | null;
  bill_date: string;
  total: number;
  paid: number;
  supplier: { name: string } | null;
}
interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  address: string | null;
  opening_balance: number;
  purchased: number;
  paid: number;
  balance: number;
  last_purchase: string | null;
}

export default function PurchasesPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [tab, setTab] = useState<"bills" | "suppliers">("bills");
  const [bills, setBills] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pay, setPay] = useState<Supplier | null>(null);
  const [newSup, setNewSup] = useState(false);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      supabase.from("purchases").select("id, bill_no, bill_date, total, paid, supplier:suppliers(name)").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }).limit(100),
      supabase.rpc("supplier_list", { p_restaurant: restaurant.id }),
    ]);
    if (p.error || s.error) toast(errorText(p.error || s.error), "error");
    setBills(((p.data ?? []) as unknown as Purchase[]).map((b) => ({ ...b, total: Number(b.total), paid: Number(b.paid) })));
    setSuppliers(
      ((s.data ?? []) as Supplier[]).map((x) => ({ ...x, balance: Number(x.balance), purchased: Number(x.purchased), paid: Number(x.paid), opening_balance: Number(x.opening_balance) })),
    );
  }, [supabase, restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const owed = suppliers.reduce((s, x) => s + Math.max(0, x.balance), 0);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Purchases</h1>
          <p className="text-sm text-muted">You owe suppliers {money(owed)}</p>
        </div>
        <Link href="/purchases/new" className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
          <Plus size={18} aria-hidden /> New purchase
        </Link>
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-track max-w-sm" role="tablist">
        {(
          [
            ["bills", "Purchase bills"],
            ["suppliers", `Suppliers · ${suppliers.length}`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${tab === k ? "bg-white shadow-sm" : "text-muted"}`}>
            {l}
          </button>
        ))}
      </div>

      {tab === "bills" ? (
        bills.length === 0 ? (
          <p className="text-muted text-center py-10">No purchases yet. Enter your first supplier bill to add stock.</p>
        ) : (
          <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
            {bills.map((b) => {
              const due = Math.round((b.total - b.paid) * 100) / 100;
              return (
                <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="size-10 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0">
                    <Truck size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{b.supplier?.name ?? "No supplier"}</span>
                    <span className="block text-xs text-muted">
                      {new Date(b.bill_date).toLocaleDateString("en-IN")}
                      {b.bill_no ? ` · Bill ${b.bill_no}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-bold">{money(b.total)}</span>
                    <span className={`block text-xs font-semibold ${due > 0 ? "text-[#9A5B00]" : "text-[#16743A]"}`}>{due > 0 ? `${money(due)} due` : "Paid"}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <>
          <button onClick={() => setNewSup(true)} className="self-start flex items-center gap-2 min-h-10 px-4 rounded-2xl bg-white border border-line font-bold text-sm">
            <Plus size={16} aria-hidden /> Add supplier
          </button>
          {suppliers.length === 0 ? (
            <p className="text-muted text-center py-10">No suppliers yet.</p>
          ) : (
            <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
              {suppliers.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="size-10 rounded-full bg-brand-soft text-brand font-bold grid place-items-center shrink-0">{s.name.slice(0, 1).toUpperCase()}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{s.name}</span>
                    <span className="block text-xs text-muted truncate">
                      Bought {money(s.purchased)}
                      {s.last_purchase ? ` · last ${new Date(s.last_purchase).toLocaleDateString("en-IN")}` : ""}
                      {s.gstin ? ` · ${s.gstin}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className={`block font-bold ${s.balance > 0 ? "text-[#9A5B00]" : ""}`}>{money(s.balance)}</span>
                    <span className="block text-xs text-muted">{s.balance > 0 ? "you owe" : "settled"}</span>
                  </span>
                  {s.phone && (
                    <a href={`tel:${s.phone}`} aria-label={`Call ${s.name}`} className="size-10 grid place-items-center rounded-xl bg-track">
                      <Phone size={16} />
                    </a>
                  )}
                  {s.balance > 0 && (
                    <button onClick={() => setPay(s)} aria-label={`Pay ${s.name}`} className="size-10 grid place-items-center rounded-xl bg-brand text-white">
                      <Wallet size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {pay && <PaySheet supplier={pay} onClose={() => setPay(null)} onDone={load} />}
      {newSup && <SupplierSheet onClose={() => setNewSup(false)} onDone={load} />}
    </div>
  );
}

function PaySheet({ supplier, onClose, onDone }: { supplier: Supplier; onClose: () => void; onDone: () => Promise<void> }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [amount, setAmount] = useState(String(supplier.balance));
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return toast("Enter an amount.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("pay_supplier", { p_supplier: supplier.id, p_amount: n, p_method: method, p_note: note });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Paid ${money(n)} to ${supplier.name}`);
    await onDone();
    onClose();
  }
  return (
    <Sheet title={`Pay ${supplier.name}`} onClose={onClose}>
      <p className="text-sm text-muted -mt-2">You owe {money(supplier.balance)}</p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Amount ({loc().currency})
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-12 rounded-xl border border-line px-3 font-normal text-lg" />
      </label>
      <div className="flex gap-1 p-1 rounded-2xl bg-track">
        {(loc().code === "AE" ? ["cash", "card", "bank", "cheque"] : ["cash", "upi", "bank", "cheque"]).map((m) => (
          <button key={m} onClick={() => setMethod(m)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold capitalize ${method === m ? "bg-white shadow-sm" : "text-muted"}`}>
            {m === "upi" ? "UPI" : m}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Note
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cheque no., reference…" className="min-h-11 rounded-xl border border-line px-3 font-normal" />
      </label>
      <button disabled={busy} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-60">
        {busy ? "Saving…" : "Save payment"}
      </button>
    </Sheet>
  );
}

