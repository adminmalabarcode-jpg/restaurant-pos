"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Download, MessageCircle, Plus, Truck, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, todayLocal } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { xlsxBlob, downloadBlob } from "@/lib/xlsx";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { Guide } from "@/components/Guide";
import { SupplierSheet, type SupplierRow } from "@/components/stock/SupplierSheet";
import { sendOrder } from "@/components/shop/order";
import { Empty, btnBright, btnLight, card, input, label } from "@/components/shop/ui";

type Sup = SupplierRow & { purchased: number; paid: number; balance: number; last_purchase: string | null };
type Entry = { at: string; what: string; sub: string; bill: number; paid: number; bal?: number };
type Low = { id: string; name: string; stock_qty: number; week_q: number; unit: string; supplier_id: string | null };

const TINTS = ["#FDBA74", "#A5B4FC", "#F9A8D4", "#99F6E4", "#FDE68A", "#BBF7D0", "#D6CCC0"];
const initials = (t: string) => t.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const METHOD: Record<string, string> = { cash: "Paid in cash", upi: "Paid by UPI", bank: "Paid by bank", cheque: "Paid by cheque", return: "Returned goods" };

/** Suppliers: what you owe each, their account, pay them, and order what is running low on WhatsApp. */
export default function SuppliersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const [sups, setSups] = useState<Sup[] | null>(null);
  const [dues, setDues] = useState<Record<string, string>>({});
  const [bills, setBills] = useState<Record<string, number>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [ledger, setLedger] = useState<Entry[] | null>(null);
  const [low, setLow] = useState<Low[]>([]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Sup | null>(null);
  const [paying, setPaying] = useState(false);
  const today = todayLocal();
  const week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);

  const load = useCallback(async () => {
    const [{ data, error }, p, o] = await Promise.all([
      supabase.rpc("supplier_list", { p_restaurant: restaurant.id }),
      supabase.from("purchases").select("supplier_id, due_date, total, paid").eq("restaurant_id", restaurant.id),
      supabase.rpc("shop_overview", { p_restaurant: restaurant.id }),
    ]);
    if (error) return toast(errorText(error), "error");
    const list = ((data ?? []) as Sup[]).map((s) => ({ ...s, balance: Number(s.balance), purchased: Number(s.purchased), paid: Number(s.paid) }));
    setSups(list.sort((a, b) => b.balance - a.balance));
    const d: Record<string, string> = {}, n: Record<string, number> = {};
    ((p.data ?? []) as { supplier_id: string | null; due_date: string | null; total: number; paid: number }[]).forEach((x) => {
      if (!x.supplier_id) return;
      n[x.supplier_id] = (n[x.supplier_id] ?? 0) + 1;
      if (x.due_date && Number(x.total) > Number(x.paid) && (!d[x.supplier_id] || x.due_date < d[x.supplier_id]!)) d[x.supplier_id] = x.due_date;
    });
    setDues(d);
    setBills(n);
    const ov = o.data as { low: Low[]; none: Low[] } | null;
    setLow([...(ov?.low ?? []), ...(ov?.none ?? [])]);
    const id = new URLSearchParams(window.location.search).get("id");
    setSel((cur) => cur ?? (id && list.some((s) => s.id === id) ? id : window.innerWidth >= 1024 ? list[0]?.id ?? null : null));
  }, [supabase, restaurant.id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const cur = sups?.find((s) => s.id === sel) ?? null;

  useEffect(() => {
    if (!cur) return;
    setLedger(null);
    Promise.all([
      supabase.from("purchases").select("id, bill_no, bill_date, created_at, total, due_date, purchase_items(qty, free_qty)").eq("supplier_id", cur.id).order("created_at"),
      supabase.from("supplier_payments").select("amount, method, note, created_at, purchase_id").eq("supplier_id", cur.id).order("created_at"),
    ]).then(([p, pay]) => {
      const e: Entry[] = [];
      ((p.data ?? []) as { bill_no: string | null; bill_date: string; created_at: string; total: number; due_date: string | null; purchase_items: { qty: number; free_qty: number | null }[] }[]).forEach((b) => {
        const pcs = b.purchase_items.reduce((a, x) => a + Number(x.qty) + Number(x.free_qty ?? 0), 0);
        e.push({ at: b.created_at, what: b.bill_no ? `Bill ${b.bill_no}` : "Purchase", sub: `${fmtQty(pcs)} pieces${b.due_date ? ` · due ${day(b.due_date)}` : ""}`, bill: Number(b.total), paid: 0 });
      });
      ((pay.data ?? []) as { amount: number; method: string; note: string | null; created_at: string }[]).forEach((x) =>
        e.push({ at: x.created_at, what: METHOD[x.method] ?? `Paid by ${x.method}`, sub: x.note ?? "", bill: 0, paid: Number(x.amount) }),
      );
      e.sort((a, b) => a.at.localeCompare(b.at));
      let bal = Number(cur.opening_balance ?? 0);
      e.forEach((x) => (x.bal = bal = bal + x.bill - x.paid));
      setLedger(e.reverse());
    });
    setPicked({});
  }, [supabase, cur]);

  const mine = useMemo(() => low.filter((l) => l.supplier_id === cur?.id), [low, cur]);
  const returned = (ledger ?? []).filter((x) => x.what === "Returned goods").reduce((a, x) => a + x.paid, 0);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const boughtYear = (ledger ?? []).filter((x) => x.bill > 0 && x.at.slice(0, 10) >= yearStart).reduce((a, x) => a + x.bill, 0);
  const owe = (sups ?? []).reduce((a, s) => a + Math.max(0, s.balance), 0);
  const dueWeek = (sups ?? []).filter((s) => s.balance > 0 && dues[s.id] && dues[s.id]! <= week).reduce((a, s) => a + s.balance, 0);

  function whenOf(s: Sup) {
    if (s.balance <= 0) return { t: "Settled", c: "text-[#15803D]" };
    const d = dues[s.id];
    if (!d) return { t: "No due date", c: "text-muted" };
    if (d < today) return { t: `Overdue · ${day(d)}`, c: "text-[#B91C1C] font-bold" };
    if (d <= week) return { t: `Due ${new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" })}`, c: "text-[#B91C1C] font-bold" };
    return { t: `Due ${day(d)}`, c: "text-muted" };
  }

  async function order() {
    if (!cur) return;
    const lines = mine.filter((l) => picked[l.id] ?? true).map((l) => ({ item_id: l.id, name: l.name, unit: l.unit, qty: Math.max(1, Math.ceil(Number(l.week_q || 0) * 2 - Math.max(0, Number(l.stock_qty)))) }));
    if (!lines.length) return toast("Tick what to order.", "info");
    try {
      await sendOrder(supabase, restaurant.id, restaurant.name, cur, lines);
      toast(`Order kept. When the goods come, open New purchase → From an order sent.`);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  function download() {
    if (!cur || !ledger) return;
    const rows = [["Date", "What", "Details", "Bill", "Paid", "Balance"], ...[...ledger].reverse().map((x) => [x.at.slice(0, 10), x.what, x.sub, x.bill || null, x.paid || null, x.bal ?? null])];
    downloadBlob(`${cur.name} account.xlsx`, xlsxBlob(rows, "Account"));
  }

  const detail = cur && (
    <section aria-label={cur.name} className="flex flex-col gap-4 mc-rise">
      <div className={`${card} p-5 flex flex-col gap-4`}>
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" onClick={() => setSel(null)} aria-label="Back to suppliers" className="lg:hidden size-10 rounded-full bg-sand grid place-items-center"><ArrowLeft size={18} /></button>
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-[28px] leading-tight">{cur.name}</h2>
            <p className="text-sm text-ink-2">{[cur.phone, cur.gstin ? `GSTIN ${cur.gstin}` : null, `${bills[cur.id] ?? 0} bills`].filter(Boolean).join(" · ")} · <button type="button" onClick={() => setEditing(cur)} className="font-bold text-brand">Edit</button></p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={order} disabled={!mine.length || !can("stock")} className={btnLight}><MessageCircle size={17} aria-hidden />Send order on WhatsApp</button>
            {can("stock") && <button type="button" onClick={() => setPaying(true)} disabled={cur.balance <= 0} className={btnBright}><Wallet size={17} aria-hidden />Pay supplier</button>}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Stat l="You owe" v={money(Math.max(0, cur.balance))} warm={cur.balance > 0} />
          <Stat l="Next due" v={dues[cur.id] && cur.balance > 0 ? day(dues[cur.id]!) : "—"} />
          <Stat l="Bought this year" v={money(boughtYear)} />
          <Stat l="Returned" v={money(returned)} />
        </div>
      </div>

      <div className={`${card} overflow-hidden`}>
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h3 className="font-extrabold text-[17px]">Account</h3>
          <button type="button" onClick={download} disabled={!ledger?.length} className="text-sm font-bold text-brand flex items-center gap-1"><Download size={15} aria-hidden />Download Excel</button>
        </div>
        {ledger === null ? <p className="px-5 pb-5 text-sm text-muted">Loading…</p> : ledger.length === 0 ? <Empty title="No bills yet" sub="Bills and payments for this supplier show here." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="px-5 py-2 font-bold">Date</th><th className="py-2 font-bold">What</th><th className="py-2 font-bold text-right">Bill</th><th className="py-2 font-bold text-right">Paid</th><th className="px-5 py-2 font-bold text-right">Balance</th></tr></thead>
              <tbody>
                {ledger.map((x, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-5 py-2.5 whitespace-nowrap text-ink-2">{day(x.at)}</td>
                    <td className="py-2.5"><b className="block">{x.what}</b>{x.sub && <span className="text-xs text-ink-2">{x.sub}</span>}</td>
                    <td className="py-2.5 text-right">{x.bill ? money(x.bill) : ""}</td>
                    <td className={`py-2.5 text-right ${x.what === "Returned goods" ? "text-[#15803D]" : ""}`}>{x.paid ? (x.what === "Returned goods" ? `− ${money(x.paid)}` : money(x.paid)) : ""}</td>
                    <td className="px-5 py-2.5 text-right font-bold">{money(x.bal ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={`${card} p-5 flex flex-col gap-3`}>
        <div>
          <h3 className="font-extrabold text-[17px]">Running low from this supplier</h3>
          <p className="text-sm text-ink-2">Tap to make an order. It opens WhatsApp with the list ready; you press send.</p>
        </div>
        {mine.length === 0 ? <p className="text-sm text-muted">Nothing from {cur.name} is running low.</p> : (
          <ul className="flex flex-wrap gap-2">
            {mine.map((l) => {
              const on = picked[l.id] ?? true;
              return (
                <li key={l.id}>
                  <button type="button" aria-pressed={on} onClick={() => setPicked({ ...picked, [l.id]: !on })} className={`mc-tap h-10 pl-2 pr-3.5 rounded-full border text-sm font-bold inline-flex items-center gap-2 ${on ? "bg-[#FFF4E8] border-[#FDBA74]" : "bg-white border-line text-ink-2"}`}>
                    <span className={`size-6 rounded-full grid place-items-center ${on ? "bg-bright text-on-bright" : "bg-track"}`}>{on && <Check size={13} />}</span>
                    {l.name} · {Number(l.stock_qty) <= 0 ? "none" : `${fmtQty(Number(l.stock_qty))} left`}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <Link href={`/purchases/new?supplier=${cur.id}`} className="text-sm font-bold text-brand inline-flex items-center gap-1.5"><Truck size={15} aria-hidden />New purchase from {cur.name}</Link>
      </div>
    </section>
  );

  return (
    <div className="pb-24 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-medium text-[32px] md:text-[40px] leading-none tracking-[-0.02em]">Suppliers</h1>
          <p className="mt-1.5 text-sm text-ink-2">{sups?.length ?? 0} suppliers · you owe {money(owe)}{dueWeek > 0 ? ` · ${money(dueWeek)} due this week` : ""}</p>
        </div>
        {can("stock") && <button type="button" onClick={() => setAdding(true)} className={btnBright}><Plus size={17} aria-hidden />Add supplier</button>}
      </header>
      <Guide className="hidden md:flex" active={!cur ? 1 : 2} steps={[["Pick a supplier", "See what you owe and when it is due"], ["Check the account", "Every bill, payment and return"], ["Pay or order", "Pay what is due; order what is low on WhatsApp"]]} />

      <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
        <section aria-label="Supplier list" className={`${card} p-2 ${cur ? "hidden lg:block" : ""}`}>
          {sups === null ? <p className="p-4 text-sm text-muted">Loading…</p> : sups.length === 0 ? <Empty title="No suppliers yet" sub="Add the people you buy from. Their bills and what you owe them will show here." /> : (
            <ul className="flex flex-col">
              {sups.map((s, i) => {
                const w = whenOf(s);
                return (
                  <li key={s.id} className="mc-rise" style={{ animationDelay: `${Math.min(i, 10) * 0.04}s` }}>
                    <button type="button" onClick={() => setSel(s.id)} aria-current={sel === s.id ? "true" : undefined} className={`mc-tap w-full flex items-center gap-3 rounded-2xl p-3 text-left ${sel === s.id ? "bg-[#F4EEE6]" : "hover:bg-sand/60"}`}>
                      <span className="size-11 rounded-xl grid place-items-center text-xs font-extrabold text-ink" style={{ background: TINTS[i % TINTS.length] }}>{initials(s.name)}</span>
                      <span className="flex-1 min-w-0"><b className="block text-sm truncate">{s.name}</b><span className="block text-xs text-ink-2 truncate">{bills[s.id] ?? 0} bills{s.last_purchase ? ` · last ${day(s.last_purchase)}` : ""}</span></span>
                      <span className="text-right shrink-0"><b className={`block text-sm ${s.balance <= 0 ? "text-[#15803D]" : ""}`}>{s.balance > 0 ? money(s.balance) : "Nothing owed"}</b><span className={`block text-xs ${w.c}`}>{w.t}</span></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <div className={cur ? "" : "hidden lg:block"}>{detail ?? <div className={`${card} p-8`}><Empty title="Pick a supplier" sub="Their account and what you owe show here." /></div>}</div>
      </div>

      {(adding || editing) && <SupplierSheet supplier={editing ?? undefined} onClose={() => { setAdding(false); setEditing(null); }} onDone={async (id) => { setAdding(false); setEditing(null); await load(); if (id) setSel(id); }} />}
      {paying && cur && <PaySheet sup={cur} onClose={() => setPaying(false)} onDone={() => { setPaying(false); setSel(null); load().then(() => setSel(cur.id)); }} />}
    </div>
  );
}

function Stat({ l, v, warm }: { l: string; v: string; warm?: boolean }) {
  return (
    <div className={`rounded-2xl p-3.5 ${warm ? "bg-[#FFF4E8]" : "bg-sand"}`}>
      <span className={`block text-xs font-bold ${warm ? "text-[#C2410C]" : "text-muted"}`}>{l}</span>
      <b className="font-display text-[22px] leading-tight">{v}</b>
    </div>
  );
}

function PaySheet({ sup, onClose, onDone }: { sup: Sup; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [amt, setAmt] = useState(String(Math.max(0, sup.balance)));
  const [method, setMethod] = useState("upi");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pay() {
    const a = Number(amt);
    if (!(a > 0)) return setError("Enter the amount.");
    setBusy(true);
    const { error } = await supabase.rpc("pay_supplier", { p_supplier: sup.id, p_amount: a, p_method: method, p_note: note.trim() || null });
    setBusy(false);
    if (error) return setError(errorText(error));
    toast(`${money(a)} paid to ${sup.name}`);
    onDone();
  }
  return (
    <Sheet title={`Pay ${sup.name}`} onClose={onClose}>
      <p className="text-sm text-ink-2">You owe {money(sup.balance)}.</p>
      <label className="flex flex-col gap-1"><span className={label}>Amount</span><input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} className={`${input} text-xl font-extrabold`} /></label>
      <div role="radiogroup" aria-label="Paid by" className="grid grid-cols-4 gap-1.5">
        {[["upi", "UPI"], ["cash", "Cash"], ["bank", "Bank"], ["cheque", "Cheque"]].map(([k, t]) => (
          <button key={k} type="button" role="radio" aria-checked={method === k} onClick={() => setMethod(k!)} className={`h-11 rounded-xl text-sm font-bold border ${method === k ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{t}</button>
        ))}
      </div>
      <input aria-label="Reference" value={note} onChange={(e) => setNote(e.target.value)} placeholder="UTR / cheque no. (optional)" className={input} />
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button type="button" disabled={busy} onClick={pay} className={btnBright}>{busy ? "Saving…" : `Pay ${money(Number(amt) || 0)}`}</button>
    </Sheet>
  );
}
