"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ClipboardList, Search, Trash2, Undo2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, todayLocal, shiftDate } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { kindFeatures } from "@/lib/shopKinds";
import type { MenuItem } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { Guide } from "@/components/Guide";
import { SupplierSheet } from "@/components/stock/SupplierSheet";
import { CameraScanner, beep } from "./CameraScanner";
import { DoneOverlay, btnBright, btnLight, card, input, label } from "./ui";

type Sup = { id: string; name: string; phone: string | null; balance: number };
type Order = { id: string; supplier_id: string; sup: string; items: { item_id: string; name: string; qty: number }[]; created_at: string };
type Row = {
  key: string; item: MenuItem; kids: MenuItem[];
  qty: string; byKid: Record<string, string>; free: string; cost: string; sell: string; mrp: string;
  batch: string; expiry: string; serials: string;
};
type Pay = "later" | "part" | "full";

const newKey = () => Math.random().toString(36).slice(2);
const n = (v: string) => (v.trim() === "" ? 0 : Number(v) || 0);
const initials = (t: string) => t.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const serialList = (s: string) => Array.from(new Set(s.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)));
/** Keep the margin when cost goes up: same mark-up, rounded up to the next …99 or …49. */
function keepMargin(oldPrice: number, oldCost: number, cost: number) {
  if (!(oldCost > 0) || !(oldPrice > 0) || cost <= oldCost) return null;
  const raw = cost * (oldPrice / oldCost);
  const step = raw >= 500 ? 50 : raw >= 100 ? 10 : 1;
  const up = Math.ceil((raw + 1) / step) * step - 1;
  return up > oldPrice ? up : null;
}

/** Shops: a supplier bill. Stock, cost and selling price change when it is saved. */
export function ShopPurchase() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings } = useStaff();
  const { toast } = useNotify();
  const f = kindFeatures(settings.shop_kind);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [sups, setSups] = useState<Sup[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [supId, setSupId] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(todayLocal());
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState("");
  const [pay, setPay] = useState<Pay>("later");
  const [paidNow, setPaidNow] = useState("");
  const [method, setMethod] = useState("upi");
  const [due, setDue] = useState(shiftDate(todayLocal(), 30));
  const [labels, setLabels] = useState(true);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(1);
  const [newSup, setNewSup] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const [returning, setReturning] = useState(false);
  const [cam, setCam] = useState<"" | "item" | string>("");
  const [done, setDone] = useState<{ id: string; pieces: number; owed: number | null; total: number; paid: number } | null>(null);

  async function loadSups() {
    const { data } = await supabase.rpc("supplier_list", { p_restaurant: restaurant.id });
    setSups(((data ?? []) as Sup[]).map((s) => ({ ...s, balance: Number(s.balance) })));
  }
  useEffect(() => {
    supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort").then(({ data }) => setItems(((data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) }))));
    loadSups();
    supabase.from("purchase_orders").select("id, supplier_id, items, created_at, supplier:suppliers(name)").eq("restaurant_id", restaurant.id).eq("status", "sent").order("created_at", { ascending: false }).then(({ data }) =>
      setOrders(((data ?? []) as unknown as (Order & { supplier: { name: string } | null })[]).map((o) => ({ ...o, sup: o.supplier?.name ?? "" }))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, restaurant.id]);

  // ?supplier=… or ?order=… from Suppliers and Stock.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const s = p.get("supplier");
    if (s) setSupId(s);
    const sc = p.get("scan");
    if (sc && items.length && !rows.length) {
      const out: Row[] = [];
      for (const code of sc.split(",").filter(Boolean)) {
        const it = items.find((i) => i.barcode === code);
        if (!it) {
          // An IMEI scanned on the phone: one more piece of that model, with its number.
          continue;
        }
        const pid = it.parent_id;
        const ex = out.find((r) => r.item.id === (pid ?? it.id));
        if (ex) {
          if (pid) ex.byKid[it.id] = String(n(ex.byKid[it.id] ?? "") + 1);
          else ex.qty = String(n(ex.qty) + 1);
        } else out.push(rowFor(it, "1"));
      }
      setRows(out);
      setStep(2);
    }
    const o = p.get("order");
    if (o && orders.length && items.length && !orderId) {
      const ord = orders.find((x) => x.id === o);
      if (ord) fromOrder(ord);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders.length, items.length]);

  const sup = sups.find((s) => s.id === supId);
  const tops = useMemo(() => items.filter((i) => !i.parent_id), [items]);

  function rowFor(item: MenuItem, qty = ""): Row {
    const parent = item.parent_id ? items.find((i) => i.id === item.parent_id) : null;
    const base = parent ?? item;
    const kids = base.has_variants ? items.filter((k) => k.parent_id === base.id && k.is_available) : [];
    const byKid: Record<string, string> = {};
    if (parent) byKid[item.id] = qty || "1";
    const anyKid = kids[0];
    return {
      key: newKey(), item: base, kids, qty: parent ? "" : qty, byKid, free: "",
      cost: String((anyKid ?? base).cost_price ?? ""), sell: String((anyKid ?? base).price ?? ""), mrp: String((anyKid ?? base).mrp ?? ""),
      batch: "", expiry: "", serials: "",
    };
  }
  function add(item: MenuItem, qty = "") {
    const parent = item.parent_id ?? (item.has_variants ? item.id : null);
    const existing = rows.find((r) => r.item.id === (parent ?? item.id));
    if (existing) {
      if (item.parent_id) setRows(rows.map((r) => (r === existing ? { ...r, byKid: { ...r.byKid, [item.id]: String(n(r.byKid[item.id] ?? "") + 1) } } : r)));
      else if (!item.has_variants) setRows(rows.map((r) => (r === existing ? { ...r, qty: String(n(r.qty) + (Number(qty) || 1)) } : r)));
    } else setRows([...rows, rowFor(item, qty)]);
    setQ("");
  }
  const set = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  function fromOrder(o: Order) {
    setOrderId(o.id);
    setSupId(o.supplier_id);
    const out: Row[] = [];
    for (const l of o.items) {
      const it = items.find((i) => i.id === l.item_id);
      if (!it) continue;
      const ex = it.parent_id ? out.find((r) => r.item.id === it.parent_id) : undefined;
      if (ex) ex.byKid[it.id] = String(l.qty);
      else out.push(rowFor(it, String(l.qty)));
    }
    setRows(out);
    setShowOrders(false);
    toast(`Order to ${o.sup} loaded. Change what came in differently.`, "info");
  }

  function scanned(code: string) {
    const c = code.trim();
    const it = items.find((i) => i.barcode === c) ?? items.find((i) => i.short_code && i.short_code === c);
    if (it) {
      add(it);
      beep(true);
      return true;
    }
    beep(false);
    toast(`No product has the code ${c}. Add it in Products first.`, "info");
    return false;
  }

  // Lines as the database wants them, and totals.
  const lines = rows.flatMap((r) => {
    const common = { unit_cost: n(r.cost), sell_price: r.sell === "" ? null : n(r.sell), mrp: r.mrp === "" ? null : n(r.mrp) };
    if (r.kids.length) return r.kids.filter((k) => n(r.byKid[k.id] ?? "") > 0).map((k) => ({ item_id: k.id, qty: n(r.byKid[k.id]!), free_qty: 0, ...common, rate: k.tax_rate ?? r.item.tax_rate ?? settings.gst_rate }));
    const ser = serialList(r.serials);
    return [{ item_id: r.item.id, qty: n(r.qty), free_qty: n(r.free), ...common, rate: r.item.tax_rate ?? settings.gst_rate,
      ...(r.batch || r.expiry ? { batch_no: r.batch.trim(), expiry: r.expiry } : {}), ...(r.item.serial_tracked ? { serials: ser } : {}) }];
  });
  const rowQty = (r: Row) => (r.kids.length ? r.kids.reduce((a, k) => a + n(r.byKid[k.id] ?? ""), 0) : n(r.qty));
  const sub = rows.reduce((a, r) => a + Math.round(rowQty(r) * n(r.cost) * 100) / 100, 0);
  const disc = Math.min(n(discount), sub);
  const tax = lines.reduce((a, l) => a + (l.qty * l.unit_cost * (sub ? (sub - disc) / sub : 0) * Number(l.rate ?? 0)) / 100, 0);
  const total = Math.round((sub - disc + tax) * 100) / 100;
  const pieces = rows.reduce((a, r) => a + rowQty(r) + n(r.free), 0);
  const paid = pay === "full" ? total : pay === "part" ? Math.min(n(paidNow), total) : 0;
  const rates = Array.from(new Set(lines.map((l) => Number(l.rate ?? 0))));
  const changes = rows.map((r) => {
    const ref = r.kids[0] ?? r.item;
    const oldCost = Number(ref.cost_price ?? 0);
    const sug = keepMargin(Number(ref.price), oldCost, n(r.cost));
    return sug && n(r.sell) <= Number(ref.price) ? { r, sug, by: n(r.cost) - oldCost } : null;
  }).filter(Boolean) as { r: Row; sug: number; by: number }[];

  function check(): string | null {
    if (!rows.length) return "Add what came in: search, scan or load an order.";
    for (const r of rows) {
      if (rowQty(r) + n(r.free) <= 0) return `Enter how many ${r.item.name} came in.`;
      if (r.cost === "") return `Enter the cost of ${r.item.name}.`;
      if (r.item.serial_tracked && serialList(r.serials).length !== rowQty(r) + n(r.free)) return `${r.item.name}: scan ${rowQty(r) + n(r.free)} IMEI / serial numbers (${serialList(r.serials).length} so far).`;
      if (r.item.batch_tracked && (!r.batch.trim() || !r.expiry)) return `${r.item.name}: enter the batch number and expiry.`;
      if ((r.batch.trim() && !r.expiry) || (!r.batch.trim() && r.expiry)) return `${r.item.name}: enter both batch and expiry.`;
    }
    if (!supId && pay !== "full") return "Choose the supplier, so the app can keep what you owe them.";
    if (pay === "part" && !(n(paidNow) > 0)) return "Enter how much you paid now.";
    return null;
  }

  async function save() {
    const bad = check();
    if (bad) return setError(bad);
    setBusy(true);
    setError("");
    const { data, error } = await supabase.rpc("save_shop_purchase", {
      p_restaurant: restaurant.id, p_supplier: supId || null, p_bill_no: billNo.trim() || null, p_bill_date: billDate,
      p_due_date: paid < total && supId ? due : null,
      p_items: lines.map((l) => { const { rate, ...rest } = l; void rate; return rest; }), p_discount: disc, p_paid: paid, p_method: method, p_note: null, p_order: orderId,
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    const r = data as { purchase_id: string; total: number; paid: number; pieces: number; owed: number | null };
    setDone({ id: r.purchase_id, pieces: Number(r.pieces), owed: r.owed === null ? null : Number(r.owed), total: Number(r.total), paid: Number(r.paid) });
    if (labels) router.prefetch?.(`/barcodes?purchase=${r.purchase_id}`);
  }

  const found = q.trim() ? tops.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()) || i.barcode === q.trim()).slice(0, 8) : [];
  const dueText = new Date(`${due}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const days = Math.round((new Date(`${due}T12:00:00`).getTime() - new Date(`${billDate}T12:00:00`).getTime()) / 864e5);
  const owedAfter = (sup?.balance ?? 0) + total - paid;

  const supplierCard = (
    <section aria-label="Supplier and bill" className={`${card} p-4 flex flex-col gap-3 ${step === 1 ? "" : "hidden"} md:flex`}>
      <div className="flex items-center gap-3">
        <span className="size-12 rounded-2xl bg-sidebar text-[#FDBA74] grid place-items-center font-extrabold">{sup ? initials(sup.name) : "?"}</span>
        <div className="flex-1 min-w-0">
          <span className={label}>Supplier</span>
          <select aria-label="Supplier" value={supId} onChange={(e) => (e.target.value === "+" ? setNewSup(true) : setSupId(e.target.value))} className="w-full h-10 bg-transparent font-extrabold text-[17px] outline-none -ml-1">
            <option value="">Choose a supplier…</option>
            {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="+">+ New supplier</option>
          </select>
          {sup && <p className="text-xs text-ink-2">You owe {money(sup.balance)}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="flex flex-col gap-1 min-w-0"><span className={label}>Their bill no.</span><input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="RD/24/1187" className={input} /></label>
        <label className="flex flex-col gap-1 min-w-0"><span className={label}>Bill date</span><input type="date" value={billDate} max={todayLocal()} onChange={(e) => { setBillDate(e.target.value); setDue(shiftDate(e.target.value, 30)); }} className={input} /></label>
      </div>
    </section>
  );

  return (
    <div className="pb-48 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="md:hidden text-xs font-extrabold text-muted">Step {step} of 3</div>
          <h1 className="font-display font-medium text-[30px] md:text-[40px] leading-none tracking-[-0.02em]">New purchase</h1>
          <p className="mt-1.5 text-sm text-ink-2 hidden md:block">Enter what came in from a supplier. Stock goes up when you save.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowOrders(true)} disabled={!orders.length} className={btnLight}><ClipboardList size={17} aria-hidden />From an order sent{orders.length ? ` (${orders.length})` : ""}</button>
          <button type="button" onClick={() => setReturning(true)} className={btnLight}><Undo2 size={17} aria-hidden />Return goods to supplier</button>
        </div>
      </header>

      <Guide className="hidden md:flex" active={!supId && !rows.length ? 1 : rows.length ? (pieces > 0 ? 3 : 2) : 2}
        steps={[["Supplier and bill", "Who sent it and their bill number"], ["What came in", "Scan or search; qty, cost and selling price"], ["Pay and save", "Pay now, part, or later with a due date"]]} />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
        <div className="flex flex-col gap-4 min-w-0">
          {supplierCard}

          <section aria-label="Items received" className={`${card} p-4 flex flex-col gap-3 ${step === 2 ? "" : "hidden"} md:flex`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-extrabold text-[17px]">Items received</h2>
              {pieces > 0 && <span className="text-sm text-ink-2">{fmtQty(pieces)} pieces · <b className="text-ink">{money(sub)}</b></span>}
            </div>
            <div className="relative">
              <label className="flex items-center gap-2 border border-line rounded-full px-4 h-12 bg-white">
                <Search size={17} className="text-muted" aria-hidden /><span className="sr-only">Find a product</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) { e.preventDefault(); if (found.length === 1) add(found[0]!); else scanned(q); } }} placeholder="Scan or type a product" className="flex-1 min-w-0 outline-none bg-transparent !shadow-none" />
                <button type="button" aria-label="Scan with the camera" onClick={() => setCam("item")} className="size-9 -mr-2 rounded-full bg-sidebar text-[#FDBA74] grid place-items-center"><Camera size={16} /></button>
              </label>
              {found.length > 0 && (
                <ul className={`${card} absolute z-10 left-0 right-0 mt-1 p-1.5 shadow-lg`}>
                  {found.map((i) => <li key={i.id}><button type="button" onClick={() => add(i)} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-sand text-sm flex justify-between gap-2"><b className="truncate">{i.name}</b><span className="text-ink-2 shrink-0">{i.has_variants ? "sizes" : `cost ${money(i.cost_price ?? 0)}`}</span></button></li>)}
                </ul>
              )}
            </div>

            {rows.length === 0 ? (
              <p className="text-sm text-ink-2 py-6 text-center">Nothing yet. Scan the barcode on each item, or search by name. <Link href="/menu" className="font-bold text-brand">New product?</Link></p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {rows.map((r, i) => {
                  const qty = rowQty(r);
                  const margin = n(r.sell) > 0 ? Math.round(((n(r.sell) - n(r.cost)) / n(r.sell)) * 100) : null;
                  const sizes = Array.from(new Set(r.kids.map((k) => k.var_size ?? "")));
                  const colours = Array.from(new Set(r.kids.map((k) => k.var_colour ?? "")));
                  const ch = changes.find((c) => c.r.key === r.key);
                  const ser = serialList(r.serials);
                  return (
                    <li key={r.key} className="rounded-2xl border border-line p-3 flex flex-col gap-2.5 mc-rise" style={{ animationDelay: `${Math.min(i, 8) * 0.04}s` }}>
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0"><b className="block text-[15px] truncate">{r.item.name}</b><span className="text-xs text-ink-2">{[r.item.style_no, r.item.brand].filter(Boolean).join(" · ") || r.item.unit}</span></div>
                        <b className="text-[15px]">{money(qty * n(r.cost))}</b>
                        <button type="button" aria-label={`Remove ${r.item.name}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="size-8 grid place-items-center rounded-full text-muted hover:bg-sand"><Trash2 size={15} /></button>
                      </div>

                      {r.kids.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="border-separate border-spacing-1 text-sm">
                            <thead><tr><th className="sr-only">Colour</th>{sizes.map((s) => <th key={s} scope="col" className="text-xs font-extrabold text-muted">{s || "—"}</th>)}<th className="text-xs text-muted pl-2">Qty by size</th></tr></thead>
                            <tbody>
                              {colours.map((c) => (
                                <tr key={c}>
                                  <th scope="row" className="text-left pr-1 text-xs font-bold whitespace-nowrap"><span className="inline-flex items-center gap-1"><span className="size-3 rounded-full border border-black/10" style={{ background: r.kids.find((k) => k.var_colour === c)?.colour_hex ?? "#ddd" }} />{c || "One colour"}</span></th>
                                  {sizes.map((s) => {
                                    const k = r.kids.find((x) => (x.var_size ?? "") === s && (x.var_colour ?? "") === c);
                                    return <td key={s}>{k ? <input aria-label={`${s} ${c} quantity`} inputMode="numeric" value={r.byKid[k.id] ?? ""} placeholder="0" onChange={(e) => set(r.key, { byKid: { ...r.byKid, [k.id]: e.target.value.replace(/\D/g, "") } })} className={`size-12 rounded-xl border text-center font-extrabold outline-none focus:border-bright ${n(r.byKid[k.id] ?? "") ? "border-bright bg-[#FFF8F1]" : "border-line"}`} /> : <span className="block size-12 rounded-xl bg-track/50" />}</td>;
                                  })}
                                  <td className="pl-2 text-sm font-extrabold whitespace-nowrap">= {fmtQty(r.kids.filter((k) => (k.var_colour ?? "") === c).reduce((a, k) => a + n(r.byKid[k.id] ?? ""), 0))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {!r.kids.length && <Num l={`Qty${r.item.unit && r.item.unit !== "nos" ? ` (${r.item.unit})` : ""}`} v={r.qty} on={(v) => set(r.key, { qty: v })} dec={r.item.allow_decimal} />}
                        {!r.kids.length && (f.batches || f.loose) && <Num l="Free qty" v={r.free} on={(v) => set(r.key, { free: v })} dec={r.item.allow_decimal} />}
                        <Num l="Cost" v={r.cost} on={(v) => set(r.key, { cost: v })} money dec />
                        <Num l="Sell at" v={r.sell} on={(v) => set(r.key, { sell: v })} money dec />
                        {(f.batches || f.variants || r.item.mrp) && <Num l="MRP" v={r.mrp} on={(v) => set(r.key, { mrp: v })} money dec />}
                      </div>
                      {margin !== null && n(r.cost) > 0 && <p className="text-xs text-ink-2 -mt-1">Margin <b className={margin > 0 ? "text-[#15803D]" : "text-[#B91C1C]"}>{margin}%</b> · {money(n(r.sell) - n(r.cost))} on each{qty ? ` · ${fmtQty(qty)} pieces` : ""}</p>}
                      {ch && (
                        <div className="rounded-xl bg-[#FFF4E8] border border-[#FED7AA] px-3 py-2 text-xs flex flex-wrap items-center gap-2">
                          <span className="flex-1">{r.item.name} cost went up {money(ch.by)}. Raise the selling price to {money(ch.sug)} to keep your margin?</span>
                          <button type="button" onClick={() => set(r.key, { sell: String(ch.sug) })} className="h-8 px-3 rounded-full bg-bright text-on-bright font-extrabold">Use {money(ch.sug)}</button>
                        </div>
                      )}

                      {(r.item.batch_tracked || (f.batches && !r.kids.length)) && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-1"><span className={label}>Batch no.{r.item.batch_tracked ? "" : " (optional)"}</span><input value={r.batch} onChange={(e) => set(r.key, { batch: e.target.value.toUpperCase() })} placeholder="AZ2409" className={`${input} font-mono`} /></label>
                          <label className="flex flex-col gap-1"><span className={label}>Expiry</span><input type="month" value={r.expiry.slice(0, 7)} onChange={(e) => set(r.key, { expiry: e.target.value ? lastDay(e.target.value) : "" })} className={input} /></label>
                        </div>
                      )}

                      {r.item.serial_tracked && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className={label}>IMEI / serial numbers</span>
                            <span className={`text-xs font-extrabold ${ser.length === qty + n(r.free) && qty ? "text-[#15803D]" : "text-[#C2410C]"}`}>{ser.length} of {fmtQty(qty + n(r.free))} scanned</span>
                          </div>
                          <div className="flex gap-1.5">
                            <textarea aria-label={`IMEI numbers for ${r.item.name}`} value={r.serials} onChange={(e) => set(r.key, { serials: e.target.value })} rows={Math.min(5, Math.max(2, ser.length + 1))} placeholder="Scan each box; one number per line" className="flex-1 rounded-2xl border border-line px-3 py-2 font-mono text-sm" />
                            <button type="button" aria-label="Scan IMEIs with the camera" onClick={() => setCam(r.key)} className="size-12 shrink-0 rounded-2xl bg-sidebar text-[#FDBA74] grid place-items-center"><Camera size={18} /></button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside aria-label="Bill total and payment" className={`${card} p-4 flex flex-col gap-3 lg:sticky lg:top-[calc(var(--topbar-h)+16px)] ${step === 3 ? "" : "hidden"} md:flex`}>
          <dl className="flex flex-col gap-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-ink-2">Items · {fmtQty(pieces)} pieces</dt><dd className="font-bold">{money(sub)}</dd></div>
            <div className="flex justify-between items-center"><dt className="text-ink-2">Discount on bill</dt><dd className="flex items-center gap-1">− ₹<input aria-label="Discount on bill" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className="w-20 h-9 rounded-lg border border-line px-2 text-right" /></dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">GST you can claim{rates.length === 1 ? ` (${rates[0]}%)` : ""}</dt><dd>{money(tax)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 mt-1"><dt className="font-extrabold">Bill total</dt><dd className="font-display text-[24px] leading-none">{money(total)}</dd></div>
          </dl>
          <span className={label}>Pay the supplier</span>
          <div role="radiogroup" aria-label="Pay the supplier" className="grid grid-cols-3 gap-1.5">
            {([["later", "Pay later"], ["part", "Part now"], ["full", "Paid fully"]] as [Pay, string][]).map(([k, t]) => (
              <button key={k} type="button" role="radio" aria-checked={pay === k} onClick={() => setPay(k)} className={`mc-tap h-11 rounded-xl text-[13px] font-extrabold border ${pay === k ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{t}</button>
            ))}
          </div>
          {pay !== "later" && (
            <div className="flex gap-2">
              {pay === "part" && <input aria-label="Paid now" inputMode="decimal" value={paidNow} onChange={(e) => setPaidNow(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Paid now ₹" className={input} />}
              <select aria-label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} className="h-12 rounded-2xl border border-line px-3 text-sm bg-white">
                <option value="upi">UPI</option><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="cheque">Cheque</option>
              </select>
            </div>
          )}
          {pay !== "full" && supId && (
            <div className="text-sm text-ink-2 flex flex-col gap-1.5">
              <label className="flex items-center gap-2"><b className="text-ink">Due on</b><input type="date" value={due} min={billDate} onChange={(e) => setDue(e.target.value)} className="h-10 rounded-xl border border-line px-2" /></label>
              <span>({days}-day credit). {sup?.name} will show {money(owedAfter)} owed. You get a reminder 3 days before.</span>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} className="size-5 accent-[#C2410C]" />Print {fmtQty(Math.ceil(pieces))} barcode tags after saving</label>
          {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
          <button type="button" disabled={busy} onClick={save} className={`${btnBright} !h-14 hidden md:inline-flex`}>{busy ? "Saving…" : `Save purchase · stock +${fmtQty(pieces)}`}</button>
        </aside>
      </div>

      {/* Phone: step buttons */}
      <div className="md:hidden fixed left-3 right-3 bottom-[calc(132px+env(safe-area-inset-bottom))] z-30 flex gap-2">
        {step > 1 && <button type="button" onClick={() => setStep(step - 1)} className="h-14 px-5 rounded-2xl bg-white border border-line font-bold">Back</button>}
        {step < 3 ? (
          <button type="button" onClick={() => setStep(step + 1)} className="flex-1 h-14 rounded-2xl bg-sidebar text-white font-extrabold flex items-center justify-between px-5">
            <span>{step === 1 ? "Next: what came in" : "Next: pay supplier"}</span><span>{step === 2 ? money(total) : ""}</span>
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={save} className="flex-1 h-14 rounded-2xl bg-bright text-on-bright font-extrabold mc-cta">{busy ? "Saving…" : `Save · stock +${fmtQty(pieces)}`}</button>
        )}
      </div>
      {step !== 3 && error && <p role="alert" className="md:hidden text-sm font-semibold text-nonveg">{error}</p>}

      {done && (
        <DoneOverlay title="Purchase saved" sub={`${sup ? sup.name : "Purchase"}${billNo ? ` bill ${billNo}` : ""}`} onClose={() => router.push("/purchases")}>
          <div className="grid grid-cols-3 gap-2 text-left">
            <div className="rounded-2xl bg-white/[.07] p-3"><span className="block text-xs text-[#a89e92]">Stock</span><b className="text-lg text-[#86efac]">+{fmtQty(done.pieces)}</b></div>
            <div className="rounded-2xl bg-white/[.07] p-3"><span className="block text-xs text-[#a89e92]">You owe now</span><b className="text-lg">{money(done.owed ?? done.total - done.paid)}</b></div>
            <div className="rounded-2xl bg-white/[.07] p-3"><span className="block text-xs text-[#a89e92]">Due on</span><b className="text-lg">{done.paid < done.total && supId ? dueText : "—"}</b></div>
          </div>
          {labels && <p className="text-xs text-[#CFC4B6]">Your {fmtQty(Math.ceil(done.pieces))} barcode labels are ready to print.</p>}
          {labels ? <Link href={`/barcodes?purchase=${done.id}`} className="h-12 rounded-2xl bg-bright text-on-bright font-extrabold grid place-items-center">See labels</Link> : null}
          <button type="button" onClick={() => router.push("/purchases")} className="h-12 rounded-2xl bg-white/10 font-bold">Done</button>
        </DoneOverlay>
      )}

      {newSup && <SupplierSheet onClose={() => setNewSup(false)} onDone={async (id) => { await loadSups(); if (id) setSupId(id); setNewSup(false); }} />}
      {showOrders && (
        <Sheet title="From an order sent" onClose={() => setShowOrders(false)}>
          <ul className="flex flex-col gap-2">
            {orders.map((o) => (
              <li key={o.id}><button type="button" onClick={() => fromOrder(o)} className="w-full text-left rounded-2xl border border-line p-3 hover:border-bright">
                <b className="block">{o.sup}</b><span className="text-xs text-ink-2">{o.items.length} items · sent {new Date(o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
              </button></li>
            ))}
          </ul>
        </Sheet>
      )}
      {returning && <ReturnToSupplier items={items} sups={sups} supId={supId} onClose={() => setReturning(false)} onDone={() => { setReturning(false); loadSups(); }} />}
      {cam && (
        <div role="dialog" aria-modal="true" aria-label="Scan" className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center">
          <div className="w-full md:max-w-[480px] flex flex-col gap-3">
            <CameraScanner hint={cam === "item" ? "Scan each product that came in." : "Scan the IMEI barcode on each box."} onClose={() => setCam("")}
              onCode={(c) => {
                if (cam === "item") scanned(c);
                else {
                  const r = rows.find((x) => x.key === cam);
                  if (r && !serialList(r.serials).includes(c.toUpperCase())) { set(cam, { serials: `${r.serials.trim()}${r.serials.trim() ? "\n" : ""}${c}` }); beep(true); }
                }
              }} />
            <button type="button" onClick={() => setCam("")} className="mx-4 mb-[calc(16px+env(safe-area-inset-bottom))] md:mx-0 h-14 rounded-2xl bg-bright text-on-bright font-extrabold">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

function lastDay(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m!, 0));
  return d.toISOString().slice(0, 10);
}

function Num({ l, v, on, money: isMoney, dec }: { l: string; v: string; on: (v: string) => void; money?: boolean; dec?: boolean }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className={label}>{l}</span>
      <span className="relative">
        {isMoney && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm" aria-hidden>₹</span>}
        <input inputMode={dec ? "decimal" : "numeric"} value={v} placeholder="0" onChange={(e) => on(e.target.value.replace(dec ? /[^\d.]/g : /\D/g, ""))} className={`${input} !h-11 ${isMoney ? "pl-7" : ""}`} />
      </span>
    </label>
  );
}

/** Send goods back: stock goes down and what you owe the supplier goes down. */
function ReturnToSupplier({ items, sups, supId, onClose, onDone }: { items: MenuItem[]; sups: Sup[]; supId: string; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [sup, setSup] = useState(supId);
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<{ item: MenuItem; qty: string; serials: string }[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const found = q.trim() ? items.filter((i) => !i.has_variants && i.track_stock && (i.name.toLowerCase().includes(q.trim().toLowerCase()) || i.barcode === q.trim())).slice(0, 6) : [];
  const total = lines.reduce((a, l) => a + n(l.qty) * Number(l.item.cost_price ?? 0) * (1 + Number(l.item.tax_rate ?? 0) / 100), 0);

  async function save() {
    if (!sup) return setError("Choose the supplier.");
    if (!lines.length) return setError("Add what you are sending back.");
    setBusy(true);
    const { data, error } = await supabase.rpc("return_to_supplier", {
      p_supplier: sup,
      p_items: lines.map((l) => ({ item_id: l.item.id, qty: n(l.qty), ...(l.item.serial_tracked ? { serials: serialList(l.serials) } : {}) })),
      p_note: note.trim() || null,
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    toast(`Returned · ${money((data as { total: number }).total)} less owed to ${sups.find((s) => s.id === sup)?.name ?? "the supplier"}`);
    onDone();
  }

  return (
    <Sheet title="Return goods to supplier" onClose={onClose}>
      <select aria-label="Supplier" value={sup} onChange={(e) => setSup(e.target.value)} className="h-12 rounded-2xl border border-line px-3 bg-white">
        <option value="">Choose a supplier…</option>
        {sups.map((s) => <option key={s.id} value={s.id}>{s.name} · you owe {money(s.balance)}</option>)}
      </select>
      <div className="relative">
        <input aria-label="Find a product" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Scan or type a product" className={input} />
        {found.length > 0 && (
          <ul className={`${card} absolute z-10 left-0 right-0 mt-1 p-1.5 shadow-lg`}>
            {found.map((i) => <li key={i.id}><button type="button" onClick={() => { setLines([...lines, { item: i, qty: "1", serials: "" }]); setQ(""); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-sand text-sm flex justify-between"><b>{i.name}</b><span className="text-ink-2">{fmtQty(Number(i.stock_qty))} in stock</span></button></li>)}
          </ul>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {lines.map((l, i) => (
          <li key={l.item.id + i} className="rounded-2xl border border-line p-3 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <b className="flex-1 text-sm truncate">{l.item.name}</b>
              <input aria-label={`Quantity of ${l.item.name}`} inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/[^\d.]/g, "") } : x)))} className="w-20 h-10 rounded-xl border border-line text-center font-bold" />
              <button type="button" aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="size-9 grid place-items-center rounded-full hover:bg-sand"><X size={15} /></button>
            </div>
            {l.item.serial_tracked && <textarea aria-label="IMEI numbers going back" value={l.serials} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, serials: e.target.value } : x)))} rows={2} placeholder="IMEI of each piece going back" className="rounded-xl border border-line px-3 py-2 font-mono text-sm" />}
          </li>
        ))}
      </ul>
      <input aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (damaged, expired, wrong size…)" className={input} />
      {lines.length > 0 && <p className="text-sm text-ink-2">About <b className="text-ink">{money(total)}</b> comes off what you owe, at cost with GST.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button type="button" disabled={busy} onClick={save} className={btnBright}>{busy ? "Saving…" : "Send back · stock goes down"}</button>
    </Sheet>
  );
}
