"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { Sheet } from "@/components/Sheet";
import { SHOP_KINDS } from "@/lib/shopKinds";
import type { Category, MenuItem, Unit } from "@/lib/types";

const input = "min-h-11 rounded-2xl border border-line px-3 bg-white min-w-0";

/** Categories and units in one place: add, rename, reorder, delete. */
export function CatalogSetup({
  restaurantId,
  categories,
  units,
  items,
  shopKind,
  isShop,
  onChanged,
  onClose,
}: {
  restaurantId: string;
  categories: Category[];
  units: Unit[];
  items: MenuItem[];
  shopKind: string | null | undefined;
  isShop: boolean;
  onChanged: () => void;
  onClose: () => void;
}) {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const [tab, setTab] = useState<"cats" | "units" | "kind">("cats");
  const [name, setName] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [unit, setUnit] = useState<{ id?: string; code: string; name: string; dec: boolean } | null>(null);
  const [moveTo, setMoveTo] = useState<{ unit: Unit; to: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const countIn = (catId: string) => items.filter((i) => i.category_id === catId).length;
  const countUnit = (code: string) => items.filter((i) => (i.unit ?? "nos") === code).length;

  async function run(fn: () => PromiseLike<{ error: unknown }>, done?: string) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) {
      toast(errorText(error), "error");
      return false;
    }
    if (done) toast(done);
    onChanged();
    return true;
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return toast(`${n} is already there`, "error");
    const sort = Math.max(0, ...categories.map((c) => c.sort)) + 1;
    if (await run(() => supabase.from("categories").insert({ restaurant_id: restaurantId, name: n, sort }), `${n} added`)) setName("");
  }

  async function renameCategory() {
    if (!edit || !edit.name.trim()) return;
    if (await run(() => supabase.from("categories").update({ name: edit.name.trim() }).eq("id", edit.id))) setEdit(null);
  }

  async function moveCategory(i: number, dir: -1 | 1) {
    const a = categories[i];
    const b = categories[i + dir];
    if (!a || !b) return;
    await run(async () => {
      const r1 = await supabase.from("categories").update({ sort: b.sort === a.sort ? a.sort + dir : b.sort }).eq("id", a.id);
      if (r1.error) return r1;
      return supabase.from("categories").update({ sort: a.sort }).eq("id", b.id);
    });
  }

  async function deleteCategory(c: Category) {
    const n = countIn(c.id);
    if (!(await confirm({ title: `Delete "${c.name}"?`, body: n ? `${n} products stay, without a category.` : "It has no products.", confirmLabel: "Delete", danger: true }))) return;
    await run(() => supabase.from("categories").delete().eq("id", c.id), `${c.name} deleted`);
  }

  async function saveUnit(e: React.FormEvent) {
    e.preventDefault();
    if (!unit) return;
    const ok = await run(
      () => supabase.rpc("save_unit", { p_restaurant: restaurantId, p_id: unit.id ?? null, p_code: unit.code, p_name: unit.name, p_decimal: unit.dec }),
      unit.id ? "Unit saved" : `${unit.code} added`,
    );
    if (ok) setUnit(null);
  }

  async function deleteUnit(u: Unit) {
    if (countUnit(u.code) > 0) {
      setMoveTo({ unit: u, to: units.find((x) => x.code !== u.code)?.code ?? "nos" });
      return;
    }
    if (!(await confirm({ title: `Delete unit "${u.code}"?`, confirmLabel: "Delete", danger: true }))) return;
    await run(() => supabase.rpc("delete_unit", { p_restaurant: restaurantId, p_id: u.id }), `${u.code} deleted`);
  }

  async function moveAndDelete() {
    if (!moveTo) return;
    const ok = await run(async () => {
      const m = await supabase.rpc("move_unit", { p_restaurant: restaurantId, p_from: moveTo.unit.code, p_to: moveTo.to });
      if (m.error) return m;
      return supabase.rpc("delete_unit", { p_restaurant: restaurantId, p_id: moveTo.unit.id });
    }, `Products moved to ${moveTo.to}, ${moveTo.unit.code} deleted`);
    if (ok) setMoveTo(null);
  }

  async function applyKind(key: string) {
    setBusy(true);
    const { data, error } = await supabase.rpc("apply_shop_kind", { p_restaurant: restaurantId, p_kind: key });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const d = data as { categories: number };
    toast(d.categories ? `${d.categories} categories and the usual units added` : "Units updated. Your categories were already there.");
    onChanged();
    setTab("cats");
  }

  const tabs = [
    ["cats", `Categories · ${categories.length}`],
    ["units", `Units · ${units.length}`],
    ...(isShop ? [["kind", "Shop type"]] : []),
  ] as [typeof tab, string][];

  return (
    <Sheet title="Categories and units" onClose={onClose}>
      <div role="tablist" className="flex gap-1 p-1 bg-sand rounded-full">
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex-1 min-h-10 rounded-full text-sm font-bold ${tab === k ? "bg-ink text-white" : "text-ink-2"}`}>
            {l}
          </button>
        ))}
      </div>

      {tab === "cats" && (
        <>
          <form onSubmit={addCategory} className="flex gap-2">
            <input aria-label="New category" value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" className={`${input} flex-1`} />
            <button disabled={busy || !name.trim()} className="min-h-11 px-4 rounded-full bg-brand text-white font-bold flex items-center gap-1.5 disabled:opacity-50">
              <Plus size={16} aria-hidden /> Add
            </button>
          </form>
          {categories.length === 0 && <p className="text-sm text-muted">No categories yet.</p>}
          <ul className="flex flex-col divide-y divide-sand">
            {categories.map((c, i) => (
              <li key={c.id} className="flex items-center gap-2 py-2">
                {edit?.id === c.id ? (
                  <>
                    <input autoFocus aria-label="Category name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && renameCategory()} className={`${input} flex-1`} />
                    <button aria-label="Save name" onClick={renameCategory} className="size-10 grid place-items-center rounded-full bg-ok text-white"><Check size={16} /></button>
                    <button aria-label="Cancel" onClick={() => setEdit(null)} className="size-10 grid place-items-center rounded-full bg-sand"><X size={16} /></button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{c.name}</span>
                      <span className="block text-xs text-muted">{countIn(c.id)} products</span>
                    </span>
                    <button aria-label={`Move ${c.name} up`} disabled={i === 0 || busy} onClick={() => moveCategory(i, -1)} className="size-9 grid place-items-center rounded-full bg-sand disabled:opacity-30"><ArrowUp size={15} /></button>
                    <button aria-label={`Move ${c.name} down`} disabled={i === categories.length - 1 || busy} onClick={() => moveCategory(i, 1)} className="size-9 grid place-items-center rounded-full bg-sand disabled:opacity-30"><ArrowDown size={15} /></button>
                    <button aria-label={`Rename ${c.name}`} onClick={() => setEdit({ id: c.id, name: c.name })} className="size-9 grid place-items-center rounded-full bg-sand"><Pencil size={15} /></button>
                    <button aria-label={`Delete ${c.name}`} onClick={() => deleteCategory(c)} className="size-9 grid place-items-center rounded-full bg-sand text-nonveg"><Trash2 size={15} /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === "units" && (
        <>
          {moveTo ? (
            <div className="rounded-[20px] bg-sand p-4 flex flex-col gap-3">
              <p className="text-sm">
                <strong>{countUnit(moveTo.unit.code)} products</strong> are sold per <strong>{moveTo.unit.code}</strong>. Move them to another unit, then {moveTo.unit.code} is deleted.
              </p>
              <select aria-label="Move to unit" value={moveTo.to} onChange={(e) => setMoveTo({ ...moveTo, to: e.target.value })} className={input}>
                {units.filter((u) => u.code !== moveTo.unit.code).map((u) => <option key={u.id} value={u.code}>{u.code}{u.name ? ` · ${u.name}` : ""}</option>)}
              </select>
              <div className="flex gap-2">
                <button onClick={() => setMoveTo(null)} className="flex-1 min-h-11 rounded-full bg-white font-bold">Cancel</button>
                <button disabled={busy} onClick={moveAndDelete} className="flex-1 min-h-11 rounded-full bg-nonveg text-white font-bold">Move and delete</button>
              </div>
            </div>
          ) : unit ? (
            <form onSubmit={saveUnit} className="rounded-[20px] bg-sand p-4 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Short name (on bill)
                  <input autoFocus value={unit.code} maxLength={12} placeholder="kg, bag, box" onChange={(e) => setUnit({ ...unit, code: e.target.value.toLowerCase().replace(/\s/g, "") })} className={`${input} font-normal`} />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Full name
                  <input value={unit.name} placeholder="Kilogram" onChange={(e) => setUnit({ ...unit, name: e.target.value })} className={`${input} font-normal`} />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={unit.dec} onChange={(e) => setUnit({ ...unit, dec: e.target.checked })} className="size-5 accent-brand" />
                Can sell part of it (2.5, 0.75…)
              </label>
              {unit.id && <p className="text-xs text-muted">Changing it updates every product that uses this unit.</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => setUnit(null)} className="flex-1 min-h-11 rounded-full bg-white font-bold">Cancel</button>
                <button disabled={busy || !unit.code} className="flex-1 min-h-11 rounded-full bg-brand text-white font-bold disabled:opacity-50">Save unit</button>
              </div>
            </form>
          ) : (
            <button onClick={() => setUnit({ code: "", name: "", dec: false })} className="min-h-11 rounded-full bg-brand text-white font-bold flex items-center justify-center gap-1.5">
              <Plus size={16} aria-hidden /> New unit
            </button>
          )}
          <ul className="flex flex-col divide-y divide-sand">
            {units.map((u) => (
              <li key={u.id} className="flex items-center gap-2 py-2">
                <span className="min-w-14 h-9 px-3 rounded-full bg-sand grid place-items-center text-sm font-bold">{u.code}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{u.name || u.code}</span>
                  <span className="block text-xs text-muted">{countUnit(u.code)} products{u.allow_decimal ? " · parts allowed" : ""}</span>
                </span>
                <button aria-label={`Edit ${u.code}`} onClick={() => setUnit({ id: u.id, code: u.code, name: u.name, dec: u.allow_decimal })} className="size-9 grid place-items-center rounded-full bg-sand"><Pencil size={15} /></button>
                <button aria-label={`Delete ${u.code}`} onClick={() => deleteUnit(u)} className="size-9 grid place-items-center rounded-full bg-sand text-nonveg"><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === "kind" && (
        <>
          <p className="text-sm text-muted">Pick what you sell. Its usual categories and units are added. Nothing you already have is removed.</p>
          <ul className="flex flex-col gap-2">
            {SHOP_KINDS.map((k) => (
              <li key={k.key}>
                <button disabled={busy} onClick={() => applyKind(k.key)} className={`w-full text-left rounded-[20px] p-3.5 flex items-center gap-3 ${shopKind === k.key ? "bg-brand-soft ring-2 ring-[var(--color-bright)]" : "bg-sand"}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold">{k.label}</span>
                    <span className="block text-xs text-muted">{k.hint}</span>
                  </span>
                  {shopKind === k.key && <Check size={18} aria-label="Current" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
