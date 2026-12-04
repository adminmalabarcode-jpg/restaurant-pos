"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { type Order, type OrderItem, type Restaurant } from "@/lib/types";
import { orderTypeLabel, qtyWithUnit, termsOf } from "@/lib/business";
import { Dashes, Receipt } from "@/components/Receipt";
import { setCountry, EMIRATES } from "@/lib/locale";

interface Data {
  order: Order & { table: { code: string } | null };
  items: OrderItem[];
  restaurant: Restaurant;
  footer: string | null;
  lang: "en" | "en_ar";
  custAddress: string | null;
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
        supabase.from("restaurant_settings").select("bill_footer, invoice_lang").eq("restaurant_id", order.restaurant_id).single(),
        supabase.from("payments").select("method, amount, tendered").eq("order_id", id),
      ]);
      const err = items.error || rest.error || settings.error || pays.error;
      if (err) return setError(errorText(err));
      setCountry((rest.data as Restaurant).country);
      let custAddress: string | null = null;
      if ((order as Order).customer_id && (order as Order).customer_gstin) {
        const { data: cu } = await supabase.from("customers").select("address").eq("id", (order as Order).customer_id!).maybeSingle();
        custAddress = (cu as { address: string | null } | null)?.address ?? null;
      }
      setData({
        lang: (settings.data?.invoice_lang as Data["lang"]) ?? "en",
        custAddress,
        order: order as Data["order"],
        items: (items.data ?? []) as OrderItem[],
        restaurant: rest.data as Restaurant,
        footer: settings.data?.bill_footer ?? null,
        payments: (pays.data ?? []) as Data["payments"],
      });
    })();
  }, [id, supabase]);

  const markPrinted = useCallback(() => {
    supabase.rpc("mark_bill_printed", { p_order_id: id });
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  if (data && data.restaurant.country === "AE") return <UaeInvoice data={data} auto={auto} onPrinted={markPrinted} />;

  const o = data?.order;
  const gst = data ? gstByRate(data.items, Number(o!.subtotal), Number(o!.discount), Number(o!.tax)) : [];
  const showHsn = data ? data.items.some((i) => i.hsn) : false;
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
            {data.restaurant.gstin && Number(o.tax) > 0 && <div className="font-bold mt-1">TAX INVOICE</div>}
          </div>
          <Dashes />
          <div className="flex justify-between"><span>Bill #{o.bill_no}</span><span>{new Date(o.created_at).toLocaleDateString("en-IN")}</span></div>
          <div className="flex justify-between">
            <span>{orderTypeLabel(o.order_type, termsOf(data.restaurant.business_type))}{o.table ? ` · ${o.table.code}` : ` · Token ${o.token_no}`}</span>
            <span>{new Date(o.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          {o.customer_name && <div>{o.customer_name}{o.customer_phone ? ` · ${o.customer_phone}` : ""}</div>}
          {o.delivery_address && <div>{o.delivery_address}</div>}
          {o.customer_gstin && <div>Customer GSTIN: {o.customer_gstin}</div>}
          <Dashes />
          <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-14 text-right">Qty</span><span className="w-16 text-right">Amt</span></div>
          {data.items.map((i) => (
            <div key={i.id}>
              <div className="flex">
                <span className="flex-1 pr-1">{i.name}</span>
                <span className="w-14 text-right">{qtyWithUnit(Number(i.qty), i.unit)}</span>
                <span className="w-16 text-right">{Number(i.line_total).toFixed(2)}</span>
              </div>
              {(showHsn || Number(i.qty) !== 1) && (
                <div className="text-[11px] pl-2">
                  @ {Number(i.unit_price).toFixed(2)}
                  {i.hsn ? ` · HSN ${i.hsn}` : ""}
                  {showHsn ? ` · GST ${Number(i.tax_rate)}%` : ""}
                </div>
              )}
            </div>
          ))}
          <Dashes />
          <Line label="Subtotal" value={Number(o.subtotal).toFixed(2)} />
          {o.benefits ? (
            <>
              {Number(o.benefits.manual) > 0 && <Line label="Discount" value={`-${Number(o.benefits.manual).toFixed(2)}`} />}
              {Number(o.benefits.packs) > 0 && <Line label="From package" value={`-${Number(o.benefits.packs).toFixed(2)}`} />}
              {Number(o.benefits.membership) > 0 && <Line label={o.benefits.membership_name ?? "Membership"} value={`-${Number(o.benefits.membership).toFixed(2)}`} />}
              {Number(o.benefits.points_value) > 0 && <Line label={`${o.benefits.points} points`} value={`-${Number(o.benefits.points_value).toFixed(2)}`} />}
            </>
          ) : (
            Number(o.discount) > 0 && <Line label="Discount" value={`-${Number(o.discount).toFixed(2)}`} />
          )}
          {gst.map((g) => (
            <div key={g.rate}>
              {gst.length > 1 && <div className="text-[11px]">GST {g.rate}% on {g.taxable.toFixed(2)}</div>}
              <Line label={`CGST ${g.rate / 2}%`} value={g.cgst.toFixed(2)} />
              <Line label={`SGST ${g.rate / 2}%`} value={g.sgst.toFixed(2)} />
            </div>
          ))}
          {Number(o.delivery_fee) > 0 && <Line label="Delivery" value={Number(o.delivery_fee).toFixed(2)} />}
          <Dashes />
          <div className="flex justify-between text-[15px] font-bold"><span>TOTAL</span><span>{money(o.total)}</span></div>
          {Number(o.benefits?.earned) > 0 && <div className="text-center mt-1">You earned {o.benefits!.earned} points on this bill</div>}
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

/**
 * Splits the bill's GST by rate (5%, 18%…) into CGST and SGST halves.
 * The bill discount lowers every line in proportion, as on the server.
 * The last row absorbs any rounding paisa so the rows add up to the bill's GST.
 */
function gstByRate(items: OrderItem[], subtotal: number, discount: number, totalTax: number) {
  if (totalTax <= 0 || subtotal <= 0) return [];
  const scale = Math.max(subtotal - discount, 0) / subtotal;
  const byRate = new Map<number, number>();
  for (const i of items) {
    const r = Number(i.tax_rate);
    if (r > 0) byRate.set(r, (byRate.get(r) ?? 0) + Number(i.line_total));
  }
  const rows = Array.from(byRate.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, amt]) => {
      const taxable = Math.round(amt * scale * 100) / 100;
      return { rate, taxable, tax: Math.round(taxable * rate) / 100 };
    });
  if (rows.length === 0) return [];
  const diff = Math.round((totalTax - rows.reduce((s, r) => s + r.tax, 0)) * 100) / 100;
  rows[rows.length - 1].tax = Math.round((rows[rows.length - 1].tax + diff) * 100) / 100;
  return rows.map((r) => {
    const cgst = Math.round((r.tax / 2) * 100) / 100;
    return { ...r, cgst, sgst: Math.round((r.tax - cgst) * 100) / 100 };
  });
}

const AR: Record<string, string> = {
  tax: "فاتورة ضريبية",
  plain: "فاتورة",
  trn: "رقم التسجيل الضريبي",
  no: "رقم الفاتورة",
  date: "التاريخ",
  subtotal: "المجموع",
  discount: "الخصم",
  taxable: "المبلغ الخاضع للضريبة",
  vat: "ضريبة القيمة المضافة",
  total: "الإجمالي",
  sc: "رسوم الخدمة",
  mf: "رسوم البلدية",
  customer: "العميل",
  zero: "خاضع لنسبة الصفر",
  exempt: "معفى",
  paid: "المدفوع",
};

/**
 * UAE Tax Invoice (Article 59 of the VAT Executive Regulation):
 * "Tax Invoice", supplier name, address and TRN, invoice number and date, each line with
 * price, quantity, VAT rate and amount, discount, total and VAT in AED.
 * With the customer's TRN it also shows the customer's name, address and TRN (full tax invoice).
 */
function UaeInvoice({ data, auto, onPrinted }: { data: Data; auto: boolean; onPrinted: () => void }) {
  const o = data.order;
  const r = data.restaurant;
  const ar = data.lang === "en_ar";
  const registered = r.vat_registered !== false && Boolean(r.gstin);
  const lbl = (en: string, key: keyof typeof AR) => (ar ? `${en} / ${AR[key]}` : en);
  const n = (v: number | string | null | undefined) => Number(v ?? 0).toFixed(2);
  const sum = (f: (i: OrderItem) => number, cat?: string) => data.items.filter((i) => !cat || (i.tax_category ?? "standard") === cat).reduce((s, i) => s + f(i), 0);
  const taxable = sum((i) => Number(i.net_amount ?? i.line_total) + Number(i.fee_amount ?? 0), "standard");
  const zero = sum((i) => Number(i.net_amount ?? i.line_total) + Number(i.fee_amount ?? 0), "zero");
  const exempt = sum((i) => Number(i.net_amount ?? i.line_total) + Number(i.fee_amount ?? 0), "exempt") + sum((i) => Number(i.net_amount ?? i.line_total) + Number(i.fee_amount ?? 0), "out_of_scope");
  const deliveryNet = Number(o.delivery_fee) - (o.tax_inclusive ? Number(o.delivery_tax ?? 0) : 0);
  const rate = data.items.find((i) => Number(i.tax_rate) > 0)?.tax_rate ?? 5;
  const cash = data.payments.find((p) => p.method === "cash" && p.tendered);
  const change = cash ? Number(cash.tendered) - Number(cash.amount) : 0;
  const when = new Date(o.settled_at ?? o.created_at);
  const emirate = EMIRATES.find((e) => e.key === r.emirate);
  const mark = (i: OrderItem) => (i.tax_category === "zero" ? " (Z)" : i.tax_category === "exempt" || i.tax_category === "out_of_scope" ? " (E)" : "");

  return (
    <Receipt ready auto={auto} onPrinted={onPrinted}>
      <div className="text-center">
        <div className="text-[15px] font-bold">{r.name}</div>
        {ar && r.name_ar && <div dir="rtl" className="text-[14px] font-bold">{r.name_ar}</div>}
        {r.address && <div>{r.address}{emirate ? `, ${emirate.label}` : ""}</div>}
        {ar && r.address_ar && <div dir="rtl">{r.address_ar}</div>}
        {r.phone && <div>Tel: {r.phone}</div>}
        {registered && <div className="font-bold">{lbl("TRN", "trn")}: {r.gstin}</div>}
        <div className="font-bold mt-1 text-[14px]">{registered ? (ar ? `TAX INVOICE / ${AR.tax}` : "TAX INVOICE") : ar ? `INVOICE / ${AR.plain}` : "INVOICE"}</div>
      </div>
      <Dashes />
      <div className="flex justify-between"><span>{lbl("No", "no")}: {o.bill_no}</span><span>{o.table ? o.table.code : `Token ${o.token_no}`}</span></div>
      <div className="flex justify-between">
        <span>{lbl("Date", "date")}: {when.toLocaleDateString("en-GB", { timeZone: r.time_zone })}</span>
        <span>{when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: r.time_zone })}</span>
      </div>
      {(o.customer_name || o.customer_gstin) && (
        <>
          <Dashes />
          <div>{lbl("Customer", "customer")}: {o.customer_name ?? ""}{o.customer_phone ? ` · ${o.customer_phone}` : ""}</div>
          {(o.delivery_address || data.custAddress) && <div>{o.delivery_address || data.custAddress}</div>}
          {o.customer_gstin && <div className="font-bold">{lbl("Customer TRN", "trn")}: {o.customer_gstin}</div>}
        </>
      )}
      <Dashes />
      <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-12 text-right">Qty</span><span className="w-16 text-right">AED</span></div>
      {data.items.map((i) => (
        <div key={i.id}>
          <div className="flex">
            <span className="flex-1 pr-1">{i.name}{mark(i)}</span>
            <span className="w-12 text-right">{qtyWithUnit(Number(i.qty), i.unit)}</span>
            <span className="w-16 text-right">{n(i.line_total)}</span>
          </div>
          <div className="text-[11px] pl-2">
            @ {n(i.unit_price)}
            {i.hsn ? ` · ${i.hsn}` : ""}
            {registered ? ` · VAT ${Number(i.tax_rate)}%: ${n(i.tax_amount)}` : ""}
          </div>
        </div>
      ))}
      <Dashes />
      <Line label={lbl(o.tax_inclusive ? "Subtotal (incl. VAT)" : "Subtotal", "subtotal")} value={n(o.subtotal)} />
      {Number(o.discount) > 0 && <Line label={lbl("Discount", "discount")} value={`-${n(o.discount)}`} />}
      {Number(o.service_charge) > 0 && <Line label={lbl("Service charge", "sc")} value={n(o.service_charge)} />}
      {Number(o.municipality_fee) > 0 && <Line label={lbl("Municipality fee", "mf")} value={n(o.municipality_fee)} />}
      {Number(o.delivery_fee) > 0 && <Line label="Delivery" value={n(o.delivery_fee)} />}
      {registered && (
        <>
          <Line label={lbl("Taxable amount", "taxable")} value={n(taxable + (deliveryNet > 0 ? deliveryNet : 0))} />
          {zero > 0 && <Line label={lbl("Zero-rated (Z)", "zero")} value={n(zero)} />}
          {exempt > 0 && <Line label={lbl("Exempt / out of scope (E)", "exempt")} value={n(exempt)} />}
          <Line label={lbl(`VAT ${Number(rate)}%`, "vat")} value={n(o.tax)} />
        </>
      )}
      <Dashes />
      <div className="flex justify-between text-[15px] font-bold">
        <span>{lbl(o.tax_inclusive || !registered ? "TOTAL AED" : "TOTAL AED (incl. VAT)", "total")}</span>
        <span>{n(o.total)}</span>
      </div>
      {o.tax_inclusive && registered && <div className="text-center text-[11px]">Prices include VAT</div>}
      {Number(o.benefits?.earned) > 0 && <div className="text-center mt-1">You earned {o.benefits!.earned} points on this bill</div>}
      {data.payments.length > 0 && (
        <>
          <Dashes />
          {data.payments.map((p, idx) => (
            <Line key={idx} label={`${ar ? `${AR.paid} · ` : "Paid · "}${p.method.toUpperCase()}`} value={n(p.amount)} />
          ))}
          {change > 0 && <Line label="Change" value={change.toFixed(2)} />}
        </>
      )}
      {o.status !== "settled" && <div className="text-center font-bold mt-1">** NOT PAID **</div>}
      <Dashes />
      {data.footer && <div className="text-center">{data.footer}</div>}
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
