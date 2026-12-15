"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Minus, Plus, RotateCcw, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { ShopReturn } from "@/components/shop/ShopReturn";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import { fmtQty } from "@/lib/business";

interface Line {
  id: string;
  name: string;
  unit: string;
  qty: number;
  left: number;
  unit_price: number;
  tax_rate: number;
  allow_decimal: boolean;
  back: number;
}
interface Bill {
  id: string;
  bill_no: number;
  customer_id: string | null;
  customer_name: string | null;
  subtotal: number;
  discount: number;
  total: number;
  settled_at: string;
}

const REASONS = ["Extra, not used", "Damaged", "Wrong item", "Quality issue"];

function NewReturn() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const { restaurant, settings } = useStaff();
  const { toast } = useNotify();
  const [billNo, setBillNo] = useState(params.get("bill") ?? "");
  const [bill, setBill] = useState<Bill | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [reason, setReason] = useState(REASONS[0]);
  const [refund, setRefund] = useState<"khata" | "cash" | "upi" | "card" | "exchange">("cash");
  const [busy, setBusy] = useState(false);

  const find = useCallback(
    async (no: string) => {
      const n = Number(no);
      if (!n) return;
      const { data: o } = await supabase.from("orders").select("id, bill_no, customer_id, customer_name, subtotal, discount, total, settled_at, status").eq("restaurant_id", restaurant.id).eq("bill_no", n).maybeSingle();
      const order = o as (Bill & { status: string }) | null;
      if (!order) return toast(`Bill #${n} not found.`, "error");
      if (order.status !== "settled") return toast(`Bill #${n} is not paid. Cancel or edit it from Open bills instead.`, "error");
      const { data: its } = await supabase.from("order_items").select("id, name, unit, qty, unit_price, tax_rate, menu_item:menu_items(allow_decimal)").eq("order_id", order.id);
      const ids = ((its ?? []) as { id: string }[]).map((i) => i.id);
      // What has already come back on earlier returns
      const { data: prev } = ids.length ? await supabase.from("return_items").select("order_item_id, qty").in("order_item_id", ids) : { data: [] };
      const back: Record<string, number> = {};
      ((prev ?? []) as { order_item_id: string; qty: number }[]).forEach((p) => (back[p.order_item_id] = (back[p.order_item_id] ?? 0) + Number(p.qty)));
      setBill({ ...order, subtotal: Number(order.subtotal), discount: Number(order.discount), total: Number(order.total) });
      setRefund(order.customer_id && settings.modules.khata ? "khata" : "cash");
      setLines(
        ((its ?? []) as { id: string; name: string; unit: string; qty: number; unit_price: number; tax_rate: number; menu_item: { allow_decimal: boolean } | null }[]).map((i) => ({
          id: i.id,
          name: i.name,
          unit: i.unit,
          qty: Number(i.qty),
          left: Math.max(0, Number(i.qty) - (back[i.id] ?? 0)),
          unit_price: Number(i.unit_price),
          tax_rate: Number(i.tax_rate),
          allow_decimal: Boolean(i.menu_item?.allow_decimal),
          back: 0,
        })),
      );
    },
    [supabase, restaurant.id, toast, settings.modules.khata],
  );

  useEffect(() => {
    if (params.get("bill")) find(params.get("bill")!);
  }, [params, find]);

  const scale = bill && bill.subtotal > 0 ? Math.max(bill.subtotal - bill.discount, 0) / bill.subtotal : 1;
  const amount = lines.reduce((s, l) => {
    const a = Math.round(l.unit_price * l.back * scale * 100) / 100;
    return s + a + Math.round(a * l.tax_rate) / 100;
  }, 0);

  function setBack(id: string, v: number) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, back: Math.min(l.left, Math.max(0, Math.round(v * 1000) / 1000)) } : l)));
  }

  async function save() {
    if (!bill) return;
    const items = lines.filter((l) => l.back > 0).map((l) => ({ order_item_id: l.id, qty: l.back }));
    if (items.length === 0) return toast("Choose what is coming back.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("create_return", { p_order: bill.id, p_items: items, p_reason: reason, p_refund: refund });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { return_id: string; return_no: number; total: number };
    toast(`Credit note CN-${r.return_no} for ${money(Number(r.total))} saved`);
    window.open(`/print/credit-note/${r.return_id}`, "_blank");
    if (refund === "exchange") router.push("/pos");
    else router.replace("/returns");
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <div className="flex items-center gap-3">
        <Link href="/returns" aria-label="Back" className="size-11 grid place-items-center rounded-full bg-white">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-bold">Sales return</h1>
          <p className="text-sm text-muted">{bill ? `From bill #${bill.bill_no}${bill.customer_name ? ` · ${bill.customer_name}` : ""}` : "Find the bill first"}</p>
        </div>
      </div>

      <label className="flex items-center gap-2 bg-white rounded-full px-4 min-h-12">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Bill number</span>
        <input inputMode="numeric" value={billNo} onChange={(e) => setBillNo(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && find(billNo)} placeholder="Bill number" className="flex-1 min-w-0 bg-transparent outline-none" />
        <button onClick={() => find(billNo)} className="min-h-9 px-3 rounded-xl bg-ink text-white text-sm font-bold">Find</button>
      </label>

      {bill && (
        <>
          <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{l.name}</span>
                  <span className="block text-xs text-muted">
                    Bought {fmtQty(l.qty)} {l.unit} · {l.left < l.qty ? `${fmtQty(l.left)} can come back` : money(l.unit_price)}
                  </span>
                </span>
                {l.left <= 0 ? (
                  <span className="text-xs font-bold text-muted">All returned</span>
                ) : l.allow_decimal ? (
                  <input inputMode="decimal" aria-label={`Quantity of ${l.name} coming back`} value={l.back || ""} placeholder="0" onChange={(e) => setBack(l.id, Number(e.target.value.replace(/[^0-9.]/g, "")) || 0)} className="w-20 min-h-10 rounded-xl border border-line px-2 text-center font-bold" />
                ) : (
                  <span className="flex items-center bg-track rounded-xl p-0.5">
                    <button aria-label="Less" onClick={() => setBack(l.id, l.back - 1)} className="size-9 grid place-items-center">
                      <Minus size={15} />
                    </button>
                    <span className="min-w-6 text-center font-extrabold">{l.back}</span>
                    <button aria-label="More" onClick={() => setBack(l.id, l.back + 1)} className="size-9 grid place-items-center rounded-lg bg-white shadow-sm">
                      <Plus size={15} />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold tracking-wider text-muted uppercase px-1">Reason</span>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button key={r} onClick={() => setReason(r)} className={`px-4 min-h-10 rounded-full text-sm font-bold ${reason === r ? "bg-ink text-white" : "bg-white border border-line"}`}>
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold tracking-wider text-muted uppercase px-1">Give back as</span>
            <div className="flex gap-1 p-1 rounded-2xl bg-track">
              {(
                [
                  ["khata", "Reduce khata", Boolean(bill.customer_id)],
                  ["cash", "Cash", true],
                  [loc().code === "AE" ? "card" : "upi", loc().code === "AE" ? "Card" : "UPI", true],
                  ["exchange", "Exchange", true],
                ] as const
              ).map(([k, l, ok]) => (
                <button key={k} disabled={!ok} onClick={() => setRefund(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold disabled:opacity-40 ${refund === k ? "bg-white shadow-sm" : "text-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
            {refund === "cash" && <p className="text-xs text-muted px-1">Cash given back is taken out of the open cash shift.</p>}
            {refund === "exchange" && <p className="text-xs text-muted px-1">After saving, make a new bill for the items they take instead.</p>}
          </div>

          <div className="bg-white rounded-[24px] p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-muted">Credit note incl. GST{bill.discount > 0 ? " (after bill discount)" : ""}</div>
              <div className="text-2xl font-extrabold">{money(amount)}</div>
            </div>
            <button disabled={busy || amount <= 0} onClick={save} className="min-h-12 px-5 rounded-2xl bg-brand text-white font-bold flex items-center gap-2 disabled:opacity-50">
              <RotateCcw size={18} aria-hidden /> {busy ? "Saving…" : "Save return"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default function NewReturnPage() {
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail") return <ShopReturn />;
  return (
    <Suspense>
      <NewReturn />
    </Suspense>
  );
}
