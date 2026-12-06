"use client";

import { useEffect, useMemo, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Package, Plus, Search, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money, todayLocal } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { SupplierSheet } from "@/components/stock/SupplierSheet";
import type { MenuItem } from "@/lib/types";

interface Line {
  item: MenuItem;
  qty: string;
  cost: string;
}
interface Sup {
  id: string;
  name: string;
  balance: number;
}

export default function NewPurchasePage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings } = useStaff();
  const { toast } = useNotify();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [sups, setSups] = useState<Sup[]>([]);
  const [supplier, setSupplier] = useState("");
  const [billNo, setBillNo] = useState("");
  const [date, setDate] = useState(todayLocal());
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [payMode, setPayMode] = useState<"full" | "part" | "credit">("full");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("cash");
  const [addSup, setAddSup] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadSuppliers(select?: string) {
    const { data } = await supabase.rpc("supplier_list", { p_restaurant: restaurant.id });
    setSups(((data ?? []) as Sup[]).map((s) => ({ ...s, balance: Number(s.balance) })));
    if (select) setSupplier(select);
  }

  useEffect(() => {
    supabase
      .from("menu_items")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .order("name")
      .then(({ data }: { data: MenuItem[] | null }) => setItems((data ?? []).map((i) => ({ ...i, cost_price: i.cost_price === null ? null : Number(i.cost_price) }))));
    loadSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, restaurant.id]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return items.filter((i) => i.name.toLowerCase().includes(q) || (i.barcode ?? "") === q).slice(0, 6);
  }, [items, search]);

  function add(item: MenuItem) {
    setLines((ls) => (ls.some((l) => l.item.id === item.id) ? ls : [...ls, { item, qty: "", cost: item.cost_price !== null ? String(item.cost_price) : "" }]));
    setSearch("");
  }
  const rateOf = (i: MenuItem) => (i.tax_rate === null || i.tax_rate === undefined ? settings.gst_rate : Number(i.tax_rate));
  const calc = lines.reduce(
    (acc, l) => {
      const amt = Math.round((Number(l.qty) || 0) * (Number(l.cost) || 0) * 100) / 100;
      acc.sub += amt;
      acc.tax += Math.round(amt * rateOf(l.item)) / 100;
      return acc;
    },
    { sub: 0, tax: 0 },
  );
  const total = Math.round((calc.sub + calc.tax) * 100) / 100;
  const paidNow = payMode === "full" ? total : payMode === "credit" ? 0 : Math.min(Number(paid) || 0, total);

  async function save() {
    const good = lines.filter((l) => Number(l.qty) > 0);
    if (good.length === 0) return toast("Add at least one item with a quantity.", "error");
    for (const l of good) {
      if (!l.item.allow_decimal && !Number.isInteger(Number(l.qty))) return toast(`${l.item.name} is counted in whole ${l.item.unit}.`, "error");
      if (l.cost === "" || Number(l.cost) < 0) return toast(`Enter the cost of ${l.item.name}.`, "error");
    }
    if (!supplier && paidNow < total) return toast("Choose a supplier when the bill is not fully paid.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("save_purchase", {
      p_restaurant: restaurant.id,
      p_supplier: supplier || null,
      p_bill_no: billNo,
      p_bill_date: date,
      p_items: good.map((l) => ({ item_id: l.item.id, qty: Number(l.qty), unit_cost: Number(l.cost) })),
      p_paid: paidNow,
      p_method: method,
      p_note: "",
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Purchase saved · ${good.length} ${good.length === 1 ? "item" : "items"} added to stock`);
    router.replace("/purchases");
  }

  const sup = sups.find((s) => s.id === supplier);

  return (
    <div className="flex flex-col min-h-[calc(100vh-92px)] md:min-h-screen">
      <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl w-full flex-1">
        <div className="flex items-center gap-3">
          <Link href="/purchases" aria-label="Back" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
            <ArrowLeft size={20} />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-bold">New purchase</h1>
            <p className="text-sm text-muted">Goods in from a supplier</p>
          </div>
        </div>

        <div className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex gap-2 items-end">
            <label className="flex-1 flex flex-col gap-1 text-sm font-semibold">
              Supplier
              <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="min-h-11 rounded-xl border border-line px-2 font-normal bg-white">
                <option value="">No supplier (paid in cash)</option>
                {sups.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.balance > 0 ? ` · owe ${money(s.balance)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => setAddSup(true)} className="min-h-11 px-3 rounded-xl bg-track font-bold text-sm flex items-center gap-1">
              <Plus size={16} aria-hidden /> New
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Supplier bill no
              <input value={billNo} onChange={(e) => setBillNo(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Bill date
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
          </div>
        </div>

        <div className="relative">
          <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 min-h-12">
            <Search size={18} className="text-muted" aria-hidden />
            <span className="sr-only">Add item</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  add(matches[0]);
                }
              }}
              placeholder="Add item: type a name or scan barcode"
              className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            />
          </label>
          {matches.length > 0 && (
            <ul className="absolute z-10 left-0 right-0 mt-1 bg-white rounded-2xl shadow-xl border border-line overflow-hidden">
              {matches.map((i) => (
                <li key={i.id}>
                  <button onClick={() => add(i)} className="w-full text-left px-4 py-3 hover:bg-sand flex justify-between gap-3">
                    <span className="font-semibold">{i.name}</span>
                    <span className="text-xs text-muted">
                      {i.track_stock ? `${fmtQty(Number(i.stock_qty))} ${i.unit} in stock` : i.unit}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length === 0 ? (
          <div className="bg-white border border-line rounded-2xl p-8 text-center text-muted flex flex-col items-center gap-2">
            <Package size={28} aria-hidden />
            Add the items on the supplier&apos;s bill.
          </div>
        ) : (
          <ul className="bg-white border border-line rounded-2xl divide-y divide-line">
            {lines.map((l, idx) => {
              const amt = (Number(l.qty) || 0) * (Number(l.cost) || 0);
              return (
                <li key={l.item.id} className="p-4 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 font-semibold">{l.item.name}</span>
                    <span className="text-xs text-muted">{loc().taxName} {rateOf(l.item)}%</span>
                    <button aria-label={`Remove ${l.item.name}`} onClick={() => setLines(lines.filter((_, j) => j !== idx))} className="size-9 grid place-items-center rounded-xl text-nonveg hover:bg-[#FDECEC]">
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                      Qty ({l.item.unit})
                      <input inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, qty: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className="min-h-11 rounded-xl border border-line px-3 text-base font-semibold text-ink" />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                      Cost / {l.item.unit} ({loc().currency})
                      <input inputMode="decimal" value={l.cost} onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, cost: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className="min-h-11 rounded-xl border border-line px-3 text-base font-semibold text-ink" />
                    </label>
                    <div className="text-right font-bold pb-2.5">{money(amt)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex gap-1 p-1 rounded-2xl bg-track">
            {(
              [
                ["full", "Paid in full"],
                ["part", "Part paid"],
                ["credit", "On credit"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setPayMode(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${payMode === k ? "bg-white shadow-sm" : "text-muted"}`}>
                {l}
              </button>
            ))}
          </div>
          {payMode === "part" && (
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Paid now ({loc().currency})
              <input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
          )}
          {payMode !== "credit" && (
            <div className="flex gap-1 p-1 rounded-2xl bg-track">
              {(loc().code === "AE" ? ["cash", "card", "bank", "cheque"] : ["cash", "upi", "bank", "cheque"]).map((m) => (
                <button key={m} onClick={() => setMethod(m)} className={`flex-1 min-h-9 rounded-xl text-xs font-bold capitalize ${method === m ? "bg-white shadow-sm" : "text-muted"}`}>
                  {m === "upi" ? "UPI" : m}
                </button>
              ))}
            </div>
          )}
          {sup && paidNow < total && <p className="text-xs text-muted">{money(total - paidNow)} will be added to what you owe {sup.name}.</p>}
        </div>
      </div>

      <div className="sticky bottom-[calc(86px+env(safe-area-inset-bottom))] md:bottom-0 bg-white rounded-t-[26px] shadow-[0_-8px_24px_rgba(22,21,26,0.06)] p-4 md:px-6 flex flex-col gap-2 max-w-3xl w-full">
        <div className="flex justify-between text-sm text-muted">
          <span>Items {money(calc.sub)} + input {loc().taxName} {money(calc.tax)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-muted">Bill total</div>
            <div className="text-2xl font-extrabold tracking-tight">{money(total)}</div>
          </div>
          <button disabled={busy} onClick={save} className="min-h-12 px-5 rounded-2xl bg-brand text-white font-bold flex items-center gap-2 disabled:opacity-60">
            <Check size={18} aria-hidden />
            {busy ? "Saving…" : "Save and add to stock"}
          </button>
        </div>
      </div>

      {addSup && <SupplierSheet onClose={() => setAddSup(false)} onDone={(id) => loadSuppliers(id)} />}
    </div>
  );
}
