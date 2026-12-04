"use client";

import { useEffect, useState } from "react";
import { loc, setCountry } from "@/lib/locale";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { qtyWithUnit } from "@/lib/business";
import { A4, A4Header } from "@/components/A4";
import type { Restaurant } from "@/lib/types";

interface Q {
  quote_no: number;
  customer_name: string | null;
  customer_phone: string | null;
  customer_gstin: string | null;
  site_address: string | null;
  valid_until: string | null;
  subtotal: number;
  tax: number;
  total: number;
  note: string | null;
  created_at: string;
  restaurant_id: string;
}
interface I {
  name: string;
  unit: string;
  hsn: string | null;
  qty: number;
  unit_price: number;
  tax_rate: number;
  line_total: number;
}

export default function QuotePrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<{ q: Q; items: I[]; biz: Restaurant } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const { data: q, error: e } = await supabase.from("quotes").select("*").eq("id", id).single();
      if (e || !q) return setError(errorText(e));
      const [it, b] = await Promise.all([
        supabase.from("quote_items").select("*").eq("quote_id", id).order("name"),
        supabase.from("restaurants").select("*").eq("id", (q as Q).restaurant_id).single(),
      ]);
      setCountry((b.data as Restaurant).country);
      setD({ q: q as Q, items: (it.data ?? []) as I[], biz: b.data as Restaurant });
    })();
  }, [id, supabase]);
  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  return (
    <A4 ready={Boolean(d)}>
      {d && (
        <>
          <A4Header biz={d.biz} title="QUOTATION" no={`Q-${d.q.quote_no}`} date={new Date(d.q.created_at).toLocaleDateString("en-IN")} />
          <div className="grid grid-cols-2 gap-6 py-4">
            <div>
              <div className="text-xs font-bold uppercase text-[#555]">To</div>
              <div className="font-bold">{d.q.customer_name || "Customer"}</div>
              {d.q.customer_phone && <div>{d.q.customer_phone}</div>}
              {d.q.customer_gstin && <div>{loc().taxIdName}: {d.q.customer_gstin}</div>}
              {d.q.site_address && <div>Site: {d.q.site_address}</div>}
            </div>
            <div className="text-right">{d.q.valid_until && <div>Valid till <strong>{new Date(d.q.valid_until).toLocaleDateString("en-IN")}</strong></div>}</div>
          </div>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-y border-black text-left">
                <th className="py-2 pr-2 w-8">#</th>
                <th className="py-2 pr-2">Item</th>
                <th className="py-2 pr-2">{loc().code === "AE" ? "Code" : "HSN"}</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Rate</th>
                <th className="py-2 pr-2 text-right">{loc().taxName}</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((i, n) => (
                <tr key={n} className="border-b border-[#ccc]">
                  <td className="py-1.5 pr-2">{n + 1}</td>
                  <td className="py-1.5 pr-2">{i.name}</td>
                  <td className="py-1.5 pr-2">{i.hsn ?? ""}</td>
                  <td className="py-1.5 pr-2 text-right">{qtyWithUnit(Number(i.qty), i.unit)}</td>
                  <td className="py-1.5 pr-2 text-right">{Number(i.unit_price).toFixed(2)}</td>
                  <td className="py-1.5 pr-2 text-right">{Number(i.tax_rate)}%</td>
                  <td className="py-1.5 text-right">{Number(i.line_total).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end mt-4">
            <div className="w-64 flex flex-col gap-1">
              <div className="flex justify-between"><span>Items</span><span>{money(Number(d.q.subtotal))}</span></div>
              <div className="flex justify-between"><span>{loc().taxName}</span><span>{money(Number(d.q.tax))}</span></div>
              <div className="flex justify-between text-lg font-extrabold border-t border-black pt-1"><span>Total</span><span>{money(Number(d.q.total))}</span></div>
            </div>
          </div>
          {d.q.note && <p className="mt-6">Note: {d.q.note}</p>}
          <p className="mt-10 text-xs text-[#555]">{loc().code === "AE" ? "Prices are shown before VAT; VAT is added as listed. " : ""}Prices are valid till the date above. Transport and unloading extra unless written here.</p>
          <div className="mt-12 text-right">For {d.biz.name}<br /><br />Authorised signatory</div>
        </>
      )}
    </A4>
  );
}
