"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Camera, Check, FileText, Loader2, Package, Paperclip, Plus, Search, Sparkles, Trash2, Upload } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { ShopPurchase } from "@/components/shop/ShopPurchase";
import { useNotify } from "@/components/Notify";
import { errorText, money, todayLocal } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { SupplierSheet } from "@/components/stock/SupplierSheet";
import type { MenuItem } from "@/lib/types";
import { matchItem, matchSupplier, type BillScan, type ScannedItem } from "@/lib/billScan";

interface Line {
  item: MenuItem;
  qty: string;
  cost: string;
  /** Medicines: batch, expiry (YYYY-MM or YYYY-MM-DD) and MRP, kept per batch for the pharmacy. */
  batch?: string;
  expiry?: string;
  mrp?: string;
}
const isMed = (i: MenuItem) => /^(30|33)/.test(i.hsn ?? "");
/** "2027-08" → last day of that month; "2027-08-15" stays. */
function expiryDate(v: string) {
  const m = v.trim().match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return null;
  if (m[3]) return v.trim();
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0));
  return d.toISOString().slice(0, 10);
}
interface Sup {
  id: string;
  name: string;
  balance: number;
}

export default function NewPurchasePage() {
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail") return <ShopPurchase />;
  return <OtherPurchase />;
}

function OtherPurchase() {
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
  // Supplier bill: photo or PDF, read by the bill reader, kept with the purchase.
  const [scanState, setScanState] = useState<"idle" | "uploading" | "reading">("idle");
  const [billPath, setBillPath] = useState<string | null>(null);
  const [billName, setBillName] = useState("");
  const [billView, setBillView] = useState<string | null>(null);
  const [scan, setScan] = useState<BillScan | null>(null);
  const [unmatched, setUnmatched] = useState<{ line: ScannedItem; pick: string; price: string }[]>([]);
  const [fixing, setFixing] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [newItem, setNewItem] = useState<{ name: string; unit: string; cost: string; price: string; tax: string } | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadSuppliers(select?: string) {
    const { data } = await supabase.rpc("supplier_list", { p_restaurant: restaurant.id });
    const list = ((data ?? []) as Sup[]).map((s) => ({ ...s, balance: Number(s.balance) }));
    setSups(list);
    if (select) setSupplier(select);
    return list;
  }

  async function loadItems() {
    const { data } = await supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("name");
    const list = ((data ?? []) as MenuItem[]).map((i) => ({ ...i, cost_price: i.cost_price === null ? null : Number(i.cost_price) }));
    setItems(list);
    return list;
  }

  useEffect(() => {
    loadItems();
    loadSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, restaurant.id]);

  // What this supplier usually brings, for one-tap adding.
  useEffect(() => {
    if (!supplier) return setRecent([]);
    (async () => {
      const { data: ps } = await supabase.from("purchases").select("id").eq("supplier_id", supplier).order("created_at", { ascending: false }).limit(15);
      const ids = ((ps ?? []) as { id: string }[]).map((p) => p.id);
      if (!ids.length) return setRecent([]);
      const { data: its } = await supabase.from("purchase_items").select("item_id").in("purchase_id", ids).limit(300);
      const seen: string[] = [];
      for (const r of (its ?? []) as { item_id: string | null }[]) if (r.item_id && !seen.includes(r.item_id)) seen.push(r.item_id);
      setRecent(seen);
    })();
  }, [supabase, supplier]);

  const suggestions = useMemo(() => {
    const inBill = new Set(lines.map((l) => l.item.id));
    const byId = new Map(items.map((i) => [i.id, i]));
    const fromSup = recent.map((id) => byId.get(id)).filter((i): i is MenuItem => !!i && !inBill.has(i.id)).slice(0, 8);
    const low = items
      .filter((i) => i.track_stock && !inBill.has(i.id) && !fromSup.some((x) => x.id === i.id) && Number(i.stock_qty) <= Number(i.reorder_level ?? 0))
      .slice(0, 8);
    return { fromSup, low };
  }, [items, recent, lines]);

  async function createItem() {
    if (!newItem) return;
    if (!newItem.name.trim()) return toast("Enter the item name.", "error");
    if (newItem.price === "" || !(Number(newItem.price) >= 0)) return toast("Enter the selling price.", "error");
    setSavingItem(true);
    const { data, error } = await supabase.rpc("import_products", {
      p_restaurant: restaurant.id,
      p_rows: [{ name: newItem.name.trim(), price: String(Number(newItem.price)), cost_price: newItem.cost, unit: newItem.unit.trim(), tax_rate: newItem.tax, stock: "0" }],
    });
    const errs = (data as { errors?: { error: string }[] } | null)?.errors ?? [];
    if (error || errs.length) {
      setSavingItem(false);
      return toast(error ? errorText(error) : errs[0].error, "error");
    }
    const list = await loadItems();
    const it = list.find((i) => i.name.trim().toLowerCase() === newItem.name.trim().toLowerCase());
    setSavingItem(false);
    if (it) setLines((ls) => (ls.some((l) => l.item.id === it.id) ? ls : [...ls, { item: it, qty: "", cost: newItem.cost }]));
    toast(`${newItem.name.trim()} added to your items`);
    setNewItem(null);
    setSearch("");
  }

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
    if (unmatched.some((u) => u.pick !== "skip")) {
      setBusy(false);
      return toast("Some lines from the bill are not added yet. Add them or mark them Skip.", "error");
    }
    const { data: pid, error } = await supabase.rpc("save_purchase", {
      p_restaurant: restaurant.id,
      p_supplier: supplier || null,
      p_bill_no: billNo,
      p_bill_date: date,
      p_items: good.map((l) => ({ item_id: l.item.id, qty: Number(l.qty), unit_cost: Number(l.cost) })),
      p_paid: paidNow,
      p_method: method,
      p_note: "",
    });
    if (!error && pid) {
      const meds = good.filter((l) => isMed(l.item) && l.batch?.trim() && l.expiry && expiryDate(l.expiry));
      if (meds.length) {
        const { error: bErr } = await supabase.rpc("add_purchase_batches", {
          p_purchase: pid as string,
          p_batches: meds.map((l) => ({ item_id: l.item.id, batch_no: l.batch!.trim(), expiry: expiryDate(l.expiry!), qty: Number(l.qty), cost: l.cost, mrp: l.mrp ?? "" })),
        });
        if (bErr) toast(`Saved, but batches were not recorded: ${errorText(bErr)}`, "error");
      }
    }
    if (!error && billPath && pid) {
      const { error: fErr } = await supabase.rpc("set_purchase_file", { p_purchase: pid as string, p_path: billPath });
      if (fErr) toast(`Saved, but the bill file could not be linked: ${errorText(fErr)}`, "error");
    }
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Purchase saved · ${good.length} ${good.length === 1 ? "item" : "items"} added to stock`);
    router.replace("/purchases");
  }

  const sup = sups.find((s) => s.id === supplier);

  /** Put the bill's lines into the purchase: matched items go straight in, the rest wait for a decision. */
  function applyScan(r: BillScan, list: MenuItem[], supList: Sup[]) {
    if (r.bill_no && !billNo) setBillNo(r.bill_no);
    if (r.bill_date) setDate(r.bill_date);
    const s = matchSupplier(r.supplier_name, supList);
    if (s) setSupplier(s.id);
    const add: Line[] = [];
    const wait: { line: ScannedItem; pick: string; price: string }[] = [];
    for (const l of r.items) {
      const m = matchItem(l, list);
      if (!m) {
        wait.push({ line: l, pick: "new", price: "" });
        continue;
      }
      const have = add.find((x) => x.item.id === m.id);
      if (have) have.qty = String(Math.round((Number(have.qty) + l.qty) * 1000) / 1000);
      else add.push({ item: m, qty: String(l.qty), cost: String(l.unit_cost), batch: l.batch ?? undefined, expiry: l.expiry ?? undefined, mrp: l.mrp != null ? String(l.mrp) : undefined });
    }
    setLines((old) => {
      const out = [...old];
      for (const a of add) {
        const i = out.findIndex((x) => x.item.id === a.item.id);
        if (i >= 0) out[i] = a;
        else out.push(a);
      }
      return out;
    });
    setUnmatched(wait);
    return { matched: add.length, waiting: wait.length, supplierFound: !!s };
  }

  async function onBill(f: File | undefined) {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast("The file is over 10 MB. Take a smaller photo or a lighter PDF.", "error");
    const ext = (f.name.split(".").pop() || (f.type === "application/pdf" ? "pdf" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
    const path = `${restaurant.id}/${todayLocal().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
    setScanState("uploading");
    setScan(null);
    const { error: upErr } = await supabase.storage.from("purchase-bills").upload(path, f, { contentType: f.type || undefined, upsert: false });
    if (upErr) {
      setScanState("idle");
      return toast(errorText(upErr), "error");
    }
    setBillPath(path);
    setBillName(f.name || "Bill");
    setBillView(f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    setScanState("reading");
    try {
      const { data: sess } = await supabase.auth.getSession();
      const res = await fetch("/api/purchases/scan", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${sess.session?.access_token ?? ""}` },
        body: JSON.stringify({ restaurantId: restaurant.id, path }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; scan?: BillScan };
      if (!res.ok || !j.scan) throw new Error(j.error || "Could not read this bill.");
      setScan(j.scan);
      const [list, supList] = await Promise.all([loadItems(), loadSuppliers()]);
      const r = applyScan(j.scan, list, supList);
      if (j.scan.items.length === 0) toast("The bill is attached, but no items could be read. Add them by hand.", "error");
      else toast(`Read ${j.scan.items.length} lines · ${r.matched} matched${r.waiting ? ` · ${r.waiting} need a decision` : ""}`);
    } catch (e) {
      toast(`${errorText(e)} The bill is still attached.`, "error");
    } finally {
      setScanState("idle");
    }
  }

  async function resolveUnmatched() {
    const make = unmatched.filter((u) => u.pick === "new");
    for (const u of make) {
      if (u.price === "" || !(Number(u.price) >= 0)) return toast(`Enter the selling price of ${u.line.name}.`, "error");
    }
    setFixing(true);
    let list = items;
    if (make.length) {
      const { data, error } = await supabase.rpc("import_products", {
        p_restaurant: restaurant.id,
        p_rows: make.map((u) => ({
          name: u.line.name,
          price: String(Number(u.price)),
          cost_price: String(u.line.unit_cost),
          unit: u.line.unit ?? "",
          tax_rate: u.line.tax_rate === null ? "" : String(u.line.tax_rate),
          barcode: u.line.barcode ?? "",
          hsn: u.line.hsn ?? "",
          stock: "0",
        })),
      });
      if (error) {
        setFixing(false);
        return toast(errorText(error), "error");
      }
      const errs = (data as { errors?: { row: number; error: string }[] } | null)?.errors ?? [];
      if (errs.length) toast(`${errs.length} could not be added: ${errs.map((e) => e.error).join(", ")}`, "error");
      list = await loadItems();
    }
    const add: Line[] = [];
    const left: typeof unmatched = [];
    for (const u of unmatched) {
      const it = u.pick === "new" ? list.find((i) => i.name.trim().toLowerCase() === u.line.name.trim().toLowerCase()) : list.find((i) => i.id === u.pick);
      if (!it) {
        if (u.pick !== "skip") left.push(u);
        continue;
      }
      add.push({ item: it, qty: String(u.line.qty), cost: String(u.line.unit_cost) });
    }
    setLines((old) => {
      const out = [...old];
      for (const a of add) {
        const i = out.findIndex((x) => x.item.id === a.item.id);
        if (i >= 0) out[i] = { ...out[i], qty: String(Math.round((Number(out[i].qty) + Number(a.qty)) * 1000) / 1000) };
        else out.push(a);
      }
      return out;
    });
    setUnmatched(left);
    setFixing(false);
    if (add.length) toast(`${add.length} added to the purchase`);
  }

  const paperTotal = scan?.grand_total ?? null;
  const totalsDiffer = paperTotal !== null && lines.length > 0 && unmatched.length === 0 && Math.abs(paperTotal - total) > 1;

  return (
    <div className="flex flex-col min-h-[calc(100vh-92px)] md:min-h-screen">
      <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-3xl w-full mx-auto flex-1">
        <div className="flex items-center gap-3">
          <Link href="/purchases" aria-label="Back" className="size-11 grid place-items-center rounded-full bg-white">
            <ArrowLeft size={20} />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-bold">New purchase</h1>
            <p className="text-sm text-muted">Goods in from a supplier</p>
          </div>
        </div>

        <div className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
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

        <div className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <span className="size-10 rounded-full bg-[#fff1e6] text-[#c2410c] grid place-items-center shrink-0" aria-hidden>
              <Sparkles size={18} />
            </span>
            <div className="flex-1">
              <div className="font-bold">Scan the supplier&apos;s bill</div>
              <div className="text-xs text-muted">Take a photo or upload a PDF. Items, quantities, costs and GST are filled in for you, and the bill is kept with this purchase.</div>
            </div>
          </div>
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onBill(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { onBill(e.target.files?.[0]); e.target.value = ""; }} />
          {scanState !== "idle" ? (
            <div className="min-h-12 rounded-2xl bg-sand flex items-center justify-center gap-2 text-sm font-bold" role="status">
              <Loader2 size={18} className="animate-spin" aria-hidden />
              {scanState === "uploading" ? "Uploading the bill…" : "Reading the bill… (about 10 seconds)"}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => camRef.current?.click()} className="min-h-12 rounded-full bg-[#161616] text-white font-bold flex items-center justify-center gap-2">
                <Camera size={18} aria-hidden /> Take photo
              </button>
              <button onClick={() => fileRef.current?.click()} className="min-h-12 rounded-full bg-sand font-bold flex items-center justify-center gap-2">
                <Upload size={18} aria-hidden /> Upload photo / PDF
              </button>
            </div>
          )}
          {billPath && (
            <div className="flex items-center gap-3 rounded-2xl bg-sand px-3 py-2">
              {billView ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={billView} alt="Supplier bill" className="size-12 rounded-lg object-cover" />
              ) : (
                <span className="size-12 rounded-lg bg-white grid place-items-center" aria-hidden><FileText size={20} /></span>
              )}
              <div className="flex-1 min-w-0 text-sm">
                <div className="font-semibold truncate flex items-center gap-1.5"><Paperclip size={14} aria-hidden /> {billName}</div>
                <div className="text-xs text-muted">
                  Attached · saved with this purchase
                  {scan?.supplier_name ? ` · from ${scan.supplier_name}` : ""}
                </div>
              </div>
            </div>
          )}
          {scan && scan.supplier_name && !supplier && (
            <div className="flex items-center gap-2 text-sm rounded-2xl bg-[#fff8e6] px-3 py-2">
              <span className="flex-1">Supplier on the bill: <strong>{scan.supplier_name}</strong> is not in your list.</span>
              <button onClick={() => setAddSup(true)} className="min-h-9 px-3 rounded-full bg-white font-bold text-xs">Add supplier</button>
            </div>
          )}
          {unmatched.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-sm font-bold">{unmatched.length} {unmatched.length === 1 ? "line is" : "lines are"} not in your items</div>
              <ul className="flex flex-col gap-2">
                {unmatched.map((u, i) => (
                  <li key={i} className="rounded-2xl ring-1 ring-line p-3 flex flex-col gap-2">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="font-semibold">{u.line.name}</span>
                      <span className="text-muted whitespace-nowrap">
                        {u.line.qty} {u.line.unit ?? ""} × {money(u.line.unit_cost)}
                        {u.line.tax_rate !== null ? ` · ${u.line.tax_rate}%` : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label={`What is ${u.line.name}`}
                        value={u.pick}
                        onChange={(e) => setUnmatched(unmatched.map((x, j) => (j === i ? { ...x, pick: e.target.value } : x)))}
                        className="flex-1 min-w-[180px] min-h-10 rounded-xl border border-line px-2 text-sm bg-white"
                      >
                        <option value="new">Add as a new item</option>
                        <option value="skip">Skip this line</option>
                        <optgroup label="Same as an item I have">
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>{it.name}</option>
                          ))}
                        </optgroup>
                      </select>
                      {u.pick === "new" && (
                        <input
                          inputMode="decimal"
                          aria-label={`Selling price of ${u.line.name}`}
                          placeholder={`Selling price (${loc().currency})`}
                          value={u.price}
                          onChange={(e) => setUnmatched(unmatched.map((x, j) => (j === i ? { ...x, price: e.target.value.replace(/[^0-9.]/g, "") } : x)))}
                          className="w-40 min-h-10 rounded-xl border border-line px-3 text-sm"
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <button disabled={fixing} onClick={resolveUnmatched} className="min-h-11 rounded-full bg-[#f97316] text-[#161616] font-extrabold disabled:opacity-60">
                {fixing ? "Adding…" : "Add these to the purchase"}
              </button>
            </div>
          )}
          {totalsDiffer && (
            <p role="alert" className="flex items-start gap-2 text-sm rounded-2xl bg-[#FDECEC] text-[#9b1c1c] px-3 py-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
              The bill says {money(paperTotal!)} but these lines come to {money(total)}. Check the quantities and costs before saving.
            </p>
          )}
        </div>

        <div className="relative">
          <label className="flex items-center gap-2 bg-white rounded-full px-4 min-h-12">
            <Search size={18} className="text-muted" aria-hidden />
            <span className="sr-only">Add item</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  add(matches[0]);
                } else if (e.key === "Enter" && search.trim()) {
                  e.preventDefault();
                  setNewItem({ name: search.trim(), unit: "nos", cost: "", price: "", tax: String(settings.gst_rate) });
                }
              }}
              placeholder="Add item: type a name or scan barcode"
              className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            />
          </label>
          {search.trim() && (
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
              {!matches.some((i) => i.name.trim().toLowerCase() === search.trim().toLowerCase()) && (
                <li>
                  <button
                    onClick={() => setNewItem({ name: search.trim(), unit: "nos", cost: "", price: "", tax: String(settings.gst_rate) })}
                    className="w-full text-left px-4 py-3 bg-[#fff1e6] hover:bg-[#ffe4cc] flex items-center gap-2 font-bold text-[#c2410c]"
                  >
                    <Plus size={16} aria-hidden /> Add new item &ldquo;{search.trim()}&rdquo;
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>

        {!search.trim() && (suggestions.fromSup.length > 0 || suggestions.low.length > 0) && (
          <div className="flex flex-col gap-2">
            {(
              [
                [sup ? `Usually from ${sup.name}` : "", suggestions.fromSup],
                ["Running low", suggestions.low],
              ] as const
            )
              .filter(([, list]) => list.length > 0)
              .map(([title, list]) => (
                <div key={title} className="flex flex-col gap-1.5">
                  <div className="text-xs font-bold text-muted px-1">{title}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((i) => (
                      <button key={i.id} onClick={() => add(i)} className="h-9 px-3 rounded-full bg-white text-sm font-semibold flex items-center gap-1.5 hover:bg-[#fff1e6]">
                        <Plus size={14} aria-hidden /> {i.name}
                        {i.track_stock && <span className="text-[11px] text-muted font-normal">{fmtQty(Number(i.stock_qty))} {i.unit}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}

        {lines.length === 0 ? (
          <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
            <Package size={28} aria-hidden />
            Add the items on the supplier&apos;s bill.
          </div>
        ) : (
          <ul className="bg-white rounded-[24px] divide-y divide-sand">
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
                  {isMed(l.item) && (
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                        Batch no
                        <input value={l.batch ?? ""} onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, batch: e.target.value.toUpperCase() } : x)))} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold text-ink" />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                        Expiry
                        <input type="month" value={(l.expiry ?? "").slice(0, 7)} onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, expiry: e.target.value } : x)))} className="min-h-10 rounded-xl border border-line px-2 text-sm text-ink" />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                        MRP
                        <input inputMode="decimal" value={l.mrp ?? ""} onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, mrp: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className="min-h-10 rounded-xl border border-line px-3 text-sm text-ink" />
                      </label>
                      {(!l.batch?.trim() || !l.expiry) && <p className="col-span-3 text-xs text-[#92400e]">Add batch and expiry so the pharmacy can give this out earliest-expiry first.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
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

      <div className="sticky bottom-[calc(86px+env(safe-area-inset-bottom))] md:bottom-3 z-20 bg-white rounded-[26px] md:mb-3 shadow-[0_-8px_24px_rgba(22,21,26,0.08)] p-4 md:px-6 flex flex-col gap-2 max-w-3xl w-[calc(100%-2rem)] md:w-[calc(100%-3rem)] mx-auto">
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

      {newItem && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="New item">
          <div className="bg-white w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3">
            <h2 className="text-xl font-bold">New item</h2>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Name
              <input value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Unit
                <input list="unit-list" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
                <datalist id="unit-list">
                  {Array.from(new Set(["nos", "kg", "g", "litre", "ml", "box", "pack", "bottle", ...items.map((i) => i.unit)])).map((u) => <option key={u} value={u} />)}
                </datalist>
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                {loc().taxName} %
                <input inputMode="decimal" value={newItem.tax} onChange={(e) => setNewItem({ ...newItem, tax: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Cost ({loc().currency})
                <input inputMode="decimal" value={newItem.cost} onChange={(e) => setNewItem({ ...newItem, cost: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Selling price ({loc().currency})
                <input inputMode="decimal" value={newItem.price} onChange={(e) => setNewItem({ ...newItem, price: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
            </div>
            <p className="text-xs text-muted">Saved to your items with stock tracking on. This purchase adds its stock.</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setNewItem(null)} className="min-h-12 rounded-full bg-sand font-bold">Cancel</button>
              <button disabled={savingItem} onClick={createItem} className="min-h-12 rounded-full bg-[#161616] text-white font-bold disabled:opacity-60">{savingItem ? "Adding…" : "Add item"}</button>
            </div>
          </div>
        </div>
      )}
      {addSup && <SupplierSheet initial={scan ? { name: scan.supplier_name, gstin: scan.supplier_gstin } : undefined} onClose={() => setAddSup(false)} onDone={(id) => { loadSuppliers(id); }} />}
    </div>
  );
}
