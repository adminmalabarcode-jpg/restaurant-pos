"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, History, Package, Search, Truck, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import type { Category, MenuItem } from "@/lib/types";
import { stockLevel, type StockLevel } from "@/lib/stock";

type Level = StockLevel;
interface Move {
  id: string;
  qty_change: number;
  kind: string;
  note: string | null;
  created_at: string;
}

const KIND_LABEL: Record<string, string> = {
  opening: "Opening stock",
  sale: "Sold",
  purchase: "Purchase",
  adjust: "Adjustment",
  return: "Customer return",
  purchase_return: "Returned to supplier",
};

const PILL: Record<Level, [string, string]> = {
  ok: ["In stock", "bg-[#E7F6EC] text-[#16743A]"],
  low: ["Low", "bg-[#FFF4DE] text-[#9A5B00]"],
  out: ["Out", "bg-[#FDECEC] text-[#B42318]"],
  untracked: ["Not tracked", "bg-track text-muted"],
};

export default function StockPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const editable = can("stock");
  const [items, setItems] = useState<MenuItem[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [filter, setFilter] = useState<"all" | "low" | "untracked" | string>("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<MenuItem | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("name"),
      supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
    ]);
    if (m.error) toast(errorText(m.error), "error");
    setItems(
      ((m.data ?? []) as MenuItem[]).map((i) => ({
        ...i,
        price: Number(i.price),
        stock_qty: Number(i.stock_qty),
        cost_price: i.cost_price === null ? null : Number(i.cost_price),
        reorder_level: i.reorder_level === null ? null : Number(i.reorder_level),
      })),
    );
    setCats((c.data ?? []) as Category[]);
    setLoading(false);
  }, [supabase, restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const tracked = items.filter((i) => i.track_stock);
  const value = tracked.reduce((s, i) => s + Math.max(0, i.stock_qty) * (i.cost_price ?? 0), 0);
  const lowCount = tracked.filter((i) => stockLevel(i) !== "ok").length;

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((i) => {
        if (q && !i.name.toLowerCase().includes(q) && !(i.barcode ?? "").includes(q)) return false;
        const lv = stockLevel(i);
        if (filter === "low") return lv === "low" || lv === "out";
        if (filter === "untracked") return lv === "untracked";
        if (filter !== "all") return i.category_id === filter;
        return true;
      })
      .sort((a, b) => {
        const rank = { out: 0, low: 1, ok: 2, untracked: 3 } as const;
        return rank[stockLevel(a)] - rank[stockLevel(b)] || a.name.localeCompare(b.name);
      });
  }, [items, filter, search]);

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Stock</h1>
          <p className="text-sm text-muted">{tracked.length} items tracked of {items.length}</p>
        </div>
        {editable && (
          <Link href="/purchases/new" className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold shadow-[0_8px_20px_rgba(0,0,0,0.15)]">
            <Truck size={18} aria-hidden /> New purchase
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl bg-sidebar text-sidebar-fg p-4 relative overflow-hidden">
          <div className="text-xs font-semibold opacity-70">Stock value at cost</div>
          <div className="text-2xl md:text-3xl font-extrabold tracking-tight">{money(value)}</div>
          <div className="text-xs opacity-70 mt-1">Items without a cost price count as 0</div>
        </div>
        <button
          onClick={() => setFilter("low")}
          className={`rounded-3xl p-4 text-left ${lowCount ? "bg-[#FFF4DE] text-[#5C3D06]" : "bg-white border border-line"}`}
        >
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <AlertTriangle size={14} aria-hidden /> Low or out
          </div>
          <div className="text-2xl md:text-3xl font-extrabold tracking-tight">{lowCount}</div>
          <div className="text-xs opacity-80 mt-1">{lowCount ? "Tap to see them" : "Nothing to reorder"}</div>
        </button>
      </div>

      <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 min-h-12">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search stock</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or barcode" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
      </label>

      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1">
        {[
          { id: "all", name: "All" },
          { id: "low", name: `Low or out · ${lowCount}` },
          { id: "untracked", name: "Not tracked" },
          ...cats,
        ].map((c) => (
          <button
            key={c.id}
            onClick={() => setFilter(c.id)}
            className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-bold ${filter === c.id ? "bg-ink text-white" : "bg-white border border-line text-ink"}`}
          >
            {c.name}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="text-muted text-center py-10">Nothing here.</p>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {shown.map((i) => {
            const lv = stockLevel(i);
            return (
              <li key={i.id}>
                <button onClick={() => setOpen(i)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-sand/60">
                  <span className="size-10 rounded-xl bg-track text-muted grid place-items-center shrink-0">
                    <Package size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{i.name}</span>
                    <span className="block text-xs text-muted truncate">
                      {i.reorder_level !== null ? `Reorder at ${fmtQty(i.reorder_level)} ${i.unit}` : "No reorder level"}
                      {i.cost_price !== null ? ` · cost ${money(i.cost_price)}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    {i.track_stock && <span className="font-bold">{fmtQty(i.stock_qty)} {i.unit}</span>}
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${PILL[lv][1]}`}>{PILL[lv][0]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && <ItemSheet item={open} editable={editable} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

function ItemSheet({ item, editable, onClose, onChanged }: { item: MenuItem; editable: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [moves, setMoves] = useState<Move[]>([]);
  const [mode, setMode] = useState<"count" | "add" | "remove">("count");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [reorder, setReorder] = useState(item.reorder_level === null ? "" : fmtQty(item.reorder_level));
  const [cost, setCost] = useState(item.cost_price === null ? "" : String(item.cost_price));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("stock_moves")
      .select("id, qty_change, kind, note, created_at")
      .eq("item_id", item.id)
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data }: { data: Move[] | null }) => setMoves((data ?? []).map((m) => ({ ...m, qty_change: Number(m.qty_change) }))));
  }, [supabase, item.id]);

  async function saveCount() {
    const n = Number(qty);
    if (qty === "" || !Number.isFinite(n) || n < 0) return toast("Enter a quantity.", "error");
    const change = mode === "count" ? n - (item.track_stock ? item.stock_qty : 0) : mode === "add" ? n : -n;
    if (change === 0) return toast("No change to save.", "info");
    setBusy(true);
    const kind = !item.track_stock && mode === "count" ? "opening" : "adjust";
    const { error } = await supabase.rpc("adjust_stock", {
      p_item: item.id,
      p_change: Math.round(change * 1000) / 1000,
      p_kind: kind,
      p_note: note || (mode === "count" ? "Stock count" : mode === "add" ? "Added" : "Removed"),
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${item.name}: stock updated`);
    await onChanged();
    onClose();
  }

  async function saveLevels() {
    const r = reorder === "" ? null : Number(reorder);
    const c = cost === "" ? null : Number(cost);
    if ((r !== null && (!Number.isFinite(r) || r < 0)) || (c !== null && (!Number.isFinite(c) || c < 0))) return toast("Enter valid numbers.", "error");
    setBusy(true);
    const { error } = await supabase.from("menu_items").update({ reorder_level: r, cost_price: c, track_stock: true }).eq("id", item.id);
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Saved");
    await onChanged();
  }

  const lv = stockLevel(item);
  return (
    <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label={`${item.name} stock`}>
      <div className="bg-white w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4 max-h-[92vh] overflow-auto">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 className="font-display text-xl font-bold">{item.name}</h2>
            <div className="text-sm text-muted">
              {item.track_stock ? `${fmtQty(item.stock_qty)} ${item.unit} in stock` : "Stock not tracked yet"} · <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${PILL[lv][1]}`}>{PILL[lv][0]}</span>
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="size-11 grid place-items-center rounded-2xl bg-track">
            <X size={20} />
          </button>
        </div>

        {editable && (
          <section className="flex flex-col gap-3">
            <div className="flex gap-1 p-1 rounded-2xl bg-track" role="tablist">
              {(
                [
                  ["count", "Set count"],
                  ["add", "Add"],
                  ["remove", "Remove"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${mode === k ? "bg-white shadow-sm" : "text-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <label className="flex-1 flex flex-col gap-1 text-sm font-semibold">
                {mode === "count" ? `Counted (${item.unit})` : `Quantity (${item.unit})`}
                <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-12 rounded-xl border border-line px-3 font-normal text-lg" />
              </label>
              <label className="flex-1 flex flex-col gap-1 text-sm font-semibold">
                Reason
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "remove" ? "Damaged, used…" : "Optional"} className="min-h-12 rounded-xl border border-line px-3 font-normal" />
              </label>
            </div>
            <button disabled={busy} onClick={saveCount} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : "Save stock"}
            </button>
          </section>
        )}

        {editable && (
          <section className="grid grid-cols-2 gap-2 items-end">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Reorder at ({item.unit})
              <input inputMode="decimal" value={reorder} onChange={(e) => setReorder(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Cost price ({loc().currency})
              <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>
            <button disabled={busy} onClick={saveLevels} className="col-span-2 min-h-11 rounded-2xl bg-track font-bold disabled:opacity-60">
              Save reorder level and cost
            </button>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-bold tracking-wider text-muted uppercase flex items-center gap-1.5">
            <History size={14} aria-hidden /> Recent changes
          </h3>
          {moves.length === 0 ? (
            <p className="text-sm text-muted">No changes yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {moves.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className={`size-8 rounded-xl grid place-items-center ${m.qty_change > 0 ? "bg-[#E7F6EC] text-[#16743A]" : "bg-[#FDECEC] text-[#B42318]"}`}>
                    {m.qty_change > 0 ? <ArrowDownLeft size={15} aria-hidden /> : <ArrowUpRight size={15} aria-hidden />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold">{KIND_LABEL[m.kind] ?? m.kind}</span>
                    <span className="block text-xs text-muted truncate">
                      {new Date(m.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                      {m.note ? ` · ${m.note}` : ""}
                    </span>
                  </span>
                  <span className={`font-bold ${m.qty_change > 0 ? "text-[#16743A]" : "text-[#B42318]"}`}>
                    {m.qty_change > 0 ? "+" : "−"}
                    {fmtQty(Math.abs(m.qty_change))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
