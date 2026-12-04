"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { qtyWithUnit } from "@/lib/business";
import { Dashes, Receipt } from "@/components/Receipt";
import type { Restaurant } from "@/lib/types";
import { loc, setCountry } from "@/lib/locale";

interface R {
  return_no: number;
  reason: string | null;
  refund_method: string;
  subtotal: number;
  tax: number;
  total: number;
  created_at: string;
  restaurant_id: string;
  order: { bill_no: number; customer_name: string | null; customer_phone: string | null; customer_gstin: string | null; total: number; settled_at: string | null; created_at: string } | null;
}
const REFUND: Record<string, string> = { khata: "Adjusted in khata", cash: "Refunded in cash", upi: "Refunded by UPI", card: "Refunded to card", exchange: "Exchanged" };

function CreditNote() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [d, setD] = useState<{ r: R; items: { name: string; unit: string; qty: number; amount: number; tax: number; hsn: string | null }[]; biz: Restaurant } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const { data: r, error: e } = await supabase.from("sales_returns").select("*, order:orders(bill_no, customer_name, customer_phone, customer_gstin, total, settled_at, created_at)").eq("id", id).single();
      if (e || !r) return setError(errorText(e));
      const [it, b] = await Promise.all([
        supabase.from("return_items").select("name, unit, qty, amount, tax, hsn").eq("return_id", id),
        supabase.from("restaurants").select("*").eq("id", (r as R).restaurant_id).single(),
      ]);
      setCountry((b.data as Restaurant).country);
      setD({ r: r as R, items: (it.data ?? []) as { name: string; unit: string; qty: number; amount: number; tax: number; hsn: string | null }[], biz: b.data as Restaurant });
    })();
  }, [id, supabase]);
  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  return (
    <Receipt ready={Boolean(d)} auto={auto}>
      {d && (
        <>
          <div className="text-center">
            <div className="text-[15px] font-bold">{d.biz.name}</div>
            {d.biz.address && <div>{d.biz.address}</div>}
            {d.biz.gstin && <div>{loc().taxIdName}: {d.biz.gstin}</div>}
            <div className="font-bold mt-1">{loc().code === "AE" ? (d.biz.gstin ? "TAX CREDIT NOTE / إشعار دائن ضريبي" : "CREDIT NOTE / إشعار دائن") : "CREDIT NOTE"}</div>
          </div>
          <Dashes />
          <div className="flex justify-between"><span>CN-{d.r.return_no}</span><span>{new Date(d.r.created_at).toLocaleDateString("en-IN")}</span></div>
          {d.r.order && <div>Against bill #{d.r.order.bill_no}</div>}
          {d.r.order?.customer_name && <div>{d.r.order.customer_name}{d.r.order.customer_phone ? ` · ${d.r.order.customer_phone}` : ""}</div>}
          {d.r.order?.customer_gstin && <div>Customer {loc().taxIdName}: {d.r.order.customer_gstin}</div>}
          <Dashes />
          {d.items.map((i, n) => (
            <div key={n} className="flex">
              <span className="flex-1 pr-1">{i.name}{i.hsn ? ` (${i.hsn})` : ""}</span>
              <span className="w-14 text-right">{qtyWithUnit(Number(i.qty), i.unit)}</span>
              <span className="w-16 text-right">{Number(i.amount).toFixed(2)}</span>
            </div>
          ))}
          <Dashes />
          <div className="flex justify-between"><span>Taxable</span><span>{Number(d.r.subtotal).toFixed(2)}</span></div>
          {loc().code === "AE" ? (
            <div className="flex justify-between"><span>VAT</span><span>{Number(d.r.tax).toFixed(2)}</span></div>
          ) : (
            <>
              <div className="flex justify-between"><span>CGST</span><span>{(Number(d.r.tax) / 2).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>SGST</span><span>{(Number(d.r.tax) - Number(d.r.tax) / 2).toFixed(2)}</span></div>
            </>
          )}
          <div className="flex justify-between text-[15px] font-bold"><span>TOTAL</span><span>{money(Number(d.r.total))}</span></div>
          <Dashes />
          <div>{REFUND[d.r.refund_method] ?? d.r.refund_method}</div>
          {d.r.reason && <div>Reason: {d.r.reason}</div>}
          {loc().code === "AE" && d.r.order && (
            <>
              <Dashes />
              <div>Original tax invoice #{d.r.order.bill_no} of {new Date(d.r.order.settled_at ?? d.r.order.created_at).toLocaleDateString("en-GB")}</div>
              <div className="flex justify-between"><span>Original value</span><span>{Number(d.r.order.total).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Credited (incl. VAT)</span><span>-{Number(d.r.total).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Corrected value</span><span>{(Number(d.r.order.total) - Number(d.r.total)).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>VAT on the difference</span><span>-{Number(d.r.tax).toFixed(2)}</span></div>
            </>
          )}
        </>
      )}
    </Receipt>
  );
}

export default function CreditNotePage() {
  return (
    <Suspense>
      <CreditNote />
    </Suspense>
  );
}
