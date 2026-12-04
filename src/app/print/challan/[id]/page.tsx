"use client";

import { useEffect, useState } from "react";
import { loc, setCountry } from "@/lib/locale";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { qtyWithUnit } from "@/lib/business";
import { A4, A4Header } from "@/components/A4";
import type { Restaurant } from "@/lib/types";

interface C {
  challan_no: number;
  customer_name: string | null;
  customer_phone: string | null;
  site_address: string | null;
  vehicle_no: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  eway_bill_no: string | null;
  items: { name: string; qty: number; unit: string }[];
  note: string | null;
  created_at: string;
  restaurant_id: string;
  order: { bill_no: number } | null;
  quote: { quote_no: number } | null;
}

export default function ChallanPrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<{ c: C; biz: Restaurant } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const { data: c, error: e } = await supabase.from("challans").select("*, order:orders(bill_no), quote:quotes(quote_no)").eq("id", id).single();
      if (e || !c) return setError(errorText(e));
      const { data: b } = await supabase.from("restaurants").select("*").eq("id", (c as C).restaurant_id).single();
      setCountry((b as Restaurant).country);
      setD({ c: c as C, biz: b as Restaurant });
    })();
  }, [id, supabase]);
  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  return (
    <A4 ready={Boolean(d)}>
      {d && (
        <>
          <A4Header biz={d.biz} title="DELIVERY CHALLAN" no={`DC-${d.c.challan_no}`} date={new Date(d.c.created_at).toLocaleDateString("en-IN")} />
          <div className="grid grid-cols-2 gap-6 py-4">
            <div>
              <div className="text-xs font-bold uppercase text-[#555]">Deliver to</div>
              <div className="font-bold">{d.c.customer_name || "Customer"}</div>
              {d.c.customer_phone && <div>{d.c.customer_phone}</div>}
              {d.c.site_address && <div>{d.c.site_address}</div>}
            </div>
            <div className="text-right">
              {d.c.order && <div>Against bill #{d.c.order.bill_no}</div>}
              {d.c.quote && <div>Against quotation Q-{d.c.quote.quote_no}</div>}
              {d.c.vehicle_no && <div>Vehicle: <strong>{d.c.vehicle_no}</strong></div>}
              {d.c.driver_name && <div>Driver: {d.c.driver_name}{d.c.driver_phone ? ` · ${d.c.driver_phone}` : ""}</div>}
              {d.c.eway_bill_no && <div>E-way bill: {d.c.eway_bill_no}</div>}
            </div>
          </div>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-y border-black text-left">
                <th className="py-2 pr-2 w-8">#</th>
                <th className="py-2 pr-2">Item</th>
                <th className="py-2 text-right">Quantity</th>
              </tr>
            </thead>
            <tbody>
              {d.c.items.map((i, n) => (
                <tr key={n} className="border-b border-[#ccc]">
                  <td className="py-1.5 pr-2">{n + 1}</td>
                  <td className="py-1.5 pr-2">{i.name}</td>
                  <td className="py-1.5 text-right">{qtyWithUnit(Number(i.qty), i.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.c.note && <p className="mt-6">Note: {d.c.note}</p>}
          <p className="mt-6 text-xs text-[#555]">Goods sent for delivery. This is not a tax invoice.</p>
          <div className="mt-16 grid grid-cols-2 gap-10">
            <div className="border-t border-black pt-1">Received in good condition (name and signature)</div>
            <div className="border-t border-black pt-1 text-right">For {d.biz.name}</div>
          </div>
        </>
      )}
    </A4>
  );
}
