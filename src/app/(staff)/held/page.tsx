"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, MessageCircle, Printer, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, shiftDate, timeAgo, todayLocal } from "@/lib/format";
import { intlPhone, zoneOffset } from "@/lib/locale";
import { ORDER_TYPE_LABEL, type Order } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { usePrintQueue } from "@/components/PrintQueue";
import { KITCHEN_BADGE, useKitchenStatus } from "@/lib/useKitchenStatus";
import { STYLIST_TINTS } from "@/lib/salon";

type Line = { name: string; qty: number; line_total: number };
type Pay = { method: string; amount: number };
type Row = Order & { table: { code: string } | null; order_items: Line[]; payments?: Pay[]; updated_at: string };
type Tab = "open" | "paid" | "cancelled";

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", credit: "Khata", online: "Online" };
const ini = (s: string | null) => (s ?? "W").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const minsSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));

/** Bills: open ones to collect, today's paid ones, today's cancelled ones. */
export default function BillsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast, confirm } = useNotify();
  const { enqueue, frame } = usePrintQueue();
  const kitchen = useKitchenStatus(restaurant.id);
  const [tab, setTab] = useState<Tab>("open");
  const [open, setOpen] = useState<Row[]>([]);
  const [done, setDone] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const today = todayLocal();
    const from = `${today}T00:00:00${zoneOffset(today)}`;
    const to = `${shiftDate(today, 1)}T00:00:00${zoneOffset(shiftDate(today, 1))}`;
    const [o, d] = await Promise.all([
      supabase.from("orders").select("*, table:dining_tables(code), order_items(name, qty, line_total)").eq("restaurant_id", restaurant.id).in("status", ["open", "held"]).is("stay_id", null).order("created_at", { ascending: true }),
      supabase.from("orders").select("*, table:dining_tables(code), order_items(name, qty, line_total), payments(method, amount)").eq("restaurant_id", restaurant.id).in("status", ["settled", "cancelled"]).gte("updated_at", from).lt("updated_at", to).order("updated_at", { ascending: false }).limit(200),
    ]);
    if (o.error || d.error) setError(errorText(o.error ?? d.error));
    setOpen((o.data ?? []) as Row[]);
    setDone((d.data ?? []) as Row[]);
    setLoading(false);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("open-bills")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .subscribe();
    const t = window.setInterval(load, 60_000);
    return () => {
      window.clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, [load, supabase, restaurant.id]);

  const paid = useMemo(() => done.filter((o) => o.status === "settled"), [done]);
  const cancelled = useMemo(() => done.filter((o) => o.status === "cancelled"), [done]);
  const toCollect = open.reduce((n, o) => n + Number(o.total), 0);
  const paidTotal = paid.reduce((n, o) => n + Number(o.total), 0);

  async function cancel(o: Row) {
    const ok = await confirm({
      title: `Cancel bill #${o.bill_no}?`,
      body: `${money(o.total)}${o.customer_name ? ` · ${o.customer_name}` : ""}. The bill stays in reports as cancelled. This cannot be undone.`,
      confirmLabel: "Cancel bill",
      cancelLabel: "Keep bill",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.rpc("cancel_order", { p_order_id: o.id });
    if (error) toast(errorText(error), "error", { title: "Bill not cancelled" });
    else {
      toast(`Bill #${o.bill_no} cancelled`, "warn");
      load();
    }
  }

  function payLink(o: Row) {
    if (!o.customer_phone) {
      toast("Add the client’s phone number to the bill to send a payment message.", "warn", { title: "Phone number needed" });
      return;
    }
    const upi = restaurant.upi_id ? `\nPay by UPI to ${restaurant.upi_id}: upi://pay?pa=${encodeURIComponent(restaurant.upi_id)}&pn=${encodeURIComponent(restaurant.name)}&am=${Number(o.total).toFixed(2)}&cu=INR` : "";
    const text = `Hi ${o.customer_name ?? ""}, your bill #${o.bill_no} at ${restaurant.name} is ${money(o.total)}.${upi}\nThank you!`;
    window.open(`https://wa.me/${intlPhone(o.customer_phone)}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    toast(`WhatsApp opened for ${o.customer_name ?? "the client"}. Tap send there; close the bill here when the money comes in.`, "info", { title: "Payment message ready" });
  }

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "open", label: "Open", n: open.length },
    { id: "paid", label: "Paid today", n: paid.length },
    { id: "cancelled", label: "Cancelled", n: cancelled.length },
  ];
  const summary = tab === "open" ? `${open.length} open · ${money(toCollect)} to collect` : tab === "paid" ? `${paid.length} paid today · ${money(paidTotal)}` : `${cancelled.length} cancelled today`;
  const href = (o: Row) => ((o as { patient_id?: string | null }).patient_id ? "/clinic/billing?tab=unpaid" : `/pos?order=${o.id}`);

  return (
    <div className="px-4 md:px-8 pt-4 md:pt-7 pb-8 flex flex-col gap-4 md:gap-5 max-w-[1200px] w-full mx-auto">
      <header className="mc-rise flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="font-display font-medium text-[28px] md:text-[40px] leading-[1.05] tracking-[-0.02em]">Bills</h1>
          <p className="mt-1.5 text-[13px] md:text-sm text-ink-2">{summary}</p>
        </div>
        <div role="tablist" aria-label="Which bills" className="w-full sm:w-auto grid grid-cols-3 sm:flex gap-1 bg-white p-1 rounded-2xl sm:rounded-full border border-line">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`h-10 px-3 sm:px-4 rounded-xl sm:rounded-full text-[13px] font-bold transition-colors ${tab === t.id ? "bg-sidebar text-white" : "text-ink-2"}`}>
              {t.label} <span className="opacity-65">{t.n}</span>
            </button>
          ))}
        </div>
      </header>

      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      {loading && <p className="text-muted">Loading…</p>}

      {!loading && tab === "open" && (
        <>
          {open.length > 0 && (
            <div className="mc-rise flex items-center gap-3 flex-wrap bg-sidebar text-[#f3ece3] rounded-[22px] px-5 py-4">
              <span className="size-2.5 rounded-full bg-bright mc-pulse" />
              <span className="flex-1 min-w-[200px] font-bold">{money(toCollect)} waiting to be paid on {open.length} bill{open.length === 1 ? "" : "s"}</span>
              <Link href="/pos" className="h-[42px] px-4 rounded-[14px] bg-bright text-on-bright font-extrabold text-[13px] flex items-center">New bill</Link>
            </div>
          )}
          {open.length === 0 ? (
            <p className="text-muted py-12 text-center bg-white rounded-[24px] border border-line">No open bills. Everything is paid. <Check size={16} className="inline text-ok" aria-hidden /></p>
          ) : (
            <section aria-label="Open bills" className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr))]">
              {open.map((o, i) => {
                const m = minsSince(o.created_at);
                const late = m >= 30;
                const title = o.customer_name ?? (o.order_type === "dine_in" && o.table ? `Table ${o.table.code}` : `Token #${o.token_no}`);
                return (
                  <article key={o.id} className={`mc-rise mc-lift bg-white rounded-[26px] p-[18px] flex flex-col gap-3.5 border ${late ? "border-[#FECACA]" : "border-line"}`} style={{ animationDelay: `${Math.min(i, 8) * 0.05}s` }}>
                    <div className="flex items-center gap-3">
                      <span className="size-[46px] shrink-0 rounded-[15px] grid place-items-center font-extrabold text-sidebar" style={{ background: STYLIST_TINTS[i % STYLIST_TINTS.length] }}>{ini(o.customer_name ?? title)}</span>
                      <div className="flex-1 min-w-0">
                        <div className="font-extrabold text-base truncate">{title}</div>
                        <div className="text-xs text-muted">Bill #{o.bill_no} · {ORDER_TYPE_LABEL[o.order_type]}{o.status === "held" ? " · held" : ""}</div>
                      </div>
                      <span className={`text-xs font-extrabold px-2.5 py-1 rounded-full ${late ? "bg-[#FDECEC] text-[#B91C1C]" : "bg-[#FEF3C7] text-[#8A5A00]"}`}>{timeAgo(o.created_at)}</span>
                    </div>
                    {kitchen[o.id] && <span className={`self-start rounded-full px-2 py-0.5 text-[11px] font-bold ${KITCHEN_BADGE[kitchen[o.id]].className}`}>{KITCHEN_BADGE[kitchen[o.id]].label}</span>}
                    <div className="bg-[#f8f4ee] rounded-2xl px-3.5 py-3 flex flex-col gap-1.5 text-[13px]">
                      {o.order_items.slice(0, 3).map((l, j) => (
                        <div key={j} className="flex justify-between gap-2"><span className="truncate">{l.name}{Number(l.qty) !== 1 ? ` × ${Number(l.qty)}` : ""}</span><span className="font-bold">{money(l.line_total)}</span></div>
                      ))}
                      {o.order_items.length > 3 && <div className="text-muted">+{o.order_items.length - 3} more</div>}
                      <div className="flex justify-between border-t border-line pt-2 mt-0.5 text-base font-extrabold"><span>To pay</span><span>{money(o.total)}</span></div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button onClick={() => payLink(o)} className="mc-tap h-11 rounded-[14px] bg-[#E9F7EE] text-[#15803D] font-bold text-[13px] flex items-center justify-center gap-1.5"><MessageCircle size={15} aria-hidden />Pay msg</button>
                      <button onClick={() => enqueue(`/print/bill/${o.id}?auto=1`)} className="mc-tap h-11 rounded-[14px] border border-line font-bold text-[13px] flex items-center justify-center gap-1.5"><Printer size={15} aria-hidden />Print</button>
                      <Link href={href(o)} className="mc-tap h-11 rounded-[14px] bg-brand text-white font-extrabold text-[13px] grid place-items-center">Take payment</Link>
                    </div>
                    {can("cancel_bill") && <button onClick={() => cancel(o)} className="self-end -mt-1 text-xs font-bold text-[#B91C1C] flex items-center gap-1"><X size={13} aria-hidden />Cancel bill</button>}
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}

      {!loading && tab !== "open" && (
        <section aria-label={tab === "paid" ? "Paid today" : "Cancelled today"} className="mc-rise bg-white border border-line rounded-[26px] px-4 md:px-5">
          {(tab === "paid" ? paid : cancelled).length === 0 && <p className="py-10 text-center text-muted">Nothing here yet today.</p>}
          {(tab === "paid" ? paid : cancelled).map((o, i) => {
            const methods = [...new Set((o.payments ?? []).filter((p) => Number(p.amount) > 0).map((p) => METHOD[p.method] ?? p.method))].join(" + ");
            return (
              <div key={o.id} className={`flex items-center gap-3 py-3 flex-wrap ${i ? "border-t border-line" : ""}`}>
                <span className={`size-7 rounded-[9px] grid place-items-center ${tab === "paid" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FDECEC] text-[#B91C1C]"}`}>{tab === "paid" ? <Check size={15} strokeWidth={3} aria-hidden /> : <X size={15} strokeWidth={3} aria-hidden />}</span>
                <span className="flex-1 min-w-[160px]">
                  <span className="block font-bold text-sm">{o.customer_name ?? (o.table ? `Table ${o.table.code}` : `Token #${o.token_no}`)}</span>
                  <span className="block text-xs text-muted">#{o.bill_no} · {new Date(o.updated_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}{methods ? ` · ${methods}` : ""}</span>
                </span>
                <span className={`w-24 text-right font-extrabold ${tab === "cancelled" ? "line-through text-muted" : ""}`}>{money(o.total)}</span>
                <button onClick={() => enqueue(`/print/bill/${o.id}?auto=1`)} aria-label={`Print bill ${o.bill_no}`} className="size-9 rounded-xl border border-line grid place-items-center"><Printer size={15} /></button>
              </div>
            );
          })}
        </section>
      )}
      {frame}
    </div>
  );
}
