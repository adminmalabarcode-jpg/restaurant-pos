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

export function ItemSheet({ item, editable, onClose, onChanged }: { item: MenuItem; editable: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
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
          <button aria-label="Close" onClick={onClose} className="size-11 grid place-items-center rounded-full bg-sand">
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
            <ul className="divide-y divide-sand">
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
