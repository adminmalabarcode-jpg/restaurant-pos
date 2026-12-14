"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Camera, FileUp, Plus, Printer, Search, Tag, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { COLOURS, DECIMAL_UNITS, SIZE_RUNS, kindFeatures } from "@/lib/shopKinds";
import { imageExt, imageProblem, IMAGE_ACCEPT } from "@/lib/upload";
import type { Category, MenuItem } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { ImportSheet } from "@/components/catalog/ImportSheet";
import { Guide } from "@/components/Guide";
import { Barcode } from "./Barcode";
import { CameraScanner } from "./CameraScanner";
import { Empty, btnBright, btnLight, card, input, label } from "./ui";

type Filter = "all" | "low" | "third" | "off";
type Cell = { id?: string; opening: string; stock?: number; barcode?: string | null };
type Draft = {
  id?: string; name: string; category_id: string; is_available: boolean; image_url: string | null;
  price: string; cost: string; mrp: string; tax_rate: string; hsn: string; barcode: string; autoCode: boolean;
  unit: string; allow_decimal: boolean; short_code: string; track_stock: boolean; opening: string; reorder: string;
  brand: string; style_no: string; warranty: string; serial_tracked: boolean; batch_tracked: boolean; salt: string; schedule: string;
  wholesale: string; contractor: string;
  has_variants: boolean; sizes: string[]; colours: { name: string; hex: string }[]; cells: Record<string, Cell>;
};

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const initials = (t: string) => t.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const key = (size: string, colour: string) => `${size}|${colour}`;

function draftOf(item: MenuItem | null, kids: MenuItem[], kindVariants: boolean): Draft {
  const sizes = Array.from(new Set(kids.map((k) => k.var_size ?? "")));
  const colours: Draft["colours"] = [];
  kids.forEach((k) => {
    const n = k.var_colour ?? "";
    if (!colours.some((c) => c.name === n)) colours.push({ name: n, hex: k.colour_hex ?? COLOURS.find((x) => x[0] === n)?.[1] ?? "#cccccc" });
  });
  const cells: Record<string, Cell> = {};
  kids.filter((k) => k.is_available).forEach((k) => (cells[key(k.var_size ?? "", k.var_colour ?? "")] = { id: k.id, opening: "", stock: Number(k.stock_qty ?? 0), barcode: k.barcode }));
  return {
    id: item?.id, name: item?.name ?? "", category_id: item?.category_id ?? "", is_available: item?.is_available ?? true, image_url: item?.image_url ?? null,
    price: s(item?.price), cost: s(item?.cost_price), mrp: s(item?.mrp), tax_rate: s(item?.tax_rate), hsn: s(item?.hsn),
    barcode: item?.barcode ?? "", autoCode: !item || !item.barcode || item.barcode.startsWith("200"),
    unit: item?.unit ?? "nos", allow_decimal: item?.allow_decimal ?? false, short_code: s(item?.short_code), track_stock: item ? item.track_stock : true,
    opening: "", reorder: s(item?.reorder_level), brand: s(item?.brand), style_no: s(item?.style_no), warranty: s(item?.warranty_months),
    serial_tracked: item?.serial_tracked ?? false, batch_tracked: item?.batch_tracked ?? false, salt: s(item?.salt), schedule: item?.schedule ?? "",
    wholesale: s(item?.wholesale_price), contractor: s(item?.contractor_price),
    has_variants: item ? Boolean(item.has_variants) : kindVariants,
    sizes: item?.has_variants ? sizes : kindVariants ? ["S", "M", "L", "XL"] : [],
    colours: item?.has_variants ? colours : [{ name: "", hex: "#D6CCC0" }],
    cells: item?.has_variants ? cells : kindVariants ? Object.fromEntries(["S", "M", "L", "XL"].map((z) => [key(z, ""), { opening: "" }])) : {},
  };
}

/** Shops: every product, with its barcode, sizes and colours, batches or IMEIs. */
export function ShopProducts() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can } = useStaff();
  const { toast } = useNotify();
  const f = kindFeatures(settings.shop_kind);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [third, setThird] = useState<Set<string>>(new Set());
  const [batches, setBatches] = useState<{ batch_no: string; expiry: string; qty: number }[]>([]);
  const [serials, setSerials] = useState<{ serial: string; received_at: string }[]>([]);
  const [scanCode, setScanCode] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const editable = can("menu");

  const thirdLabel = f.batches && settings.shop_kind !== "bakery" ? "Expiring" : f.serials ? "60+ days" : f.levels ? "Contractor" : "New in";

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
    ]);
    if (m.error) setError(errorText(m.error));
    setItems(((m.data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price), stock_qty: Number(i.stock_qty ?? 0) })));
    setCategories((c.data ?? []) as Category[]);
    setLoading(false);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
  }, [load]);

  // The third filter depends on the kind of shop.
  useEffect(() => {
    if (thirdLabel === "Expiring") {
      const to = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      supabase.from("med_batches").select("item_id").eq("restaurant_id", restaurant.id).gt("qty", 0).lte("expiry", to).then(({ data }) => setThird(new Set((data ?? []).map((r: { item_id: string }) => r.item_id))));
    } else if (thirdLabel === "60+ days") {
      supabase.from("item_serials").select("item_id").eq("restaurant_id", restaurant.id).eq("status", "in_stock").lt("received_at", new Date(Date.now() - 60 * 864e5).toISOString()).then(({ data }) => setThird(new Set((data ?? []).map((r: { item_id: string }) => r.item_id))));
    }
  }, [supabase, restaurant.id, thirdLabel]);

  const tops = useMemo(() => items.filter((i) => !i.parent_id), [items]);
  const kidsOf = useCallback((id: string) => items.filter((i) => i.parent_id === id), [items]);
  const stockOf = useCallback((i: MenuItem) => (i.has_variants ? kidsOf(i.id).filter((k) => k.is_available).reduce((a, k) => a + Math.max(0, Number(k.stock_qty)), 0) : Number(i.stock_qty)), [kidsOf]);
  const lowOf = useCallback((i: MenuItem) => {
    if (i.has_variants) return kidsOf(i.id).some((k) => k.is_available && k.track_stock && Number(k.stock_qty) <= (k.reorder_level ?? 2));
    return i.track_stock && Number(i.stock_qty) <= (i.reorder_level ?? 5);
  }, [kidsOf]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return tops.filter((i) => {
      if (t && !(i.name.toLowerCase().includes(t) || (i.barcode ?? "").includes(t) || (i.short_code ?? "") === t || (i.brand ?? "").toLowerCase().includes(t) || kidsOf(i.id).some((k) => (k.barcode ?? "") === t))) return false;
      if (filter === "off") return !i.is_available;
      if (filter === "low") return i.is_available && lowOf(i);
      if (filter === "third") {
        if (thirdLabel === "New in") return new Date(i.created_at ?? 0).getTime() > Date.now() - 14 * 864e5;
        if (thirdLabel === "Contractor") return i.contractor_price !== null && i.contractor_price !== undefined;
        return third.has(i.id) || kidsOf(i.id).some((k) => third.has(k.id));
      }
      return true;
    });
  }, [tops, q, filter, lowOf, third, thirdLabel, kidsOf]);

  const pieces = tops.reduce((a, i) => a + (i.track_stock || i.has_variants ? Math.max(0, stockOf(i)) : 0), 0);
  const worth = items.filter((i) => i.track_stock && !i.has_variants).reduce((a, i) => a + Math.max(0, Number(i.stock_qty)) * Number(i.cost_price ?? 0), 0);

  function open(item: MenuItem | null) {
    setError("");
    setFile(null);
    setSel(item?.id ?? "new");
    setDraft(draftOf(item, item ? kidsOf(item.id) : [], f.variants));
    setBatches([]);
    setSerials([]);
    if (item?.batch_tracked) supabase.from("med_batches").select("batch_no, expiry, qty").eq("item_id", item.id).gt("qty", 0).order("expiry").then(({ data }) => setBatches((data ?? []) as typeof batches));
    if (item?.serial_tracked) supabase.from("item_serials").select("serial, received_at").eq("item_id", item.id).eq("status", "in_stock").order("received_at").then(({ data }) => setSerials((data ?? []) as typeof serials));
  }

  // Open the product named in the address (?item=…), e.g. from Stock.
  useEffect(() => {
    if (loading || sel) return;
    const nw = new URLSearchParams(window.location.search).get("new");
    if (nw && can("menu")) {
      const d = draftOf(null, [], false);
      setSel("new");
      setDraft({ ...d, barcode: nw, autoCode: false, has_variants: false, sizes: [], colours: [], cells: {} });
      return;
    }
    const id = new URLSearchParams(window.location.search).get("item");
    const it = id ? items.find((i) => i.id === id) : null;
    if (it) open(it.parent_id ? items.find((i) => i.id === it.parent_id) ?? it : it);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  function addSize(...list: string[]) {
    if (!draft) return;
    const add = list.map((x) => x.trim()).filter((x) => x && !draft.sizes.includes(x));
    if (!add.length) return;
    const cells = { ...draft.cells };
    const base = draft.sizes.filter((x) => x !== "");
    add.forEach((sz) => draft.colours.forEach((c) => (cells[key(sz, c.name)] ??= { opening: "" })));
    // A blank size was only a stand-in until real sizes came.
    Object.keys(cells).forEach((k) => { if (k.startsWith("|") && !cells[k]!.id) delete cells[k]; });
    set({ sizes: [...base, ...add, ...(draft.sizes.includes("") && Object.keys(cells).some((k) => k.startsWith("|")) ? [""] : [])], cells });
  }
  function addColour(name: string, hex: string) {
    if (!draft || !name.trim() || draft.colours.some((c) => c.name === name.trim())) return;
    const cells = { ...draft.cells };
    // "One colour" was only a stand-in until a real colour came.
    const blankUsed = Object.entries(cells).some(([k, c]) => k.endsWith("|") && c.id);
    if (!blankUsed) Object.keys(cells).forEach((k) => { if (k.endsWith("|")) delete cells[k]; });
    (draft.sizes.length ? draft.sizes : [""]).forEach((sz) => (cells[key(sz, name.trim())] ??= { opening: "" }));
    set({ colours: [...draft.colours.filter((c) => c.name !== "" || blankUsed), { name: name.trim(), hex }], sizes: draft.sizes.length ? draft.sizes : [""], cells });
  }
  function dropSize(sz: string) {
    if (!draft) return;
    const cells = Object.fromEntries(Object.entries(draft.cells).filter(([k]) => !k.startsWith(`${sz}|`)));
    set({ sizes: draft.sizes.filter((x) => x !== sz), cells });
  }
  function dropColour(c: string) {
    if (!draft) return;
    const cells = Object.fromEntries(Object.entries(draft.cells).filter(([k]) => !k.endsWith(`|${c}`)));
    set({ colours: draft.colours.filter((x) => x.name !== c), cells });
  }
  function toggleCell(sz: string, c: string) {
    if (!draft) return;
    const k = key(sz, c);
    const cells = { ...draft.cells };
    if (cells[k]) delete cells[k];
    else cells[k] = { opening: "" };
    set({ cells });
  }

  async function save() {
    if (!draft) return;
    const price = Number(draft.price);
    if (!draft.name.trim()) return setError("Give the product a name.");
    if (draft.price === "" || !(price >= 0)) return setError("Enter the selling price.");
    if (draft.short_code && !/^\d{1,5}$/.test(draft.short_code)) return setError("Short code is 1 to 5 digits.");
    if (!draft.autoCode && draft.barcode.trim() && !/^[A-Za-z0-9-]{4,40}$/.test(draft.barcode.trim())) return setError("That barcode has characters a scanner cannot read.");
    if (draft.has_variants && Object.keys(draft.cells).length === 0) return setError("Add at least one size or colour, or turn sizes off.");
    setBusy(true);
    setError("");
    try {
      let image_url = draft.image_url;
      if (file) {
        const bad = imageProblem(file);
        if (bad) throw new Error(bad);
        const path = `${restaurant.id}/${crypto.randomUUID()}.${imageExt(file)}`;
        const { error: upErr } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false, contentType: file.type });
        if (upErr) throw upErr;
        image_url = supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
      }
      const num = (v: string) => (v.trim() === "" ? null : Number(v));
      const row = {
        restaurant_id: restaurant.id,
        name: draft.name.trim(),
        price,
        category_id: draft.category_id || null,
        is_available: draft.is_available,
        image_url,
        unit: draft.unit.trim() || "nos",
        allow_decimal: draft.allow_decimal,
        tax_rate: draft.tax_rate === "" ? null : Number(draft.tax_rate),
        hsn: draft.hsn.trim() || null,
        track_stock: draft.has_variants ? false : draft.track_stock,
        reorder_level: num(draft.reorder),
        cost_price: num(draft.cost),
        mrp: num(draft.mrp),
        barcode: draft.has_variants ? null : draft.autoCode && !draft.barcode.startsWith("200") ? null : draft.barcode.trim() || null,
        wholesale_price: num(draft.wholesale),
        contractor_price: num(draft.contractor),
        short_code: draft.short_code.trim() ? String(Number(draft.short_code)) : null,
        brand: draft.brand.trim() || null,
        style_no: draft.style_no.trim() || null,
        warranty_months: num(draft.warranty),
        serial_tracked: draft.serial_tracked,
        batch_tracked: draft.batch_tracked,
        salt: draft.salt.trim() || null,
        schedule: draft.schedule || null,
        is_veg: true,
      };
      const { data: saved, error } = draft.id
        ? await supabase.from("menu_items").update(row).eq("id", draft.id).select("id").single()
        : await supabase.from("menu_items").insert({ ...row, sort: items.length + 1 }).select("id").single();
      if (error) throw error;
      const id = (saved as { id: string }).id;
      if (draft.has_variants) {
        const rows = Object.entries(draft.cells).map(([k, c]) => {
          const [size, colour] = k.split("|");
          const hex = draft.colours.find((x) => x.name === colour)?.hex ?? null;
          return { id: c.id ?? null, size: size || null, colour: colour || null, hex, opening: c.id ? 0 : Number(c.opening) || 0, on: true };
        });
        const { data: r, error: vErr } = await supabase.rpc("save_variants", { p_parent: id, p_rows: rows });
        if (vErr) throw vErr;
        const res = r as { added: number; switched_off: number };
        toast(`${draft.name.trim()} saved${res.added ? ` · ${res.added} new size/colour boxes` : ""}${res.switched_off ? ` · ${res.switched_off} switched off` : ""}`);
      } else {
        const opening = Number(draft.opening);
        if (!draft.id && draft.track_stock && opening > 0) {
          const { error: sErr } = await supabase.rpc("adjust_stock", { p_item: id, p_change: opening, p_kind: "opening", p_note: "Opening stock" });
          if (sErr) toast(`Saved, but opening stock failed: ${errorText(sErr)}`, "error");
        }
        toast(draft.id ? `${draft.name.trim()} saved` : `${draft.name.trim()} added · barcode made`);
      }
      await load();
      setSel(id);
      setFile(null);
      const { data: fresh } = await supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).or(`id.eq.${id},parent_id.eq.${id}`);
      const list = (fresh ?? []) as MenuItem[];
      const me = list.find((x) => x.id === id) ?? null;
      setDraft(draftOf(me, list.filter((x) => x.parent_id === id), f.variants));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const current = draft?.id ? items.find((i) => i.id === draft.id) : null;
  const totalCells = draft ? Object.values(draft.cells).reduce((a, c) => a + (c.stock ?? (Number(c.opening) || 0)), 0) : 0;

  const editor = draft && (
    <section aria-label="Product" className={`${card} p-4 md:p-5 flex flex-col gap-4 mc-rise`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => { setSel(null); setDraft(null); }} aria-label="Back to products" className="lg:hidden size-10 rounded-full bg-sand grid place-items-center shrink-0"><ArrowLeft size={18} /></button>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={!editable} className="size-16 rounded-2xl bg-sand border border-dashed border-[#D6CCC0] grid place-items-center overflow-hidden shrink-0 text-xs font-bold text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {file ? <img src={URL.createObjectURL(file)} alt="" className="size-full object-cover" /> : draft.image_url ? <img src={draft.image_url} alt="" className="size-full object-cover" /> : "Photo"}
        </button>
        <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <input aria-label="Product name" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Product name" className="font-display text-[24px] leading-tight outline-none border-b border-transparent focus:border-bright bg-transparent w-full" />
          <div className="flex flex-wrap gap-2 items-center">
            <select aria-label="Category" value={draft.category_id} onChange={(e) => set({ category_id: e.target.value })} className="h-9 rounded-full bg-sand px-3 text-xs font-bold">
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {(f.variants || f.serials || draft.brand) && <input aria-label="Brand" value={draft.brand} onChange={(e) => set({ brand: e.target.value })} placeholder="Brand" className="h-9 w-32 rounded-full bg-sand px-3 text-xs font-bold outline-none" />}
            {f.variants && <input aria-label="Style or design number" value={draft.style_no} onChange={(e) => set({ style_no: e.target.value })} placeholder="Style no." className="h-9 w-28 rounded-full bg-sand px-3 text-xs font-bold outline-none" />}
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs font-bold shrink-0">
          <input type="checkbox" checked={draft.is_available} onChange={(e) => set({ is_available: e.target.checked })} className="size-5 accent-[#15803D]" />On sale
        </label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Field l="Selling price" v={draft.price} on={(v) => set({ price: v })} money />
        <Field l="Cost price" v={draft.cost} on={(v) => set({ cost: v })} money />
        <Field l="MRP" v={draft.mrp} on={(v) => set({ mrp: v })} money />
        <div className="flex flex-col gap-1">
          <span className={label}>GST · HSN</span>
          <div className="flex gap-1">
            <select aria-label="GST rate" value={draft.tax_rate} onChange={(e) => set({ tax_rate: e.target.value })} className="h-12 rounded-2xl border border-line px-2 text-sm bg-white">
              <option value="">Default</option>
              {["0", "5", "12", "18", "28"].map((g) => <option key={g} value={g}>{g}%</option>)}
            </select>
            <input aria-label="HSN code" value={draft.hsn} onChange={(e) => set({ hsn: e.target.value.replace(/\D/g, "").slice(0, 8) })} placeholder="HSN" inputMode="numeric" className="h-12 w-full min-w-0 rounded-2xl border border-line px-3 text-sm" />
          </div>
        </div>
      </div>
      {draft.cost && draft.price && Number(draft.price) > 0 && (
        <p className="text-xs text-ink-2 -mt-2">Margin <b className={Number(draft.price) - Number(draft.cost) > 0 ? "text-[#15803D]" : "text-[#B91C1C]"}>{money(Number(draft.price) - Number(draft.cost))} ({Math.round(((Number(draft.price) - Number(draft.cost)) / Number(draft.price)) * 100)}%)</b> on each</p>
      )}

      {/* Barcode */}
      {!draft.has_variants && (
        <div className="rounded-2xl bg-sand p-3.5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <span className={label}>{draft.autoCode ? "Barcode · made by the app" : "Barcode · company code"}</span>
            {draft.autoCode ? (
              draft.barcode ? (
                <div className="mt-1.5 bg-white rounded-xl p-2 inline-block"><Barcode code={draft.barcode} height={46} module={1.6} /></div>
              ) : (
                <p className="mt-1 text-sm text-ink-2">A barcode starting 200 is made when you save.</p>
              )
            ) : (
              <div className="mt-1.5 flex gap-1.5">
                <input aria-label="Company barcode" value={draft.barcode} onChange={(e) => set({ barcode: e.target.value.trim() })} placeholder="Scan the code on the pack" className={`${input} font-mono`} />
                <button type="button" aria-label="Scan with the camera" onClick={() => setScanCode(true)} className="size-12 shrink-0 rounded-2xl bg-sidebar text-[#FDBA74] grid place-items-center"><Camera size={18} /></button>
              </div>
            )}
            {draft.autoCode && draft.barcode && <p className="text-xs text-ink-2 mt-1">Print it on a tag, or scan it from any phone with the app.</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            {draft.id && draft.barcode && <Link href={`/barcodes?ids=${draft.id}`} className={`${btnLight} !h-10`}><Printer size={16} aria-hidden />Print labels</Link>}
            <button type="button" onClick={() => set(draft.autoCode ? { autoCode: false, barcode: draft.barcode.startsWith("200") ? "" : draft.barcode } : { autoCode: true, barcode: current?.barcode?.startsWith("200") ? current.barcode : "" })} className={`${btnLight} !h-10`}>
              <Tag size={16} aria-hidden />{draft.autoCode ? "Use company barcode" : "Use app barcode"}
            </button>
          </div>
        </div>
      )}

      {/* Sizes and colours */}
      {(f.variants || draft.has_variants) && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-[15px]">Stock by size and colour</h3>
              {draft.has_variants && <p className="text-xs text-ink-2">Each box has its own barcode · {fmtQty(totalCells)} pieces</p>}
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={draft.has_variants} disabled={Boolean(current?.has_variants)} onChange={(e) => set({ has_variants: e.target.checked })} className="size-5 accent-[#C2410C]" />Has sizes / colours
            </label>
          </div>
          {draft.has_variants && (
            <>
              <div className="overflow-x-auto">
                <table className="border-separate border-spacing-1.5 text-sm">
                  <thead>
                    <tr>
                      <th className="sr-only">Colour</th>
                      {draft.sizes.map((sz) => (
                        <th key={sz} scope="col" className="text-xs font-extrabold text-muted">
                          <span className="inline-flex items-center gap-0.5">{sz || "—"}
                            {!Object.entries(draft.cells).some(([k, c]) => k.startsWith(`${sz}|`) && c.id) && <button type="button" aria-label={`Remove size ${sz}`} onClick={() => dropSize(sz)} className="size-5 grid place-items-center rounded-full hover:bg-sand"><X size={11} /></button>}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {draft.colours.map((c) => (
                      <tr key={c.name}>
                        <th scope="row" className="text-left pr-1 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                            <span className="size-4 rounded-full border border-black/10" style={{ background: c.hex }} />{c.name || "One colour"}
                            {!Object.entries(draft.cells).some(([k, x]) => k.endsWith(`|${c.name}`) && x.id) && <button type="button" aria-label={`Remove colour ${c.name}`} onClick={() => dropColour(c.name)} className="size-5 grid place-items-center rounded-full hover:bg-sand"><X size={11} /></button>}
                          </span>
                        </th>
                        {draft.sizes.map((sz) => {
                          const cell = draft.cells[key(sz, c.name)];
                          if (!cell) return (
                            <td key={sz}><button type="button" aria-label={`Add ${sz} ${c.name}`} onClick={() => toggleCell(sz, c.name)} className="size-14 rounded-xl border-2 border-dashed border-line text-muted grid place-items-center"><Plus size={14} /></button></td>
                          );
                          if (cell.id) {
                            const v = cell.stock ?? 0;
                            return (
                              <td key={sz}>
                                <span title={cell.barcode ?? ""} aria-label={`${sz} ${c.name}: ${v} in stock`} className={`size-14 rounded-xl grid place-items-center font-extrabold text-[15px] border ${v <= 0 ? "bg-[#FDECEC] border-[#FECACA] text-[#B91C1C]" : v <= 2 ? "bg-[#FEF3C7] border-[#FDE68A] text-[#8A5A00]" : "bg-white border-line"}`}>{fmtQty(v)}</span>
                              </td>
                            );
                          }
                          return (
                            <td key={sz} className="relative">
                              <input aria-label={`Opening stock ${sz} ${c.name}`} inputMode="numeric" value={cell.opening} placeholder="0" onChange={(e) => set({ cells: { ...draft.cells, [key(sz, c.name)]: { ...cell, opening: e.target.value.replace(/\D/g, "") } } })} className="size-14 rounded-xl border-2 border-bright/60 bg-[#FFF8F1] text-center font-extrabold text-[15px] outline-none focus:border-bright" />
                              <button type="button" aria-label={`Remove ${sz} ${c.name}`} onClick={() => toggleCell(sz, c.name)} className="absolute -top-1 -right-1 size-5 rounded-full bg-white border border-line grid place-items-center"><X size={10} /></button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AddSizeColour onSize={addSize} onColour={addColour} runs={settings.shop_kind === "footwear" ? ["Shoes"] : Object.keys(SIZE_RUNS)} onRun={(run) => addSize(...SIZE_RUNS[run]!)} />
              <p className="text-xs text-ink-2">Red box: none left · amber: 2 or fewer. New boxes: type the opening stock. Later stock comes in through Purchases.</p>
            </>
          )}
        </div>
      )}

      {/* Loose items */}
      {(f.loose || draft.allow_decimal) && !draft.has_variants && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div className="flex flex-col gap-1 col-span-2 sm:col-span-1">
            <span className={label}>Sold as</span>
            <div role="radiogroup" aria-label="Sold as" className="flex bg-sand rounded-2xl p-1 h-12">
              {[["Loose, by " + (DECIMAL_UNITS.includes(draft.unit) ? draft.unit : "kg"), true], ["Packet", false]].map(([t, loose]) => (
                <button key={String(loose)} type="button" role="radio" aria-checked={draft.allow_decimal === loose} onClick={() => set(loose ? { allow_decimal: true, unit: DECIMAL_UNITS.includes(draft.unit) ? draft.unit : "kg" } : { allow_decimal: false, unit: DECIMAL_UNITS.includes(draft.unit) ? "nos" : draft.unit })}
                  className={`flex-1 rounded-xl text-xs font-extrabold ${draft.allow_decimal === loose ? "bg-white shadow-sm" : "text-ink-2"}`}>{t as string}</button>
              ))}
            </div>
          </div>
          <Field l="Short code (for scale)" v={draft.short_code} on={(v) => set({ short_code: v.replace(/\D/g, "").slice(0, 5) })} ph="101" />
          <Field l="Warn when below" v={draft.reorder} on={(v) => set({ reorder: v })} ph="5" />
        </div>
      )}

      {/* Medicines */}
      {(f.batches || draft.batch_tracked) && !draft.has_variants && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {f.rx && <Field l="Salt" v={draft.salt} on={(v) => set({ salt: v })} ph="Azithromycin" />}
            {f.rx && (
              <div className="flex flex-col gap-1">
                <span className={label}>Schedule</span>
                <select aria-label="Schedule" value={draft.schedule} onChange={(e) => set({ schedule: e.target.value })} className="h-12 rounded-2xl border border-line px-3 text-sm bg-white">
                  <option value="">OTC</option><option value="H">H (needs Rx)</option><option value="H1">H1</option><option value="X">X</option>
                </select>
              </div>
            )}
            <UnitField v={draft.unit} on={(v) => set({ unit: v })} l={f.rx ? "Pack" : "Unit"} opts={f.rx ? ["strip", "tablet", "bottle", "tube", "box"] : ["packet", "piece", "box", "kg"]} />
            <Field l="Warn when below" v={draft.reorder} on={(v) => set({ reorder: v })} ph="5" />
          </div>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={draft.batch_tracked} onChange={(e) => set({ batch_tracked: e.target.checked, track_stock: e.target.checked || draft.track_stock })} className="size-5 accent-[#C2410C]" />
            Track batch and expiry (the batch that expires first is sold first)
          </label>
          {batches.length > 0 && (
            <div>
              <span className={label}>Batches</span>
              <ul className="mt-1.5 flex flex-col gap-1">
                {batches.map((b) => {
                  const soon = b.expiry <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
                  return (
                    <li key={b.batch_no + b.expiry} className="flex items-center gap-3 rounded-xl bg-sand px-3 h-11 text-sm">
                      <b className="font-mono">{b.batch_no}</b><span className="text-ink-2">Exp {new Date(`${b.expiry}T12:00:00`).toLocaleDateString("en-IN", { month: "2-digit", year: "2-digit" })}</span>
                      <span className="flex-1 text-right">{fmtQty(Number(b.qty))} {draft.unit}</span>
                      <span className={`text-xs font-extrabold px-2 h-6 rounded-full grid place-items-center ${soon ? "bg-[#FEF3C7] text-[#8A5A00]" : "bg-[#DCFCE7] text-[#15803D]"}`}>{soon ? "Expires soon" : "OK"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Phones and serial numbers */}
      {(f.serials || draft.serial_tracked || f.warranty) && !draft.has_variants && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field l="Warranty (months)" v={draft.warranty} on={(v) => set({ warranty: v.replace(/\D/g, "").slice(0, 3) })} ph="12" />
            <Field l="Warn when below" v={draft.reorder} on={(v) => set({ reorder: v })} ph="2" />
          </div>
          {f.serials && (
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={draft.serial_tracked} onChange={(e) => set({ serial_tracked: e.target.checked, track_stock: e.target.checked || draft.track_stock })} className="size-5 accent-[#C2410C]" />
              Each piece has an IMEI / serial number
            </label>
          )}
          {serials.length > 0 && (
            <div>
              <span className={label}>In stock · {serials.length} {serials.length === 1 ? "piece" : "pieces"}</span>
              <ul className="mt-1.5 flex flex-col gap-1">
                {serials.map((x) => {
                  const days = Math.floor((Date.now() - new Date(x.received_at).getTime()) / 864e5);
                  return <li key={x.serial} className="rounded-xl bg-sand px-3 h-10 flex items-center justify-between text-sm"><span className="font-mono font-bold">{x.serial}</span><span className={days > 60 ? "text-[#C2410C] font-bold text-xs" : "text-xs text-muted"}>{days} days</span></li>;
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Trade prices */}
      {(f.levels || draft.wholesale || draft.contractor) && !draft.has_variants && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <UnitField v={draft.unit} on={(v) => set({ unit: v, allow_decimal: DECIMAL_UNITS.includes(v) })} l="Unit" opts={["bag", "ton", "kg", "sqft", "ft", "m", "box", "nos", "coil"]} />
          <Field l="Wholesale" v={draft.wholesale} on={(v) => set({ wholesale: v })} money />
          <Field l="Contractor" v={draft.contractor} on={(v) => set({ contractor: v })} money />
          {!f.loose && <Field l="Warn when below" v={draft.reorder} on={(v) => set({ reorder: v })} ph="10" />}
        </div>
      )}

      {/* Everyday shops */}
      {!f.variants && !f.loose && !f.batches && !f.serials && !f.levels && !draft.has_variants && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <UnitField v={draft.unit} on={(v) => set({ unit: v })} l="Unit" opts={["nos", "pack", "piece", "box", "ream", "set"]} />
          <Field l="Warn when below" v={draft.reorder} on={(v) => set({ reorder: v })} ph="5" />
        </div>
      )}

      {!draft.has_variants && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={draft.track_stock} onChange={(e) => set({ track_stock: e.target.checked })} className="size-5 accent-[#C2410C]" />Count stock
          </label>
          {!draft.id && draft.track_stock && !draft.serial_tracked && !draft.batch_tracked && (
            <label className="flex items-center gap-2 text-sm">Opening stock<input aria-label="Opening stock" inputMode="decimal" value={draft.opening} onChange={(e) => set({ opening: e.target.value.replace(/[^\d.]/g, "") })} className="w-24 h-10 rounded-xl border border-line px-3" /></label>
          )}
          {current?.track_stock && <span className="text-sm text-ink-2">In stock now: <b className="text-ink">{fmtQty(Number(current.stock_qty))} {current.unit}</b></span>}
        </div>
      )}

      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        {draft.id && <Link href={`/stock?item=${draft.id}`} className={btnLight}>Stock history</Link>}
        {editable && <button type="button" disabled={busy} onClick={save} className={btnBright}>{busy ? "Saving…" : "Save product"}</button>}
      </div>
    </section>
  );

  return (
    <div className="pb-24 md:pb-8 max-w-[1280px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-medium text-[32px] md:text-[40px] leading-none tracking-[-0.02em]">Products</h1>
          <p className="mt-1.5 text-sm text-ink-2">{tops.length} products · {fmtQty(pieces)} pieces in stock{worth > 0 ? ` · ${money(worth)} at cost` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && <button type="button" onClick={() => setImporting(true)} className={btnLight}><FileUp size={17} aria-hidden />Import from Excel</button>}
          <Link href="/barcodes" className={btnLight}><Printer size={17} aria-hidden />Print tags</Link>
          {editable && <button type="button" onClick={() => open(null)} className={btnBright}><Plus size={17} aria-hidden />Add product</button>}
        </div>
      </header>

      <Guide className="hidden md:flex" active={!draft ? 1 : draft.id ? 3 : 2}
        steps={[["Find or add", "Search, scan, or press Add product"], ["Fill the details", "Price, cost, and what this shop needs"], ["Save and print", "A barcode is made; print tags for the shelf"]]} />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-4 items-start">
        <section aria-label="Product list" className={`${draft ? "hidden lg:flex" : "flex"} flex-col gap-3`}>
          <label className="flex items-center gap-2 bg-white border border-line rounded-full px-4 h-12">
            <Search size={17} className="text-muted" aria-hidden />
            <span className="sr-only">Search products</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, brand, barcode or code" className="flex-1 min-w-0 outline-none bg-transparent !shadow-none" />
          </label>
          <div role="tablist" aria-label="Show" className="flex gap-1 p-1 bg-white rounded-full border border-line self-start">
            {([["all", "All"], ["low", "Low"], ["third", thirdLabel], ["off", "Off sale"]] as [Filter, string][]).map(([k, t]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`h-9 px-3.5 rounded-full text-[13px] font-bold whitespace-nowrap ${filter === k ? "bg-sidebar text-white" : "text-ink-2 hover:bg-sand"}`}>{t}</button>
            ))}
          </div>
          {loading ? (
            <div className="flex flex-col gap-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[68px] rounded-2xl bg-white/70 animate-pulse" />)}</div>
          ) : shown.length === 0 ? (
            <div className={card}><Empty title={tops.length ? "Nothing here" : "No products yet"} sub={tops.length ? "Try another filter or search." : "Add your first product. A barcode is made for it automatically."} /></div>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {shown.map((p, i) => {
                const kids = p.has_variants ? kidsOf(p.id).filter((k) => k.is_available) : [];
                const sizes = new Set(kids.map((k) => k.var_size)).size, cols = new Set(kids.map((k) => k.var_colour)).size;
                const sub = p.has_variants ? `${cols > 1 ? `${cols} colours × ` : ""}${sizes} size${sizes === 1 ? "" : "s"}` : p.serial_tracked ? "IMEI tracked" : p.batch_tracked ? `Batch & expiry${p.schedule ? " · Rx" : ""}` : p.allow_decimal ? `Loose · per ${p.unit}${p.short_code ? ` · code ${p.short_code}` : ""}` : p.brand || p.unit;
                const st = stockOf(p);
                const low = lowOf(p);
                const counted = p.track_stock || p.has_variants;
                return (
                  <li key={p.id} className="mc-rise" style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
                    <button type="button" onClick={() => open(p)} aria-current={sel === p.id ? "true" : undefined}
                      className={`mc-tap w-full flex items-center gap-3 rounded-2xl border p-2.5 text-left ${sel === p.id ? "bg-[#FFF4E8] border-[#FDBA74]" : "bg-white border-line hover:border-[#D6CCC0]"} ${p.is_available ? "" : "opacity-60"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.image_url ? <img src={p.image_url} alt="" className="size-11 rounded-xl object-cover" /> : <span className="size-11 rounded-xl bg-sand grid place-items-center text-xs font-extrabold text-ink-2">{initials(p.name)}</span>}
                      <span className="flex-1 min-w-0"><b className="block text-sm truncate">{p.name}</b><span className="block text-xs text-ink-2 truncate">{sub}</span></span>
                      <span className="text-right shrink-0">
                        <b className="block text-sm">{money(p.price)}{p.allow_decimal ? `/${p.unit}` : ""}</b>
                        {counted && <span className={`block text-xs font-bold ${low ? "text-[#B45309]" : "text-muted"}`}>{low && st > 0 ? `${fmtQty(st)} left` : st <= 0 ? "None left" : `${fmtQty(st)} ${p.has_variants ? "pieces" : p.unit === "nos" ? "" : p.unit}`}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <div className={`${draft ? "block" : "hidden lg:block"} lg:sticky lg:top-[calc(var(--topbar-h)+16px)]`}>
          {editor ?? <div className={`${card} p-8`}><Empty title="Pick a product" sub="Its price, barcode and stock show here. Or press Add product." /></div>}
        </div>
      </div>

      {importing && <ImportSheet restaurantId={restaurant.id} items={items} categories={categories} onDone={load} onClose={() => setImporting(false)} />}
      {scanCode && (
        <div role="dialog" aria-modal="true" aria-label="Scan the company barcode" className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center">
          <div className="w-full md:max-w-[480px]">
            <CameraScanner hint="Point at the barcode printed on the pack." onClose={() => setScanCode(false)} onCode={(c) => { set({ barcode: c, autoCode: false }); setScanCode(false); }} />
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ l, v, on, ph, money: isMoney }: { l: string; v: string; on: (v: string) => void; ph?: string; money?: boolean }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className={label}>{l}</span>
      <span className="relative">
        {isMoney && <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted text-sm" aria-hidden>₹</span>}
        <input inputMode={isMoney || ph?.match(/^\d+$/) ? "decimal" : undefined} value={v} placeholder={ph ?? (isMoney ? "0" : "")} onChange={(e) => on(isMoney ? e.target.value.replace(/[^\d.]/g, "") : e.target.value)} className={`${input} ${isMoney ? "pl-7" : ""}`} />
      </span>
    </label>
  );
}

function UnitField({ v, on, l, opts }: { v: string; on: (v: string) => void; l: string; opts: string[] }) {
  const all = Array.from(new Set([...opts, v].filter(Boolean)));
  return (
    <label className="flex flex-col gap-1">
      <span className={label}>{l}</span>
      <select value={v} onChange={(e) => on(e.target.value)} className="h-12 rounded-2xl border border-line px-3 text-sm bg-white">
        {all.map((u) => <option key={u} value={u}>{u === "nos" ? "piece (nos)" : u === "sqft" ? "sq.ft" : u}</option>)}
      </select>
    </label>
  );
}

function AddSizeColour({ onSize, onColour, runs, onRun }: { onSize: (s: string) => void; onColour: (n: string, hex: string) => void; runs: string[]; onRun: (r: string) => void }) {
  const [mode, setMode] = useState<"" | "size" | "colour">("");
  const [text, setText] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setMode(mode === "colour" ? "" : "colour")} className={`mc-tap h-10 px-4 rounded-full text-sm font-bold border ${mode === "colour" ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>+ Colour</button>
        <button type="button" onClick={() => setMode(mode === "size" ? "" : "size")} className={`mc-tap h-10 px-4 rounded-full text-sm font-bold border ${mode === "size" ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>+ Size</button>
      </div>
      {mode === "colour" && (
        <div className="flex flex-wrap gap-1.5 mc-rise">
          {COLOURS.map(([n, hex]) => (
            <button key={n} type="button" onClick={() => onColour(n, hex)} className="mc-tap h-9 pl-1.5 pr-3 rounded-full bg-white border border-line text-xs font-bold inline-flex items-center gap-1.5">
              <span className="size-6 rounded-full border border-black/10" style={{ background: hex }} />{n}
            </button>
          ))}
          <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); onColour(text, "#BDB3A6"); setText(""); }}>
            <input aria-label="Other colour" value={text} onChange={(e) => setText(e.target.value)} placeholder="Other colour" className="h-9 w-32 rounded-full border border-line px-3 text-xs" />
            <button className="h-9 px-3 rounded-full bg-sand text-xs font-bold">Add</button>
          </form>
        </div>
      )}
      {mode === "size" && (
        <div className="flex flex-wrap gap-1.5 mc-rise">
          {runs.map((r) => <button key={r} type="button" onClick={() => onRun(r)} className="mc-tap h-9 px-3 rounded-full bg-white border border-line text-xs font-bold">{r}: {SIZE_RUNS[r]!.join(" ")}</button>)}
          <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); onSize(text); setText(""); }}>
            <input aria-label="Other size" value={text} onChange={(e) => setText(e.target.value)} placeholder="Other size" className="h-9 w-28 rounded-full border border-line px-3 text-xs" />
            <button className="h-9 px-3 rounded-full bg-sand text-xs font-bold">Add</button>
          </form>
        </div>
      )}
    </div>
  );
}
