"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Download, FileCheck2, Info, Printer } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import { EMIRATES, vatPeriod } from "@/lib/locale";

interface VatData {
  emirate: string | null;
  trn: string | null;
  vat_registered: boolean;
  standard: { amount: number; vat: number };
  zero: number;
  exempt: number;
  out_of_scope: number;
  returns: { amount: number; vat: number; count: number };
  purchases: { amount: number; vat: number; other: number };
  bills: number;
  service_charge: number;
  municipality_fee: number;
  rolling_12m: number;
}

const MANDATORY = 375000;
const VOLUNTARY = 187500;
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function shift(from: string, months: number) {
  const d = new Date(`${from}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export default function VatPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings } = useStaff();
  const { toast } = useNotify();
  const len = settings.vat_period === "monthly" ? 1 : 3;
  const [anchor, setAnchor] = useState(() => new Date());
  const p = useMemo(() => vatPeriod(anchor, settings.vat_period ?? "quarterly", settings.vat_first_month ?? 1), [anchor, settings.vat_period, settings.vat_first_month]);
  const current = useMemo(() => vatPeriod(new Date(), settings.vat_period ?? "quarterly", settings.vat_first_month ?? 1), [settings.vat_period, settings.vat_first_month]);
  const [d, setD] = useState<VatData | null>(null);

  const load = useCallback(async () => {
    setD(null);
    const { data, error } = await supabase.rpc("vat_return", { p_restaurant: restaurant.id, p_from: p.from, p_to: p.to });
    if (error) return toast(errorText(error), "error");
    setD(data as VatData);
  }, [supabase, restaurant.id, p.from, p.to, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const emirate = EMIRATES.find((e) => e.key === (d?.emirate ?? restaurant.emirate));
  const box1 = d ? d.standard : { amount: 0, vat: 0 };
  const box8 = d ? { amount: box1.amount + d.zero + d.exempt, vat: box1.vat } : { amount: 0, vat: 0 };
  const box11 = d ? { amount: d.purchases.amount, vat: d.purchases.vat } : { amount: 0, vat: 0 };
  const payable = Math.round((box8.vat - box11.vat) * 100) / 100;

  // Due date of the last finished period (the one to file now).
  const lastDone = vatPeriod(shift(current.from, -1), settings.vat_period ?? "quarterly", settings.vat_first_month ?? 1);
  const dueIn = Math.ceil((new Date(`${lastDone.due}T23:59:59`).getTime() - Date.now()) / 86_400_000);

  async function csv() {
    const { data, error } = await supabase
      .from("orders")
      .select("bill_no, settled_at, customer_name, customer_gstin, subtotal, discount, service_charge, municipality_fee, tax, total")
      .eq("restaurant_id", restaurant.id)
      .eq("status", "settled")
      .gte("settled_at", `${p.from}T00:00:00+04:00`)
      .lte("settled_at", `${p.to}T23:59:59+04:00`)
      .order("bill_no");
    if (error) return toast(errorText(error), "error");
    const rows: (string | number)[][] = [
      [`VAT return ${p.from} to ${p.to}`, restaurant.name, `TRN ${restaurant.gstin ?? ""}`, emirate?.label ?? ""],
      [],
      ["Box", "Description", "Amount (AED)", "VAT (AED)"],
      [`1${emirate ? " (" + emirate.label + ")" : ""}`, "Standard rated supplies (after credit notes)", box1.amount.toFixed(2), box1.vat.toFixed(2)],
      ["4", "Zero rated supplies", (d?.zero ?? 0).toFixed(2), ""],
      ["5", "Exempt supplies", (d?.exempt ?? 0).toFixed(2), ""],
      ["8", "Totals", box8.amount.toFixed(2), box8.vat.toFixed(2)],
      ["9", "Standard rated expenses (purchases)", box11.amount.toFixed(2), box11.vat.toFixed(2)],
      ["11", "Totals", box11.amount.toFixed(2), box11.vat.toFixed(2)],
      ["14", "Payable tax for the period", "", payable.toFixed(2)],
      [],
      ["Bill no", "Date", "Customer", "Customer TRN", "Subtotal", "Discount", "Service charge", "Municipality fee", "VAT", "Total"],
      ...((data ?? []) as Record<string, string | number | null>[]).map((o) => [
        String(o.bill_no),
        new Date(String(o.settled_at)).toLocaleString("en-GB", { timeZone: restaurant.time_zone }),
        String(o.customer_name ?? ""),
        String(o.customer_gstin ?? ""),
        Number(o.subtotal).toFixed(2),
        Number(o.discount).toFixed(2),
        Number(o.service_charge).toFixed(2),
        Number(o.municipality_fee).toFixed(2),
        Number(o.tax).toFixed(2),
        Number(o.total).toFixed(2),
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `vat-${p.from}-${p.to}.csv`;
    a.click();
  }

  const missing = [
    !restaurant.vat_registered ? null : !restaurant.gstin ? "TRN" : null,
    !restaurant.emirate ? "emirate" : null,
  ].filter(Boolean) as string[];

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">VAT return</h1>
          <p className="text-sm text-muted">
            Figures for Form VAT 201 in EmaraTax{restaurant.gstin ? ` · TRN ${restaurant.gstin}` : ""}
          </p>
        </div>
        <div className="flex gap-2 no-print">
          <button onClick={csv} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white border border-line font-bold">
            <Download size={16} aria-hidden /> For accountant
          </button>
          <button onClick={() => window.print()} aria-label="Print" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
            <Printer size={18} />
          </button>
        </div>
      </div>

      {missing.length > 0 && (
        <div className="rounded-2xl bg-[#FDECEC] text-[#B42318] p-3 text-sm flex items-start gap-2">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden />
          <span>
            Add your {missing.join(" and ")} in <Link href="/settings" className="font-bold underline">Settings</Link>. They are needed on tax invoices and the return.
          </span>
        </div>
      )}

      {restaurant.vat_registered && (
        <div className={`rounded-2xl p-3 text-sm flex items-start gap-2 ${dueIn < 0 ? "bg-[#FDECEC] text-[#B42318]" : dueIn <= 10 ? "bg-[#FFF4DC] text-[#8A5A00]" : "bg-brand-soft text-brand"}`}>
          <CalendarClock size={18} className="shrink-0 mt-0.5" aria-hidden />
          <span>
            Return for {nice(lastDone.from)} – {nice(lastDone.to)} is due by <strong>{nice(lastDone.due)}</strong>
            {dueIn < 0 ? ` (${-dueIn} days late — file now to limit penalties)` : dueIn === 0 ? " (today)" : ` (${dueIn} days left)`}. File and pay in EmaraTax.
          </span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <button aria-label="Earlier period" onClick={() => setAnchor(shift(p.from, -len))} className="no-print size-10 grid place-items-center rounded-xl bg-white border border-line">
          <ChevronLeft size={18} />
        </button>
        <span className="flex-1 text-center font-bold">
          {nice(p.from)} – {nice(p.to)}
          {p.from === current.from ? " (now)" : ""}
        </span>
        <button aria-label="Later period" disabled={p.from >= current.from} onClick={() => setAnchor(shift(p.from, len))} className="no-print size-10 grid place-items-center rounded-xl bg-white border border-line disabled:opacity-40">
          <ChevronRight size={18} />
        </button>
      </div>

      {!d ? (
        <p className="text-center text-muted py-6">Working out…</p>
      ) : (
        <>
          <section className="bg-white border border-line rounded-2xl overflow-hidden">
            <h2 className="text-xs font-bold tracking-wider text-muted px-4 pt-4 pb-2">VAT ON SALES AND ALL OTHER OUTPUTS</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted border-b border-line">
                  <th className="font-semibold px-4 py-2 w-12">Box</th>
                  <th className="font-semibold py-2">Description</th>
                  <th className="font-semibold py-2 text-right">Amount</th>
                  <th className="font-semibold px-4 py-2 text-right">VAT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <BoxRow box={`1${emirate ? String.fromCharCode(97 + EMIRATES.indexOf(emirate)) : ""}`} label={`Standard rated supplies in ${emirate?.label ?? "your emirate"}`} amount={box1.amount} vat={box1.vat} strong />
                <BoxRow box="2" label="Tax refunds to tourists" note="Not used by this app" />
                <BoxRow box="3" label="Supplies subject to reverse charge" note="Enter from your records if any" />
                <BoxRow box="4" label="Zero rated supplies" amount={d.zero} />
                <BoxRow box="5" label="Exempt supplies" amount={d.exempt} />
                <BoxRow box="6" label="Goods imported into the UAE" note="From customs records" />
                <BoxRow box="8" label="Totals" amount={box8.amount} vat={box8.vat} strong />
              </tbody>
            </table>
            {d.returns.count > 0 && (
              <p className="px-4 py-2 text-xs text-muted border-t border-line">
                {d.returns.count} credit note{d.returns.count === 1 ? "" : "s"} ({money(d.returns.amount)} + VAT {money(d.returns.vat)}) already taken off.
              </p>
            )}
          </section>

          <section className="bg-white border border-line rounded-2xl overflow-hidden">
            <h2 className="text-xs font-bold tracking-wider text-muted px-4 pt-4 pb-2">VAT ON EXPENSES AND ALL OTHER INPUTS</h2>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                <BoxRow box="9" label="Standard rated expenses (your purchases with VAT)" amount={box11.amount} vat={box11.vat} />
                <BoxRow box="10" label="Supplies subject to reverse charge" note="Enter from your records if any" />
                <BoxRow box="11" label="Totals" amount={box11.amount} vat={box11.vat} strong />
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-muted border-t border-line">
              From supplier bills entered in Purchases with their tax invoice. Keep the supplier&apos;s tax invoice to claim this VAT.
            </p>
          </section>

          <section className="rounded-3xl bg-sidebar text-white p-5 flex flex-col gap-2">
            <div className="flex justify-between text-sm opacity-80"><span>Box 12 · Total VAT due</span><span>{money(box8.vat)}</span></div>
            <div className="flex justify-between text-sm opacity-80"><span>Box 13 · Recoverable VAT</span><span>{money(box11.vat)}</span></div>
            <div className="flex justify-between items-end pt-2 border-t border-white/20">
              <span className="font-semibold">Box 14 · {payable >= 0 ? "Payable to the FTA" : "Refund due to you"}</span>
              <span className="text-3xl font-extrabold text-sidebar-accent">{money(Math.abs(payable))}</span>
            </div>
          </section>

          <section className="bg-white border border-line rounded-2xl p-4 text-sm flex flex-col gap-1">
            <div className="flex justify-between"><span className="text-muted">Bills in this period</span><span className="font-semibold">{d.bills}</span></div>
            {d.service_charge > 0 && <div className="flex justify-between"><span className="text-muted">Service charge (included in box 1)</span><span className="font-semibold">{money(d.service_charge)}</span></div>}
            {d.municipality_fee > 0 && <div className="flex justify-between"><span className="text-muted">Municipality fee collected (pay to the municipality separately)</span><span className="font-semibold">{money(d.municipality_fee)}</span></div>}
            {d.purchases.other > 0 && <div className="flex justify-between"><span className="text-muted">Purchases without VAT (not in box 9)</span><span className="font-semibold">{money(d.purchases.other)}</span></div>}
          </section>

          {!restaurant.vat_registered && (
            <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-2">
              <h2 className="text-xs font-bold tracking-wider text-muted">VAT REGISTRATION WATCH</h2>
              <div className="flex justify-between text-sm"><span>Taxable sales, last 12 months</span><strong>{money(d.rolling_12m)}</strong></div>
              <div className="h-2.5 rounded-full bg-track overflow-hidden">
                <div className={`h-full rounded-full ${d.rolling_12m >= MANDATORY ? "bg-nonveg" : d.rolling_12m >= VOLUNTARY ? "bg-[#E8A100]" : "bg-ok"}`} style={{ width: `${Math.min(100, (d.rolling_12m / MANDATORY) * 100)}%` }} />
              </div>
              <p className="text-sm text-muted">
                {d.rolling_12m >= MANDATORY
                  ? "You have passed AED 375,000. VAT registration is required within 30 days — apply in EmaraTax, then add your TRN in Settings."
                  : d.rolling_12m >= VOLUNTARY
                    ? `You can register voluntarily (over AED 187,500). Registration becomes required at AED 375,000 — ${money(MANDATORY - d.rolling_12m)} to go.`
                    : `Registration is required once taxable sales pass AED 375,000 in 12 months (${money(MANDATORY - d.rolling_12m)} to go).`}
              </p>
            </section>
          )}

          <section className="rounded-2xl bg-sand p-4 text-sm flex flex-col gap-2">
            <h2 className="font-bold flex items-center gap-2"><FileCheck2 size={16} aria-hidden /> Before you file</h2>
            <ul className="list-disc pl-5 flex flex-col gap-1 text-muted">
              <li>Enter all supplier bills for the period in Purchases, with VAT.</li>
              <li>Settle or cancel every open bill; open bills are not counted.</li>
              <li>Check boxes 2, 3, 6 and 10 against your own records — the app does not track tourist refunds, imports or reverse charge.</li>
              <li>File and pay in EmaraTax by the 28th day after the period ends. Keep invoices and records for at least 5 years.</li>
            </ul>
            <p className="text-xs text-muted flex items-start gap-1.5">
              <Info size={14} className="shrink-0 mt-0.5" aria-hidden />
              These figures help you fill the return; your accountant or tax agent should check them before you submit.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function BoxRow({ box, label, amount, vat, note, strong }: { box: string; label: string; amount?: number; vat?: number; note?: string; strong?: boolean }) {
  return (
    <tr className={strong ? "font-bold" : ""}>
      <td className="px-4 py-2.5 text-muted">{box}</td>
      <td className="py-2.5 pr-2">
        {label}
        {note && <span className="block text-xs font-normal text-muted">{note}</span>}
      </td>
      <td className="py-2.5 text-right whitespace-nowrap">{amount !== undefined ? money(amount) : "—"}</td>
      <td className="px-4 py-2.5 text-right whitespace-nowrap">{vat !== undefined ? money(vat) : ""}</td>
    </tr>
  );
}
