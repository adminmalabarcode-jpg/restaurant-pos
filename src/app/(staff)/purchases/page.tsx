"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { intlPhone, loc } from "@/lib/locale";
import Link from "next/link";
import { MessageCircle, Pencil, Phone, Plus, Search, Truck, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money, todayLocal } from "@/lib/format";
import { Sheet } from "@/components/Sheet";
import { SupplierSheet, type SupplierRow } from "@/components/stock/SupplierSheet";

interface Purchase {
  id: string;
  bill_no: string | null;
  bill_date: string;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  note: string | null;
  supplier_id: string | null;
  supplier: { name: string } | null;
  bill_file: string | null;
  due: number;
}

interface Supplier extends SupplierRow {
  purchased: number;
  paid: number;
  balance: number;
  last_purchase: string | null;
}

type Range = "month" | "last" | "3m" | "year" | "all";
const RANGES: [Range, string][] = [["month", "This month"], ["last", "Last month"], ["3m", "3 months"], ["year", "This year"], ["all", "All"]];

function rangeStart(r: Range, today: string): [string | null, string | null] {
  const [y, m] = today.split("-").map(Number);
  const p = (n: number) => String(n).padStart(2, "0");
  const first = (yy: number, mm: number) => {
    const d = new Date(Date.UTC(yy, mm - 1, 1));
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-01`;
  };
  if (r === "month") return [first(y, m), null];
  if (r === "last") return [first(y, m - 1), first(y, m)];
  if (r === "3m") return [first(y, m - 2), null];
  if (r === "year") return [`${y}-01-01`, null];
  return [null, null];
}

const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function PurchasesPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const editable = can("stock");
  const [tab, setTab] = useState<"bills" | "suppliers">("bills");
  const [range, setRange] = useState<Range>("month");
  const [q, setQ] = useState("");
  const [bills, setBills] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [allBills, setAllBills] = useState<{ id: string; supplier_id: string | null; total: number; paid: number }[]>([]);
  const [pay, setPay] = useState<Supplier | null>(null);
  const [newSup, setNewSup] = useState(false);
  const [editSup, setEditSup] = useState<Supplier | null>(null);
  const [openBill, setOpenBill] = useState<Purchase | null>(null);
  const [ledger, setLedger] = useState<Supplier | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [from, before] = rangeStart(range, todayLocal());
    let pq = supabase
      .from("purchases")
      .select("id, bill_no, bill_date, subtotal, tax, total, paid, note, supplier_id, bill_file, supplier:suppliers(name)")
      .eq("restaurant_id", restaurant.id)
      .order("bill_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (from) pq = pq.gte("bill_date", from);
    if (before) pq = pq.lt("bill_date", before);
    const [p, s, all] = await Promise.all([
      pq,
      supabase.rpc("supplier_list", { p_restaurant: restaurant.id }),
      supabase.from("purchases").select("id, supplier_id, total, paid").eq("restaurant_id", restaurant.id).order("bill_date", { ascending: false }).order("created_at", { ascending: false }).limit(5000),
    ]);
    if (p.error || s.error) toast(errorText(p.error || s.error), "error");
    setAllBills(((all.data ?? []) as { id: string; supplier_id: string | null; total: number; paid: number }[]).map((b) => ({ ...b, total: Number(b.total), paid: Number(b.paid) })));
    setBills(((p.data ?? []) as unknown as Purchase[]).map((b) => ({ ...b, total: Number(b.total), paid: Number(b.paid), subtotal: Number(b.subtotal), tax: Number(b.tax), due: 0 })));
    setSuppliers(
      ((s.data ?? []) as Supplier[]).map((x) => ({ ...x, balance: Number(x.balance), purchased: Number(x.purchased), paid: Number(x.paid), opening_balance: Number(x.opening_balance) })),
    );
    setLoading(false);
  }, [supabase, restaurant.id, toast, range]);

  useEffect(() => {
    load();
  }, [load]);

  // A bill is due until later payments to that supplier cover it (oldest bills first).
  const withDue = useMemo(() => {
    const left: Record<string, number> = {};
    for (const s of suppliers) left[s.id] = Math.max(0, s.balance);
    // Newest first: what is still owed sits on the newest bills.
    const dueOf: Record<string, number> = {};
    for (const b of allBills) {
      const own = Math.max(0, b.total - b.paid);
      if (!b.supplier_id) { dueOf[b.id] = own; continue; }
      const due = Math.min(own, left[b.supplier_id] ?? 0);
      left[b.supplier_id] = Math.max(0, (left[b.supplier_id] ?? 0) - due);
      dueOf[b.id] = Math.round(due * 100) / 100;
    }
    return bills.map((b) => ({ ...b, due: dueOf[b.id] ?? Math.max(0, b.total - b.paid) }));
  }, [bills, suppliers, allBills]);

  const needle = q.trim().toLowerCase();
  const shownBills = withDue.filter((b) => !needle || (b.supplier?.name ?? "").toLowerCase().includes(needle) || (b.bill_no ?? "").toLowerCase().includes(needle));
  const shownSup = suppliers.filter((s) => !needle || s.name.toLowerCase().includes(needle) || (s.phone ?? "").includes(needle));
  const owed = suppliers.reduce((s, x) => s + Math.max(0, x.balance), 0);
  const periodTotal = shownBills.reduce((s, b) => s + b.total, 0);
  const periodTax = shownBills.reduce((s, b) => s + b.tax, 0);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display">Purchases</h1>
          <p className="text-sm text-muted">Supplier bills, payments and what you owe</p>
        </div>
        {editable && (
          <Link href="/purchases/new" className="flex items-center gap-2 min-h-11 px-5 rounded-full bg-brand text-white font-bold">
            <Plus size={18} aria-hidden /> New purchase
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="rounded-[24px] bg-sidebar text-sidebar-fg p-4 md:p-5">
          <div className="text-[13px] font-semibold opacity-75">You owe suppliers</div>
          <div className="text-[22px] md:text-[28px] font-bold tracking-[-0.02em]">{money(owed)}</div>
          <div className="text-xs opacity-75">{suppliers.filter((s) => s.balance > 0).length} suppliers</div>
        </div>
        <div className="rounded-[24px] bg-white p-4 md:p-5">
          <div className="text-[13px] font-semibold text-muted">Bought · {RANGES.find((r) => r[0] === range)?.[1]}</div>
          <div className="text-[22px] md:text-[28px] font-bold tracking-[-0.02em]">{money(periodTotal)}</div>
          <div className="text-xs text-muted">{shownBills.length} bills</div>
        </div>
        <div className="rounded-[24px] bg-white p-4 md:p-5 col-span-2 md:col-span-1">
          <div className="text-[13px] font-semibold text-muted">{loc().taxName} paid on purchases</div>
          <div className="text-[22px] md:text-[28px] font-bold tracking-[-0.02em]">{money(periodTax)}</div>
          <div className="text-xs text-muted">Input tax for this period</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1 p-1 bg-sand rounded-full">
          {(
            [
              ["bills", "Purchase bills"],
              ["suppliers", `Suppliers · ${suppliers.length}`],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-10 px-4 rounded-full text-sm font-bold ${tab === k ? "bg-ink text-white" : "text-ink-2"}`}>
              {l}
            </button>
          ))}
        </div>
        {tab === "suppliers" && editable && (
          <button onClick={() => setNewSup(true)} className="flex items-center gap-2 min-h-11 px-4 rounded-full bg-white font-bold text-sm ml-auto">
            <Plus size={16} aria-hidden /> Add supplier
          </button>
        )}
      </div>

      <label className="flex items-center gap-2 bg-white rounded-full px-4 min-h-12">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === "bills" ? "Search supplier or bill no." : "Search supplier name or phone"} className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
      </label>

      {tab === "bills" && (
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 -mt-1">
          {RANGES.map(([k, l]) => (
            <button key={k} onClick={() => setRange(k)} className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-bold ${range === k ? "bg-brand text-white" : "bg-white text-ink"}`}>
              {l}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : tab === "bills" ? (
        shownBills.length === 0 ? (
          <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
            <Truck size={28} aria-hidden />
            {bills.length === 0 ? "No purchases in this period. Enter a supplier bill to add stock." : "Nothing matches."}
          </div>
        ) : (
          <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
            {shownBills.map((b) => (
              <li key={b.id}>
                <button onClick={() => setOpenBill(b)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-sand/50">
                  <span className="size-11 rounded-full bg-sand grid place-items-center shrink-0">
                    <Truck size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{b.supplier?.name ?? "No supplier"}</span>
                    <span className="block text-xs text-muted">
                      {day(b.bill_date)}
                      {b.bill_no ? ` · Bill ${b.bill_no}` : ""}
                      {b.bill_file ? " · 📎 bill attached" : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-bold">{money(b.total)}</span>
                    <span className={`block text-xs font-semibold ${b.due > 0 ? "text-[#9A5B00]" : "text-[#16743A]"}`}>{b.due > 0 ? `${money(b.due)} due` : "Paid"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : shownSup.length === 0 ? (
        <p className="text-muted text-center py-10">{suppliers.length ? "Nothing matches." : "No suppliers yet."}</p>
      ) : (
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
          {shownSup.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <button onClick={() => setLedger(s)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                <span className="size-11 rounded-full bg-sand font-bold grid place-items-center shrink-0">{s.name.slice(0, 1).toUpperCase()}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{s.name}</span>
                  <span className="block text-xs text-muted truncate">
                    Bought {money(s.purchased)}
                    {s.last_purchase ? ` · last ${day(String(s.last_purchase).slice(0, 10))}` : ""}
                  </span>
                </span>
                <span className="text-right">
                  <span className={`block font-bold ${s.balance > 0 ? "text-[#9A5B00]" : ""}`}>{money(s.balance)}</span>
                  <span className="block text-xs text-muted">{s.balance > 0 ? "you owe" : "settled"}</span>
                </span>
              </button>
              {editable && s.balance > 0 && (
                <button onClick={() => setPay(s)} aria-label={`Pay ${s.name}`} className="size-10 grid place-items-center rounded-full bg-brand text-white shrink-0">
                  <Wallet size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {openBill && <BillSheet bill={openBill} onClose={() => setOpenBill(null)} onSupplier={() => {
        const s = suppliers.find((x) => x.id === openBill.supplier_id);
        setOpenBill(null);
        if (s) setLedger(s);
      }} />}
      {ledger && (
        <LedgerSheet
          supplier={ledger}
          editable={editable}
          onClose={() => setLedger(null)}
          onEdit={() => { setEditSup(ledger); setLedger(null); }}
          onPay={() => { setPay(ledger); setLedger(null); }}
        />
      )}
      {pay && <PaySheet supplier={pay} onClose={() => setPay(null)} onDone={load} />}
      {newSup && <SupplierSheet onClose={() => setNewSup(false)} onDone={load} />}
      {editSup && <SupplierSheet supplier={editSup} onClose={() => setEditSup(null)} onDone={load} />}
    </div>
  );
}

function BillSheet({ bill, onClose, onSupplier }: { bill: Purchase; onClose: () => void; onSupplier: () => void }) {
  const supabase = supabaseBrowser();
  const [lines, setLines] = useState<{ id: string; name: string; unit: string; qty: number; unit_cost: number; tax_rate: number; line_total: number }[] | null>(null);
  useEffect(() => {
    supabase
      .from("purchase_items")
      .select("id, name, unit, qty, unit_cost, tax_rate, line_total")
      .eq("purchase_id", bill.id)
      .then(({ data }: { data: unknown }) => setLines((data ?? []) as never));
  }, [supabase, bill.id]);
  return (
    <Sheet title={bill.bill_no ? `Bill ${bill.bill_no}` : "Purchase bill"} onClose={onClose}>
      <p className="text-sm text-muted -mt-2">{bill.supplier?.name ?? "No supplier"} · {day(bill.bill_date)}</p>
      {bill.bill_file && (
        <button
          onClick={async () => {
            const w = window.open("", "_blank");
            const { data } = await supabase.storage.from("purchase-bills").createSignedUrl(bill.bill_file!, 300);
            if (data?.signedUrl && w) w.location.href = data.signedUrl;
            else w?.close();
          }}
          className="min-h-11 rounded-full bg-sand font-bold text-sm"
        >
          📎 View the supplier&apos;s bill
        </button>
      )}
      {lines === null ? (
        <p className="text-muted text-sm">Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-sand">
          {lines.map((l) => (
            <li key={l.id} className="flex items-start gap-3 py-2.5 text-sm">
              <span className="flex-1 min-w-0">
                <span className="block font-semibold">{l.name}</span>
                <span className="block text-xs text-muted">{Number(l.qty)} {l.unit} × {money(l.unit_cost)}{Number(l.tax_rate) ? ` · ${loc().taxName} ${Number(l.tax_rate)}%` : ""}</span>
              </span>
              <strong>{money(l.line_total)}</strong>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-[20px] bg-sand p-4 text-sm flex flex-col gap-1">
        <div className="flex justify-between"><span>Before tax</span><span>{money(bill.subtotal)}</span></div>
        <div className="flex justify-between"><span>{loc().taxName}</span><span>{money(bill.tax)}</span></div>
        <div className="flex justify-between font-bold text-base"><span>Total</span><span>{money(bill.total)}</span></div>
        <div className="flex justify-between text-muted"><span>Paid when entered</span><span>{money(bill.paid)}</span></div>
        <div className={`flex justify-between font-semibold ${bill.due > 0 ? "text-[#9A5B00]" : "text-[#16743A]"}`}><span>Still due</span><span>{bill.due > 0 ? money(bill.due) : "Nothing"}</span></div>
      </div>
      {bill.note && <p className="text-sm"><span className="text-muted">Note:</span> {bill.note}</p>}
      {bill.supplier_id && (
        <button onClick={onSupplier} className="min-h-12 rounded-full bg-ink text-white font-bold">Open supplier account</button>
      )}
    </Sheet>
  );
}

function LedgerSheet({ supplier, editable, onClose, onEdit, onPay }: { supplier: Supplier; editable: boolean; onClose: () => void; onEdit: () => void; onPay: () => void }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<{ at: string; what: string; bill: number; paid: number }[] | null>(null);
  useEffect(() => {
    Promise.all([
      supabase.from("purchases").select("bill_date, bill_no, total, created_at").eq("supplier_id", supplier.id).order("created_at"),
      supabase.from("supplier_payments").select("amount, method, note, created_at").eq("supplier_id", supplier.id).order("created_at"),
    ]).then(([p, s]: { data: unknown }[]) => {
      const list = [
        ...((p.data ?? []) as { bill_date: string; bill_no: string | null; total: number; created_at: string }[]).map((b) => ({ at: b.created_at, what: `Bill${b.bill_no ? ` ${b.bill_no}` : ""} · ${day(b.bill_date)}`, bill: Number(b.total), paid: 0 })),
        ...((s.data ?? []) as { amount: number; method: string; note: string | null; created_at: string }[]).map((x) => ({ at: x.created_at, what: `Paid · ${x.method === "upi" ? "UPI" : x.method}${x.note ? ` · ${x.note}` : ""}`, bill: 0, paid: Number(x.amount) })),
      ].sort((a, b) => a.at.localeCompare(b.at));
      setRows(list);
    });
  }, [supabase, supplier.id]);

  let run = Number(supplier.opening_balance) || 0;
  const withBal = (rows ?? []).map((r) => {
    run = Math.round((run + r.bill - r.paid) * 100) / 100;
    return { ...r, bal: run };
  });

  return (
    <Sheet title={supplier.name} onClose={onClose}>
      <div className="flex flex-wrap gap-2 -mt-1">
        {supplier.phone && (
          <>
            <a href={`tel:${supplier.phone}`} className="min-h-10 px-4 rounded-full bg-sand text-sm font-bold flex items-center gap-1.5"><Phone size={15} aria-hidden /> Call</a>
            <a href={`https://wa.me/${intlPhone(supplier.phone)}`} target="_blank" rel="noreferrer" className="min-h-10 px-4 rounded-full bg-sand text-sm font-bold flex items-center gap-1.5"><MessageCircle size={15} aria-hidden /> WhatsApp</a>
          </>
        )}
        {editable && <button onClick={onEdit} className="min-h-10 px-4 rounded-full bg-sand text-sm font-bold flex items-center gap-1.5"><Pencil size={15} aria-hidden /> Edit</button>}
      </div>
      {(supplier.gstin || supplier.address) && <p className="text-sm text-muted">{[supplier.gstin, supplier.address].filter(Boolean).join(" · ")}</p>}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-[20px] bg-sand p-3"><div className="text-xs text-muted">Bought</div><div className="font-bold">{money(supplier.purchased)}</div></div>
        <div className="rounded-[20px] bg-sand p-3"><div className="text-xs text-muted">Paid</div><div className="font-bold">{money(supplier.paid)}</div></div>
        <div className={`rounded-[20px] p-3 ${supplier.balance > 0 ? "bg-[#FFF4DE] text-[#5C3D06]" : "bg-sand"}`}><div className="text-xs">You owe</div><div className="font-bold">{money(supplier.balance)}</div></div>
      </div>
      <h3 className="font-bold">Account</h3>
      {rows === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-sand text-sm">
          {Number(supplier.opening_balance) !== 0 && (
            <li className="flex items-center gap-2 py-2"><span className="flex-1 text-muted">Old balance</span><span className="w-24 text-right font-semibold">{money(supplier.opening_balance)}</span></li>
          )}
          {withBal.map((r, i) => (
            <li key={i} className="flex items-center gap-2 py-2">
              <span className="flex-1 min-w-0 truncate">{r.what}</span>
              <span className={`w-20 text-right ${r.paid ? "text-[#16743A]" : ""}`}>{r.paid ? `− ${money(r.paid)}` : `+ ${money(r.bill)}`}</span>
              <span className="w-24 text-right font-semibold">{money(r.bal)}</span>
            </li>
          ))}
          {withBal.length === 0 && <li className="py-2 text-muted">No bills or payments yet.</li>}
        </ul>
      )}
      {editable && supplier.balance > 0 && (
        <button onClick={onPay} className="min-h-12 rounded-full bg-brand text-white font-bold">Pay {money(supplier.balance)}</button>
      )}
    </Sheet>
  );
}

function PaySheet({ supplier, onClose, onDone }: { supplier: { id: string; name: string; balance: number }; onClose: () => void; onDone: () => Promise<void> }) {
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
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-12 rounded-2xl border border-line px-3 font-normal text-lg" />
      </label>
      <div role="radiogroup" aria-label="Paid by" className="flex gap-1 p-1 rounded-full bg-sand">
        {(loc().code === "AE" ? ["cash", "card", "bank", "cheque"] : ["cash", "upi", "bank", "cheque"]).map((m) => (
          <button key={m} onClick={() => setMethod(m)} role="radio" aria-checked={method === m} className={`flex-1 min-h-10 rounded-full text-sm font-bold capitalize ${method === m ? "bg-ink text-white" : "text-ink-2"}`}>
            {m === "upi" ? "UPI" : m}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Note
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cheque no., reference…" className="min-h-11 rounded-2xl border border-line px-3 font-normal" />
      </label>
      <button disabled={busy} onClick={save} className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-60">
        {busy ? "Saving…" : "Save payment"}
      </button>
    </Sheet>
  );
}

