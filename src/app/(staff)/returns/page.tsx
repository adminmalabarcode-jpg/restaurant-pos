"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Printer, RotateCcw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { ShopReturn } from "@/components/shop/ShopReturn";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";

interface Ret {
  id: string;
  return_no: number;
  refund_method: string;
  reason: string | null;
  total: number;
  created_at: string;
  order: { bill_no: number; customer_name: string | null } | null;
}
const REFUND: Record<string, string> = { khata: "Off khata", cash: "Cash back", upi: "UPI back", exchange: "Exchange" };

export default function ReturnsPage() {
  const { restaurant } = useStaff();
  if (restaurant.business_type === "retail" && !(typeof window !== "undefined" && window.location.search.includes("classic=1"))) return <ShopReturn />;
  return <PastReturns />;
}

function PastReturns() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const [rows, setRows] = useState<Ret[]>([]);

  useEffect(() => {
    supabase
      .from("sales_returns")
      .select("id, return_no, refund_method, reason, total, created_at, order:orders(bill_no, customer_name)")
      .eq("restaurant_id", restaurant.id)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data, error }: { data: unknown; error: unknown }) => {
        if (error) toast(errorText(error), "error");
        setRows(((data ?? []) as Ret[]).map((r) => ({ ...r, total: Number(r.total) })));
      });
  }, [supabase, restaurant.id, toast]);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Returns</h1>
          <p className="text-sm text-muted">Credit notes for items customers bring back</p>
        </div>
        {can("cancel_bill") && (
          <Link href="/returns/new" className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
            <Plus size={18} aria-hidden /> New return
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
          <RotateCcw size={28} aria-hidden /> No returns yet.
        </div>
      ) : (
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="size-10 rounded-xl bg-[#FDECEC] text-[#B42318] grid place-items-center shrink-0">
                <RotateCcw size={18} aria-hidden />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">
                  CN-{r.return_no} · Bill #{r.order?.bill_no} {r.order?.customer_name ? `· ${r.order.customer_name}` : ""}
                </span>
                <span className="block text-xs text-muted truncate">
                  {new Date(r.created_at).toLocaleDateString("en-IN")} · {REFUND[r.refund_method] ?? r.refund_method}
                  {r.reason ? ` · ${r.reason}` : ""}
                </span>
              </span>
              <span className="font-bold">{money(r.total)}</span>
              <a href={`/print/credit-note/${r.id}`} target="_blank" rel="noreferrer" aria-label={`Print CN-${r.return_no}`} className="size-10 grid place-items-center rounded-xl bg-track">
                <Printer size={16} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
