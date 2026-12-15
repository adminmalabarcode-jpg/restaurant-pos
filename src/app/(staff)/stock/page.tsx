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
import { ItemSheet } from "@/components/stock/ItemSheet";
import { ShopStock } from "@/components/shop/ShopStock";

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
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail" && !(typeof window !== "undefined" && window.location.search.includes("classic=1"))) return <ShopStock />;
  return <AllStock />;
}

function AllStock() {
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
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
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
        <div className="rounded-[24px] bg-sidebar text-sidebar-fg p-4 relative overflow-hidden">
          <div className="text-xs font-semibold opacity-70">Stock value at cost</div>
          <div className="text-2xl md:text-3xl font-extrabold tracking-tight">{money(value)}</div>
          <div className="text-xs opacity-70 mt-1">Items without a cost price count as 0</div>
        </div>
        <button
          onClick={() => setFilter("low")}
          className={`rounded-3xl p-4 text-left ${lowCount ? "bg-[#FFF4DE] text-[#5C3D06]" : "bg-white"}`}
        >
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <AlertTriangle size={14} aria-hidden /> Low or out
          </div>
          <div className="text-2xl md:text-3xl font-extrabold tracking-tight">{lowCount}</div>
          <div className="text-xs opacity-80 mt-1">{lowCount ? "Tap to see them" : "Nothing to reorder"}</div>
        </button>
      </div>

      <label className="flex items-center gap-2 bg-white rounded-full px-4 min-h-12">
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
            className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-bold ${filter === c.id ? "bg-brand text-white" : "bg-white border border-line text-ink"}`}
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
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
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
