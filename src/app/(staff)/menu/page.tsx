"use client";

import { useCallback, useEffect, useState } from "react";
import { loc, TAX_CATEGORIES } from "@/lib/locale";
import { FileUp, ImagePlus, Layers, Pencil, Plus, Search, Store, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import type { Category, MenuItem, TaxCategory, Unit } from "@/lib/types";
import { CatalogSetup } from "@/components/catalog/CatalogSetup";
import { ImportSheet } from "@/components/catalog/ImportSheet";
import { ShopProducts } from "@/components/shop/ShopProducts";
import { DECIMAL_UNITS } from "@/lib/shopKinds";
import { VegMark } from "@/components/pos/MenuCard";
import { UNITS, termsOf } from "@/lib/business";
import { IMAGE_ACCEPT, imageExt, imageProblem } from "@/lib/upload";

interface Draft {
  id?: string;
  name: string;
  description: string;
  price: string;
  category_id: string;
  is_veg: boolean;
  is_available: boolean;
  image_url: string | null;
  unit: string;
  allow_decimal: boolean;
  tax_rate: string; // "" = use the default GST rate from Settings
  hsn: string;
  track_stock: boolean;
  opening: string; // stock to start with, new items only
  reorder: string;
  cost: string;
  barcode: string;
  wholesale: string;
  contractor: string;
  duration: string; // minutes, salons
  tax_category: TaxCategory;
}

const EMPTY: Draft = {
  name: "", description: "", price: "", category_id: "", is_veg: true, is_available: true, image_url: null,
  unit: "nos", allow_decimal: false, tax_rate: "", hsn: "",
  track_stock: false, opening: "", reorder: "", cost: "", barcode: "", wholesale: "", contractor: "", duration: "", tax_category: "standard",
};
const GST_SLABS = ["0", "5", "12", "18", "28"];

export default function MenuPage() {
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail" && !(typeof window !== "undefined" && window.location.search.includes("classic=1"))) return <ShopProducts />;
  return <CatalogPage />;
}

function CatalogPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can, settings } = useStaff();
  const uae = restaurant.country === "AE";
  const { toast, confirm } = useNotify();
  const terms = termsOf(restaurant.business_type);
  const item = terms.item.toLowerCase();
  const isRestaurant = restaurant.business_type === "restaurant";
  const editable = can("menu");
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [setup, setSetup] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [shopKind, setShopKind] = useState<string | null | undefined>(settings.shop_kind);
  const isShop = restaurant.business_type === "retail";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [c, m, u, k] = await Promise.all([
      supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("units").select("*").eq("restaurant_id", restaurant.id).order("sort").order("code"),
      supabase.from("restaurant_settings").select("shop_kind").eq("restaurant_id", restaurant.id).single(),
    ]);
    if (c.error || m.error) setError(errorText(c.error || m.error));
    setUnits((u.data ?? []) as Unit[]);
    if (!k.error) setShopKind((k.data as { shop_kind: string | null }).shop_kind);
    setCategories((c.data ?? []) as Category[]);
    setItems(((m.data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) })));
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function deleteCategory(c: Category) {
    if (!(await confirm({ title: `Delete category "${c.name}"?`, body: `Its ${terms.items.toLowerCase()} stay, without a category.`, confirmLabel: "Delete", danger: true }))) return;
    const { error } = await supabase.from("categories").delete().eq("id", c.id);
    if (error) setError(errorText(error));
    load();
  }

  async function toggleAvailable(item: MenuItem) {
    setItems((is) => is.map((i) => (i.id === item.id ? { ...i, is_available: !i.is_available } : i)));
    const { error } = await supabase.from("menu_items").update({ is_available: !item.is_available }).eq("id", item.id);
    if (error) {
      setError(errorText(error));
      load();
    }
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const price = Number(draft.price);
    if (!draft.name.trim() || !Number.isFinite(price) || price < 0) {
      setError("Enter a name and a valid price.");
      return;
    }
    const taxRate = draft.tax_rate === "" ? null : Number(draft.tax_rate);
    if (taxRate !== null && (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 40)) {
      setError(`${loc().taxName} must be between 0 and 40%.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      let image_url = draft.image_url;
      if (file) {
        const bad = imageProblem(file);
        if (bad) throw new Error(bad);
        const ext = imageExt(file);
        const path = `${restaurant.id}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false, contentType: file.type });
        if (upErr) throw upErr;
        image_url = supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
      }
      const row = {
        restaurant_id: restaurant.id,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        price,
        category_id: draft.category_id || null,
        is_veg: draft.is_veg,
        is_available: draft.is_available,
        image_url,
        unit: draft.unit.trim() || "nos",
        allow_decimal: draft.allow_decimal,
        tax_rate: uae ? (draft.tax_category === "standard" ? taxRate : 0) : taxRate,
        tax_category: uae ? draft.tax_category : "standard",
        hsn: draft.hsn.trim() || null,
        track_stock: draft.track_stock,
        reorder_level: draft.reorder === "" ? null : Number(draft.reorder),
        cost_price: draft.cost === "" ? null : Number(draft.cost),
        barcode: draft.barcode.trim() || null,
        wholesale_price: draft.wholesale === "" ? null : Number(draft.wholesale),
        contractor_price: draft.contractor === "" ? null : Number(draft.contractor),
        ...(settings.modules.appointments ? { duration_min: draft.duration === "" ? null : Math.min(600, Math.max(5, Math.round(Number(draft.duration)))) } : {}),
      };
      const { data: saved, error } = draft.id
        ? await supabase.from("menu_items").update(row).eq("id", draft.id).select("id").single()
        : await supabase.from("menu_items").insert({ ...row, sort: items.length + 1 }).select("id").single();
      if (error) throw error;
      // Opening stock goes through the stock log so it shows in history.
      const opening = Number(draft.opening);
      if (!draft.id && draft.track_stock && opening > 0) {
        const { error: sErr } = await supabase.rpc("adjust_stock", { p_item: (saved as { id: string }).id, p_change: opening, p_kind: "opening", p_note: "Opening stock" });
        if (sErr) toast(`Saved, but opening stock failed: ${errorText(sErr)}`, "error");
      }
      toast(draft.id ? `${draft.name.trim()} saved` : `${draft.name.trim()} added`);
      setDraft(null);
      setFile(null);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(item: MenuItem) {
    if (!(await confirm({ title: `Delete "${item.name}"?`, body: "Old bills keep its name and price.", confirmLabel: "Delete", danger: true }))) return;
    const { error } = await supabase.from("menu_items").delete().eq("id", item.id);
    if (error) setError(errorText(error));
    load();
  }

  const q = search.trim().toLowerCase();
  const groups = [
    ...categories.map((c) => ({ id: c.id, name: c.name, cat: c as Category | null })),
    { id: "", name: "No category", cat: null },
  ].filter((g) => catFilter === "all" || g.id === catFilter);
  const matches = (i: MenuItem) => !q || i.name.toLowerCase().includes(q) || (i.barcode ?? "").includes(q) || (i.hsn ?? "").includes(q);
  const unitCodes = Array.from(new Set([...units.map((u) => u.code), ...UNITS.filter(() => units.length === 0)]));

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      <div className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">{terms.catalog}</h1>
          <p className="text-sm text-ink-2 mt-1">{items.length} {terms.items.toLowerCase()} · {categories.length} categories · {units.length} units</p>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
          <button onClick={() => setSetup(true)} className="flex items-center gap-2 h-[46px] px-4 rounded-2xl bg-white border border-line font-bold text-sm mc-tap">
            <Layers size={17} aria-hidden /> Categories &amp; units
          </button>
          {!isRestaurant && (
            <button onClick={() => setImporting(true)} className="flex items-center gap-2 h-[46px] px-4 rounded-2xl bg-white border border-line font-bold text-sm mc-tap">
              <FileUp size={17} aria-hidden /> Import
            </button>
          )}
          <button
            onClick={() => {
              setDraft({ ...EMPTY, category_id: categories[0]?.id ?? "" });
              setFile(null);
            }}
            className="flex items-center gap-2 h-[46px] px-[18px] rounded-2xl bg-brand text-white font-bold text-sm mc-tap"
          >
            <Plus size={18} /> Add {item}
          </button>
          </div>
        )}
      </div>
      <p className="text-sm text-muted -mt-3">{`Switch a ${item} off when it runs out or is unavailable. It disappears from billing${isRestaurant ? " and the guest QR menu" : ""}.`}</p>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {editable && isShop && !shopKind && (
        <button onClick={() => setSetup(true)} className="bg-white rounded-[24px] p-5 flex items-center gap-4 text-left">
          <span className="size-12 rounded-full bg-bright text-on-bright grid place-items-center shrink-0"><Store size={22} aria-hidden /></span>
          <span className="flex-1 min-w-0">
            <span className="block font-bold">What kind of shop is this?</span>
            <span className="block text-sm text-muted">Grocery, hardware, medical, fashion… Pick one to get its usual categories and units ready.</span>
          </span>
          <span className="min-h-10 px-4 rounded-full bg-ink text-white font-bold text-sm grid place-items-center shrink-0">Choose</span>
        </button>
      )}

      <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 h-12 md:max-w-md">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search {terms.items.toLowerCase()}</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isRestaurant ? "Search dishes" : "Search name, barcode or HSN"} className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
      </label>

      {categories.length > 1 && (
        <div className="flex flex-wrap gap-1.5 -mt-1">
          {[{ id: "all", name: "All" }, ...categories, ...(items.some((i) => !i.category_id) ? [{ id: "", name: "No category" }] : [])].map((c) => (
            <button key={c.id || "none"} onClick={() => setCatFilter(c.id)} className={`px-3.5 h-10 rounded-full border text-[13px] font-bold transition-colors ${catFilter === c.id ? "bg-sidebar text-white border-sidebar" : "bg-white text-ink border-[#EAE2D7]"}`}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {groups.map((g) => {
        const list = items.filter((i) => (i.category_id ?? "") === g.id && matches(i));
        if ((!g.cat || q) && list.length === 0) return null;
        return (
          <section key={g.id || "none"} className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl">{g.name} <span className="text-muted font-sans font-semibold text-sm">{list.length}</span></h2>
              {editable && g.cat && (
                <button aria-label={`Delete category ${g.name}`} onClick={() => deleteCategory(g.cat!)} className="text-muted p-2">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {list.length === 0 && <li className="p-4 text-sm text-muted bg-white border border-line rounded-[20px]">{`No ${terms.items.toLowerCase()} yet.`}</li>}
              {list.map((i) => (
                <li key={i.id} className={`mc-rise mc-lift bg-white border border-line rounded-[20px] flex items-center gap-3 p-3 ${i.is_available ? "" : "opacity-60"}`}>
                  <span className="size-14 rounded-2xl bg-[#fff4e8] text-brand overflow-hidden shrink-0 grid place-items-center text-sm font-extrabold">
                    {i.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.image_url} alt="" className="size-full object-cover" />
                    ) : (
                      i.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 font-bold text-sm">{isRestaurant && <VegMark veg={i.is_veg} />} <span className="truncate">{i.name}</span></span>
                    <span className="block font-extrabold text-[15px]">{money(i.price)}</span>
                    <span className="block text-xs text-muted truncate">
                      {[
                        i.duration_min ? `${i.duration_min} min` : "",
                        i.unit && !["nos", "plate", "service"].includes(i.unit) ? `per ${i.unit}` : "",
                        i.tax_category && i.tax_category !== "standard" ? TAX_CATEGORIES.find((t) => t.key === i.tax_category)?.label ?? "" : `${loc().taxName} ${i.tax_rate ?? settings.gst_rate}%`,
                        i.hsn ? `${loc().code === "AE" ? "Code" : "HSN"} ${i.hsn}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <span className="sr-only">{i.is_available ? "Available" : "Sold out"}</span>
                    <button
                      role="switch"
                      aria-checked={i.is_available}
                      aria-label={`${i.name} available`}
                      disabled={!editable}
                      onClick={() => toggleAvailable(i)}
                      className={`w-12 h-7 rounded-full p-0.5 flex ${i.is_available ? "bg-ok justify-end" : "bg-[#A8A39A] justify-start"}`}
                    >
                      <span className="size-6 rounded-full bg-white block" />
                    </button>
                  </label>
                  {editable && (
                    <>
                      <button
                        aria-label={`Edit ${i.name}`}
                        onClick={() => {
                          setDraft({
                            id: i.id,
                            name: i.name,
                            description: i.description ?? "",
                            price: String(i.price),
                            category_id: i.category_id ?? "",
                            is_veg: i.is_veg,
                            is_available: i.is_available,
                            image_url: i.image_url,
                            unit: i.unit ?? "nos",
                            allow_decimal: i.allow_decimal,
                            tax_rate: i.tax_rate === null || i.tax_rate === undefined ? "" : String(Number(i.tax_rate)),
                            hsn: i.hsn ?? "",
                            tax_category: i.tax_category ?? "standard",
                            track_stock: i.track_stock,
                            opening: "",
                            reorder: i.reorder_level === null || i.reorder_level === undefined ? "" : String(Number(i.reorder_level)),
                            cost: i.cost_price === null || i.cost_price === undefined ? "" : String(Number(i.cost_price)),
                            barcode: i.barcode ?? "",
                            wholesale: i.wholesale_price === null || i.wholesale_price === undefined ? "" : String(Number(i.wholesale_price)),
                            contractor: i.contractor_price === null || i.contractor_price === undefined ? "" : String(Number(i.contractor_price)),
                            duration: i.duration_min ? String(i.duration_min) : "",
                          });
                          setFile(null);
                        }}
                        className="size-9 grid place-items-center rounded-xl bg-track mc-tap"
                      >
                        <Pencil size={15} />
                      </button>
                      <button aria-label={`Delete ${i.name}`} onClick={() => deleteItem(i)} className="size-9 grid place-items-center rounded-xl bg-track text-nonveg mc-tap">
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {setup && (
        <CatalogSetup restaurantId={restaurant.id} categories={categories} units={units} items={items} shopKind={shopKind} isShop={isShop} onChanged={load} onClose={() => setSetup(false)} />
      )}
      {importing && <ImportSheet restaurantId={restaurant.id} items={items} categories={categories} onDone={load} onClose={() => setImporting(false)} />}

      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label={`${terms.item} details`}>
          <form onSubmit={saveItem} className="bg-white w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 flex flex-col gap-3 max-h-[95vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.id ? `Edit ${item}` : `Add ${item}`}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-full border border-line">
                <X size={20} />
              </button>
            </div>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Name
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Price ({loc().currency})
                <input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Category
                <select value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })} className="min-h-11 rounded-xl border border-line px-2 font-normal bg-white">
                  <option value="">None</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              {isRestaurant ? "Short description (shown to guests)" : "Short description"}
              <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Sold per (unit)
                <input
                  list="units"
                  value={draft.unit}
                  onChange={(e) => {
                    const code = e.target.value.toLowerCase().replace(/\s/g, "");
                    const known = units.find((u) => u.code === code);
                    setDraft({ ...draft, unit: code, allow_decimal: known ? known.allow_decimal : DECIMAL_UNITS.includes(code) ? true : draft.allow_decimal });
                  }}
                  className="min-h-11 rounded-xl border border-line px-3 font-normal"
                />
                <datalist id="units">{unitCodes.map((u) => <option key={u} value={u} />)}</datalist>
              </label>
              <label className="flex items-center gap-2 text-sm self-end min-h-11">
                <input type="checkbox" checked={draft.allow_decimal} onChange={(e) => setDraft({ ...draft, allow_decimal: e.target.checked })} className="size-5 accent-brand" />
                Allow 2.5, 0.75…
              </label>
              {uae ? (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                VAT
                <select value={draft.tax_category} onChange={(e) => setDraft({ ...draft, tax_category: e.target.value as TaxCategory, tax_rate: "" })} className="min-h-11 rounded-xl border border-line px-2 font-normal bg-white">
                  {TAX_CATEGORIES.map((t) => <option key={t.key} value={t.key}>{t.key === "standard" ? `Standard ${settings.gst_rate}%` : t.label}</option>)}
                </select>
                <span className="text-xs font-normal text-muted">{TAX_CATEGORIES.find((t) => t.key === draft.tax_category)?.hint}</span>
              </label>
              ) : (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                GST %
                <select value={draft.tax_rate} onChange={(e) => setDraft({ ...draft, tax_rate: e.target.value })} className="min-h-11 rounded-xl border border-line px-2 font-normal bg-white">
                  <option value="">Default ({settings.gst_rate}%)</option>
                  {GST_SLABS.map((r) => <option key={r} value={r}>{r}%</option>)}
                  {draft.tax_rate !== "" && !GST_SLABS.includes(draft.tax_rate) && <option value={draft.tax_rate}>{draft.tax_rate}%</option>}
                </select>
              </label>
              )}
              <label className="flex flex-col gap-1 text-sm font-semibold">
                {uae ? "Item code (optional)" : isRestaurant ? "HSN / SAC (optional)" : "HSN / SAC"}
                <input value={draft.hsn} onChange={(e) => setDraft({ ...draft, hsn: uae ? e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 20) : e.target.value.replace(/[^0-9]/g, "").slice(0, 8) })} inputMode={uae ? "text" : "numeric"} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
            </div>
            {settings.modules.appointments && (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Time it takes (minutes)
                <input inputMode="numeric" value={draft.duration} placeholder="e.g. 45. Leave empty for products" onChange={(e) => setDraft({ ...draft, duration: e.target.value.replace(/\D/g, "").slice(0, 3) })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
                <span className="text-xs font-normal text-muted">Services with a time can be booked on the calendar and online.</span>
              </label>
            )}
            {!isRestaurant && restaurant.business_type !== "salon" && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Wholesale price ({loc().currency})
                  <input inputMode="decimal" value={draft.wholesale} placeholder="Same as price" onChange={(e) => setDraft({ ...draft, wholesale: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Contractor price ({loc().currency})
                  <input inputMode="decimal" value={draft.contractor} placeholder="Same as price" onChange={(e) => setDraft({ ...draft, contractor: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
                </label>
              </div>
            )}
            <section className="rounded-2xl bg-sand p-3 flex flex-col gap-3">
              <label className="flex items-center gap-3 text-sm font-semibold">
                <input type="checkbox" checked={draft.track_stock} onChange={(e) => setDraft({ ...draft, track_stock: e.target.checked })} className="size-5 accent-brand" />
                Track stock for this {item}
              </label>
              {draft.track_stock && (
                <div className="grid grid-cols-2 gap-3">
                  {!draft.id && (
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Opening stock ({draft.unit || "nos"})
                      <input inputMode="decimal" value={draft.opening} onChange={(e) => setDraft({ ...draft, opening: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white" />
                    </label>
                  )}
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Reorder at
                    <input inputMode="decimal" value={draft.reorder} onChange={(e) => setDraft({ ...draft, reorder: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white" />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Cost price ({loc().currency})
                    <input inputMode="decimal" value={draft.cost} onChange={(e) => setDraft({ ...draft, cost: e.target.value.replace(/[^0-9.]/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white" />
                  </label>
                </div>
              )}
              {!isRestaurant && (
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Barcode (scan or type)
                  <input value={draft.barcode} onChange={(e) => setDraft({ ...draft, barcode: e.target.value.trim() })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white" />
                </label>
              )}
              {draft.id && draft.track_stock && <p className="text-xs text-muted">Change the stock count from the Stock page so it is recorded.</p>}
            </section>
            <div className="flex gap-4 text-sm">
              {isRestaurant && (
                <>
                  <label className="flex items-center gap-2"><input type="radio" checked={draft.is_veg} onChange={() => setDraft({ ...draft, is_veg: true })} className="size-5 accent-veg" /> Veg</label>
                  <label className="flex items-center gap-2"><input type="radio" checked={!draft.is_veg} onChange={() => setDraft({ ...draft, is_veg: false })} className="size-5 accent-nonveg" /> Non-veg</label>
                </>
              )}
              <label className="flex items-center gap-2 ml-auto"><input type="checkbox" checked={draft.is_available} onChange={(e) => setDraft({ ...draft, is_available: e.target.checked })} className="size-5 accent-ok" /> Available</label>
            </div>
            <label className="flex items-center gap-3 min-h-14 rounded-xl border border-dashed border-line px-3 text-sm cursor-pointer">
              <ImagePlus size={20} className="text-muted" />
              <span className="flex-1 truncate">{file ? file.name : draft.image_url ? "Replace photo" : "Add a photo (optional)"}</span>
              <input type="file" accept={IMAGE_ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {draft.image_url && !file && (
              <button type="button" onClick={() => setDraft({ ...draft, image_url: null })} className="self-start text-xs text-nonveg underline">
                Remove photo
              </button>
            )}
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : `Save ${item}`}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
