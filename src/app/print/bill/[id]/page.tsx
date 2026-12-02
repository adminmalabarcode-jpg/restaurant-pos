"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { ORDER_TYPE_LABEL, type Order, type OrderItem, type Restaurant } from "@/lib/types";
import { Dashes, Receipt } from "@/components/Receipt";

interface Data {
  order: Order & { table: { code: string } | null };
  items: OrderItem[];
  restaurant: Restaurant;
  footer: string | null;
  gstRate: number;
  payments: { method: string; amount: number; tendered: number | null }[];
}

function BillPrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: order, error: e1 } = await supabase.from("orders").select("*, table:dining_tables(code)").eq("id", id).single();
      if (e1 || !order) return setError(errorText(e1));
      const [items, rest, settings, pays] = await Promise.all([
        supabase.from("order_items").select("*").eq("order_id", id),
        supabase.from("restaurants").select("*").eq("id", order.restaurant_id).single(),
        supabase.from("restaurant_settings").select("bill_footer, gst_rate").eq("restaurant_id", order.restaurant_id).single(),
        supabase.from("payments").select("method, amount, tendered").eq("order_id", id),
      ]);
      const err = items.error || rest.error || settings.error || pays.error;
      if (err) return setError(errorText(err));
      setData({
        order: order as Data["order"],
        items: (items.data ?? []) as OrderItem[],
        restaurant: rest.data as Restaurant,
        footer: settings.data?.bill_footer ?? null,
        gstRate: Number(settings.data?.gst_rate ?? 0),
        payments: (pays.data ?? []) as Data["payments"],
      });
    })();
  }, [id, supabase]);

  const markPrinted = useCallback(() => {
    supabase.rpc("mark_bill_printed", { p_order_id: id });
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;

  const o = data?.order;
  const half = data ? Number(o!.tax) / 2 : 0;
  const cash = data?.payments.find((p) => p.method === "cash" && p.tendered);
  const change = cash ? Number(cash.tendered) - Number(cash.amount) : 0;

  return (
    <Receipt ready={Boolean(data)} auto={auto} onPrinted={markPrinted}>
      {data && o && (
        <>
          <div className="text-center">
            <div className="text-[15px] font-bold">{data.restaurant.name}</div>
            {data.restaurant.address && <div>{data.restaurant.address}</div>}
            {data.restaurant.phone && <div>Ph: {data.restaurant.phone}</div>}
            {data.restaurant.gstin && <div>GSTIN: {data.restaurant.gstin}</div>}
          </div>
          <Dashes />
          <div className="flex justify-between"><span>Bill #{o.bill_no}</span><span>{new Date(o.created_at).toLocaleDateString("en-IN")}</span></div>
          <div className="flex justify-between">
            <span>{ORDER_TYPE_LABEL[o.order_type]}{o.table ? ` · ${o.table.code}` : ` · Token ${o.token_no}`}</span>
            <span>{new Date(o.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          {o.customer_name && <div>{o.customer_name}{o.customer_phone ? ` · ${o.customer_phone}` : ""}</div>}
          {o.delivery_address && <div>{o.delivery_address}</div>}
          <Dashes />
          <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-8 text-right">Qty</span><span className="w-16 text-right">Amt</span></div>
          {data.items.map((i) => (
            <div key={i.id} className="flex">
              <span className="flex-1 pr-1">{i.name}</span>
              <span className="w-8 text-right">{i.qty}</span>
              <span className="w-16 text-right">{Number(i.line_total).toFixed(2)}</span>
            </div>
          ))}
          <Dashes />
          <Line label="Subtotal" value={Number(o.subtotal).toFixed(2)} />
          {Number(o.discount) > 0 && <Line label="Discount" value={`-${Number(o.discount).toFixed(2)}`} />}
          {Number(o.tax) > 0 && (
            <>
              <Line label={`CGST ${data.gstRate / 2}%`} value={half.toFixed(2)} />
              <Line label={`SGST ${data.gstRate / 2}%`} value={(Number(o.tax) - half).toFixed(2)} />
            </>
          )}
          {Number(o.delivery_fee) > 0 && <Line label="Delivery" value={Number(o.delivery_fee).toFixed(2)} />}
          <Dashes />
          <div className="flex justify-between text-[15px] font-bold"><span>TOTAL</span><span>{money(o.total)}</span></div>
          {data.payments.length > 0 && (
            <>
              <Dashes />
              {data.payments.map((p, idx) => (
                <Line key={idx} label={`Paid · ${p.method.toUpperCase()}`} value={Number(p.amount).toFixed(2)} />
              ))}
              {change > 0 && <Line label="Change returned" value={change.toFixed(2)} />}
            </>
          )}
          {o.status !== "settled" && <div className="text-center font-bold mt-1">** NOT PAID **</div>}
          <Dashes />
          {data.footer && <div className="text-center">{data.footer}</div>}
        </>
      )}
    </Receipt>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

export default function BillPrintPage() {
  return (
    <Suspense>
      <BillPrint />
    </Suspense>
  );
}
