"use client";

import { useCallback, useEffect, useState } from "react";
import { ImagePlus, Pencil, Plus, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { canManage, useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import type { Category, MenuItem } from "@/lib/types";
import { VegMark } from "@/components/pos/MenuCard";

interface Draft {
  id?: string;
  name: string;
  description: string;
  price: string;
  category_id: string;
  is_veg: boolean;
  is_available: boolean;
  image_url: string | null;
}

const EMPTY: Draft = { name: "", description: "", price: "", category_id: "", is_veg: true, is_available: true, image_url: null };

export default function MenuPage() {
  const supabase = supabaseBrowser();
  const { restaurant, role } = useStaff();
  const editable = canManage(role);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [newCat, setNewCat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [c, m] = await Promise.all([
      supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
    ]);
    if (c.error || m.error) setError(errorText(c.error || m.error));
    setCategories((c.data ?? []) as Category[]);
    setItems(((m.data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) })));
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCat.trim()) return;
    const { error } = await supabase
      .from("categories")
      .insert({ restaurant_id: restaurant.id, name: newCat.trim(), sort: categories.length + 1 });
    if (error) return setError(errorText(error));
    setNewCat("");
    load();
  }

  async function deleteCategory(c: Category) {
    if (!window.confirm(`Delete category "${c.name}"? Its dishes stay, without a category.`)) return;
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
    setBusy(true);
    setError("");
    try {
      let image_url = draft.image_url;
      if (file) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
        const path = `${restaurant.id}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false });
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
      };
      const { error } = draft.id
        ? await supabase.from("menu_items").update(row).eq("id", draft.id)
        : await supabase.from("menu_items").insert({ ...row, sort: items.length + 1 });
      if (error) throw error;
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
    if (!window.confirm(`Delete "${item.name}"? Old bills keep its name and price.`)) return;
    const { error } = await supabase.from("menu_items").delete().eq("id", item.id);
    if (error) setError(errorText(error));
    load();
  }

  const groups = [
    ...categories.map((c) => ({ id: c.id, name: c.name, cat: c as Category | null })),
    { id: "", name: "No category", cat: null },
  ];

  return (
    <div className="p-4 md:p-6 flex flex-col gap-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Menu</h1>
        {editable && (
          <button
            onClick={() => {
              setDraft({ ...EMPTY, category_id: categories[0]?.id ?? "" });
              setFile(null);
            }}
            className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-brand text-white font-semibold"
          >
            <Plus size={18} /> Add dish
          </button>
        )}
      </div>
      <p className="text-sm text-muted -mt-3">Switch a dish off when it runs out. It disappears from POS and the guest QR menu.</p>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {editable && (
        <form onSubmit={addCategory} className="flex gap-2">
          <input
            aria-label="New category"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="New category, e.g. Desserts"
            className="flex-1 min-h-11 rounded-xl border border-line px-3 bg-white"
          />
          <button className="min-h-11 px-4 rounded-xl border border-ink font-semibold">Add category</button>
        </form>
      )}

      {groups.map((g) => {
        const list = items.filter((i) => (i.category_id ?? "") === g.id);
        if (!g.cat && list.length === 0) return null;
        return (
          <section key={g.id || "none"} className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{g.name} <span className="text-muted font-normal text-sm">({list.length})</span></h2>
              {editable && g.cat && (
                <button aria-label={`Delete category ${g.name}`} onClick={() => deleteCategory(g.cat!)} className="text-muted p-2">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <ul className="bg-white border border-line rounded-2xl divide-y divide-line">
              {list.length === 0 && <li className="p-4 text-sm text-muted">No dishes yet.</li>}
              {list.map((i) => (
                <li key={i.id} className="flex items-center gap-3 p-3">
                  <span className="size-12 rounded-xl bg-sand overflow-hidden shrink-0 grid place-items-center text-xs text-muted">
                    {i.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.image_url} alt="" className="size-full object-cover" />
                    ) : (
                      "No photo"
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 font-semibold text-sm"><VegMark veg={i.is_veg} /> {i.name}</span>
                    <span className="text-sm text-muted">{money(i.price)}</span>
                  </span>
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <span className="hidden sm:inline">{i.is_available ? "Available" : "Sold out"}</span>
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
                          });
                          setFile(null);
                        }}
                        className="size-10 grid place-items-center rounded-lg border border-line"
                      >
                        <Pencil size={16} />
                      </button>
                      <button aria-label={`Delete ${i.name}`} onClick={() => deleteItem(i)} className="size-10 grid place-items-center rounded-lg border border-line text-nonveg">
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Dish details">
          <form onSubmit={saveItem} className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col gap-3 max-h-[95vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.id ? "Edit dish" : "Add dish"}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-xl border border-line">
                <X size={20} />
              </button>
            </div>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Name
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Price (₹)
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
              Short description (shown to guests)
              <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={draft.is_veg} onChange={() => setDraft({ ...draft, is_veg: true })} className="size-5 accent-veg" /> Veg</label>
              <label className="flex items-center gap-2"><input type="radio" checked={!draft.is_veg} onChange={() => setDraft({ ...draft, is_veg: false })} className="size-5 accent-nonveg" /> Non-veg</label>
              <label className="flex items-center gap-2 ml-auto"><input type="checkbox" checked={draft.is_available} onChange={(e) => setDraft({ ...draft, is_available: e.target.checked })} className="size-5 accent-ok" /> Available</label>
            </div>
            <label className="flex items-center gap-3 min-h-14 rounded-xl border border-dashed border-line px-3 text-sm cursor-pointer">
              <ImagePlus size={20} className="text-muted" />
              <span className="flex-1 truncate">{file ? file.name : draft.image_url ? "Replace photo" : "Add a photo (optional)"}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {draft.image_url && !file && (
              <button type="button" onClick={() => setDraft({ ...draft, image_url: null })} className="self-start text-xs text-nonveg underline">
                Remove photo
              </button>
            )}
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : "Save dish"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
