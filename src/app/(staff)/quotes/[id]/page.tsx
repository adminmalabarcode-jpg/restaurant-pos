"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, MessageCircle, Printer, Receipt, Truck, XCircle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { ChallanSheet } from "@/components/ChallanSheet";
import { errorText, money } from "@/lib/format";
import { qtyWithUnit } from "@/lib/business";
import { whatsappLink } from "@/lib/khata";
import { QUOTE_STATUS, type QuoteRow } from "@/lib/quotes";

interface Quote extends QuoteRow {
  customer_gstin: string | null;
  price_level: string;
  subtotal: number;
  tax: number;
  note: string | null;
  order_id: string | null;
}
interface Item {
  id: string;
  name: string;
  unit: string;
  hsn: string | null;
  qty: number;
  unit_price: number;
  tax_rate: number;
  line_total: number;
}

const STEPS: { key: QuoteRow["status"]; label: string }[] = [
  { key: "sent", label: "Sent" },
  { key: "accepted", label: "Agreed" },
  { key: "billed", label: "Billed" },
];

export default function QuoteDetail() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { restaurant } = useStaff();
  const { toast, confirm } = useNotify();
  const [q, setQ] = useState<Quote | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [challan, setChallan] = useState(false);
  const [challans, setChallans] = useState<{ id: string; challan_no: number; status: string }[]>([]);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from("quotes").select("*").eq("id", id).single(),
      supabase.from("quote_items").select("*").eq("quote_id", id).order("name"),
      supabase.from("challans").select("id, challan_no, status").eq("quote_id", id).order("created_at"),
    ]);
    if (a.error) return toast(errorText(a.error), "error");
    const qq = a.data as Quote;
    setQ({ ...qq, total: Number(qq.total), subtotal: Number(qq.subtotal), tax: Number(qq.tax) });
    setItems(((b.data ?? []) as Item[]).map((i) => ({ ...i, qty: Number(i.qty), unit_price: Number(i.unit_price), line_total: Number(i.line_total), tax_rate: Number(i.tax_rate) })));
    setChallans((c.data ?? []) as { id: string; challan_no: number; status: string }[]);
  }, [supabase, id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!q) return <p className="p-6 text-muted">Loading…</p>;
  const quote = q;
  const closed = quote.status === "billed" || quote.status === "cancelled";
  const reached = (k: QuoteRow["status"]) => {
    const order = ["draft", "sent", "accepted", "billed"];
    return quote.status !== "cancelled" && order.indexOf(quote.status) >= order.indexOf(k);
  };

  async function setStatus(s: QuoteRow["status"]) {
    if (s === "cancelled" && !(await confirm({ title: `Cancel quotation Q-${quote.quote_no}?`, confirmLabel: "Cancel quote", cancelLabel: "Keep", danger: true }))) return;
    const { error } = await supabase.rpc("set_quote_status", { p_quote: quote.id, p_status: s, p_order: null });
    if (error) return toast(errorText(error), "error");
    toast(s === "cancelled" ? "Quotation cancelled" : `Marked as ${QUOTE_STATUS[s][0].toLowerCase()}`);
    load();
  }

  const shareText = `${restaurant.name}: Quotation Q-${quote.quote_no} for ${money(quote.total)} (incl. GST)${quote.valid_until ? `, valid till ${new Date(quote.valid_until).toLocaleDateString("en-IN")}` : ""}.\n${items
    .map((i) => `• ${i.name} — ${qtyWithUnit(i.qty, i.unit)} × ${money(i.unit_price)} = ${money(i.line_total)}`)
    .join("\n")}`;

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex items-center gap-3">
        <Link href="/quotes" aria-label="Back" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-bold">Quotation Q-{quote.quote_no}</h1>
          <p className="text-sm text-muted truncate">
            {quote.customer_name || quote.customer_phone || "Walk-in"}
            {quote.valid_until ? ` · valid till ${new Date(quote.valid_until).toLocaleDateString("en-IN")}` : ""}
          </p>
        </div>
        <span className={`text-xs font-bold rounded-full px-3 py-1 ${QUOTE_STATUS[quote.status][1]}`}>{QUOTE_STATUS[quote.status][0]}</span>
      </div>

      <div className="bg-white border border-line rounded-2xl p-4 flex items-start">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex-1 flex items-start">
            <div className="flex flex-col items-center gap-1 flex-1">
              <span className={`size-8 rounded-full grid place-items-center text-sm font-bold ${reached(s.key) ? "bg-brand text-white" : "bg-track text-muted"}`}>
                {reached(s.key) ? <Check size={16} aria-hidden /> : i + 1}
              </span>
              <span className="text-xs font-bold">{s.label}</span>
            </div>
          </div>
        ))}
      </div>

      {(quote.site_address || quote.customer_gstin) && (
        <div className="bg-white border border-line rounded-2xl p-4 text-sm">
          {quote.site_address && <div>Site: {quote.site_address}</div>}
          {quote.customer_gstin && <div className="text-muted">{loc().taxIdName} {quote.customer_gstin}</div>}
          {quote.price_level !== "retail" && <div className="text-muted capitalize">{quote.price_level} prices</div>}
        </div>
      )}

      <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-4 py-3">
            <span className="flex-1 min-w-0">
              <span className="block font-semibold">{i.name}</span>
              <span className="block text-xs text-muted">
                {qtyWithUnit(i.qty, i.unit)} × {money(i.unit_price)} · {loc().taxName} {i.tax_rate}%{i.hsn ? ` · ${loc().code === "AE" ? "Code" : "HSN"} ${i.hsn}` : ""}
              </span>
            </span>
            <span className="font-bold">{money(i.line_total)}</span>
          </li>
        ))}
        <li className="px-4 py-3 flex flex-col gap-1 text-sm">
          <div className="flex justify-between text-muted"><span>Items</span><span>{money(quote.subtotal)}</span></div>
          <div className="flex justify-between text-muted"><span>GST</span><span>{money(quote.tax)}</span></div>
          <div className="flex justify-between text-lg font-extrabold"><span>Total</span><span>{money(quote.total)}</span></div>
        </li>
      </ul>
      {quote.note && <p className="text-sm text-muted px-1">Note: {quote.note}</p>}

      {challans.length > 0 && (
        <div className="text-sm px-1">
          Challans:{" "}
          {challans.map((c) => (
            <a key={c.id} href={`/print/challan/${c.id}`} target="_blank" rel="noreferrer" className="font-bold text-brand underline mr-2">
              DC-{c.challan_no}
            </a>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <a href={`/print/quote/${quote.id}`} target="_blank" rel="noreferrer" className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
          <Printer size={17} aria-hidden /> Print / PDF
        </a>
        {quote.customer_phone ? (
          <a
            href={whatsappLink(quote.customer_phone, shareText)}
            target="_blank"
            rel="noreferrer"
            onClick={() => quote.status === "draft" && setStatus("sent")}
            className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2"
          >
            <MessageCircle size={17} aria-hidden /> WhatsApp
          </a>
        ) : (
          <span />
        )}
        {!closed && (
          <button onClick={() => setChallan(true)} className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
            <Truck size={17} aria-hidden /> Challan
          </button>
        )}
        {!closed && quote.status !== "accepted" && (
          <button onClick={() => setStatus("accepted")} className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
            <Check size={17} aria-hidden /> Agreed
          </button>
        )}
      </div>

      {!closed && (
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button onClick={() => setStatus("cancelled")} className="min-h-12 rounded-2xl bg-track font-bold text-nonveg flex items-center justify-center gap-2">
            <XCircle size={17} aria-hidden /> Cancel
          </button>
          <button onClick={() => router.push(`/pos?quote=${quote.id}`)} className="min-h-12 rounded-2xl bg-brand text-white font-bold flex items-center justify-center gap-2">
            <Receipt size={17} aria-hidden /> Convert to bill
          </button>
        </div>
      )}
      {quote.status === "billed" && quote.order_id && <p className="text-sm text-muted px-1">This quotation became a bill.</p>}

      {challan && (
        <ChallanSheet
          quoteId={quote.id}
          site={quote.site_address}
          title={`Q-${quote.quote_no}`}
          onClose={() => setChallan(false)}
          onDone={(cid) => {
            setChallan(false);
            load();
            window.open(`/print/challan/${cid}`, "_blank");
          }}
        />
      )}
    </div>
  );
}
