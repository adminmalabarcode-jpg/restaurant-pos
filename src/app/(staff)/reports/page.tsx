"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { DownloadBar } from "@/components/reports/DownloadBar";
import type { Cell } from "@/lib/xlsx";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, prettyDay, shiftDate, timeOf, todayLocal } from "@/lib/format";
import { ORDER_TYPE_LABEL, type OrderType } from "@/lib/types";
import { hourLabel, METHOD_LABEL, type DayReport } from "@/lib/report-types";
import { usePrintQueue } from "@/components/PrintQueue";
import { PeriodReport, type PeriodMode } from "@/components/reports/PeriodReport";

const MODES: [PeriodMode | "day", string][] = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
  ["custom", "Custom"],
];

export default function ReportsPage() {
  const { can } = useStaff();
  const [mode, setMode] = useState<PeriodMode | "day">("day");
  if (!can("reports")) {
    return <p className="p-6 text-muted">You do not have permission to see reports. Ask the owner.</p>;
  }
  const bar = (
    <>
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">Reports</h1>
          <p className="text-sm text-ink-2 mt-1">Sales, money in and top services · download as PDF, Excel or CSV</p>
        </div>
      </header>
      <div role="tablist" aria-label="Report period" className="no-print mc-rise grid grid-cols-5 gap-1 p-1 bg-white border border-[#EAE2D7] rounded-[20px] md:rounded-full md:self-start">
        {MODES.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`min-h-10 px-2 md:px-5 rounded-2xl md:rounded-full text-[13px] font-bold transition-colors ${mode === k ? "bg-sidebar text-white" : "text-ink-2"}`}>
            {l}
          </button>
        ))}
      </div>
    </>
  );
  return mode === "day" ? <DayReportView bar={bar} /> : <PeriodReport mode={mode} bar={bar} />;
}

function DayReportView({ bar }: { bar: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const allowed = can("reports");
  const { enqueue, frame } = usePrintQueue();
  const today = todayLocal();
  const [day, setDay] = useState(today);
  const [report, setReport] = useState<DayReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("day_report", { p_restaurant: restaurant.id, p_day: day });
    if (error) {
      setError(errorText(error));
      setReport(null);
    } else {
      setError("");
      setReport(data as DayReport);
    }
    setLoading(false);
  }, [supabase, restaurant.id, day]);

  useEffect(() => {
    if (allowed) load();
  }, [load, allowed]);

  async function exportRows(): Promise<Cell[][]> {
    const { data, error } = await supabase.rpc("day_bills", { p_restaurant: restaurant.id, p_day: day });
    if (error) throw new Error(errorText(error));
    const bills = (data ?? []) as Record<string, string | number | null>[];
    const t = report?.totals;
    const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    return [
      [`Day report ${day}`],
      ...(t
        ? ([
            ["Net sales", Number(t.total)],
            ["Bills", Number(t.bills)],
            ["Average bill", Number(t.avg_bill)],
            ["Discounts", Number(t.discount)],
            [loc().taxName, Number(t.tax)],
          ] as Cell[][])
        : []),
      [],
      ["Paid by", "Amount"],
      ...Object.entries(report?.payments ?? {}).map(([m, v]) => [METHOD_LABEL[m] ?? m, Number(v)] as Cell[]),
      [],
      ["Item", "Qty", "Amount"],
      ...(report?.top_items ?? []).map((i) => [i.name, Number(i.qty), Number(i.amount)] as Cell[]),
      [],
      ["Bill no", "Time", "Type", "Table", "Subtotal", "Discount", loc().taxName, "Delivery", "Total", "Paid by"],
      ...bills.map((r) => [
        n(r.bill_no),
        timeOf(r.settled_at as string),
        ORDER_TYPE_LABEL[r.order_type as OrderType] ?? (r.order_type as string),
        r.table_code,
        n(r.subtotal),
        n(r.discount),
        n(r.tax),
        n(r.delivery_fee),
        n(r.total),
        r.paid_by,
      ]),
    ];
  }

  if (!allowed) {
    return <p className="p-6 text-muted">You do not have permission to see reports. Ask the owner.</p>;
  }

  const t = report?.totals;
  const payTotal = report ? Object.values(report.payments).reduce((s, v) => s + Number(v), 0) : 0;
  const maxHour = report ? Math.max(1, ...report.hours.map((h) => Number(h.total))) : 1;

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      {bar}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">Day-end report</h2>
        <div className="flex items-center gap-2">
          <button aria-label="Previous day" onClick={() => setDay(shiftDate(day, -1))} className="no-print size-11 grid place-items-center rounded-full bg-white border border-line">
            <ChevronLeft size={18} />
          </button>
          <input
            type="date"
            aria-label="Report date"
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="min-h-11 rounded-full bg-white px-4 font-semibold"
          />
          <button
            aria-label="Next day"
            disabled={day >= today}
            onClick={() => setDay(shiftDate(day, 1))}
            className="no-print size-11 grid place-items-center rounded-full bg-white border border-line disabled:opacity-40"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <p className="text-sm text-muted -mt-2">{prettyDay(day)}{day === today ? " · today so far" : ""}</p>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
      {loading && <p className="text-muted">Loading report…</p>}

      {report && t && !loading && (
        <>
          {report.open_now.bills > 0 && (
            <div className="bg-white rounded-[20px] p-4 text-sm flex items-center gap-3"><span className="size-2.5 rounded-full bg-bright shrink-0" /><span>
              <strong>{report.open_now.bills} bill{report.open_now.bills === 1 ? " is" : "s are"} still open</strong> ({money(report.open_now.total)}).
              Settle or cancel them before closing the day.</span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Net sales" value={money(t.total)} strong />
            <Stat label="Bills" value={String(t.bills)} />
            <Stat label="Average bill" value={money(t.avg_bill)} />
            <Stat label={`${loc().taxName} collected`} value={money(t.tax)} />
            <Stat label="Food sales (before GST)" value={money(t.subtotal)} />
            <Stat label="Discounts given" value={money(t.discount)} />
            <Stat label="Delivery charges" value={money(t.delivery_fee)} />
            <Stat label="Cancelled bills" value={`${report.cancelled.bills} · ${money(report.cancelled.total)}`} />
            {Number(report.returns?.count) > 0 && <Stat label="Returns (credit notes)" value={`${report.returns!.count} · ${money(Number(report.returns!.total))}`} />}
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <Card title="Money received">
              {payTotal === 0 && <Empty />}
              {Object.entries(report.payments).map(([m, amt]) => (
                <Bar key={m} label={METHOD_LABEL[m] ?? m} value={money(amt)} pct={(Number(amt) / payTotal) * 100} />
              ))}
            </Card>
            <Card title="By order type">
              {Object.keys(report.order_types).length === 0 && <Empty />}
              {Object.entries(report.order_types).map(([k, v]) => (
                <Bar
                  key={k}
                  label={`${ORDER_TYPE_LABEL[k as OrderType] ?? k} · ${v.bills} bills`}
                  value={money(v.total)}
                  pct={t.total ? (Number(v.total) / Number(t.total)) * 100 : 0}
                />
              ))}
            </Card>
          </div>

          <Card title="Sales by hour">
            {report.hours.length === 0 ? (
              <Empty />
            ) : (
              <>
              <div className="flex items-end gap-1 md:gap-2 h-48 pt-2 border-b border-line">
                {report.hours.map((h) => (
                  <div key={h.hour} className="flex flex-col items-center gap-1.5 min-w-0 flex-1 h-full justify-end">
                    <span className="text-[11px] font-semibold text-muted">{h.bills}</span>
                    <div
                      className="w-full max-w-10 rounded-t-[8px] rounded-b-[3px] origin-bottom animate-[mc-grow_.7s_cubic-bezier(.2,.8,.2,1)_both]"
                      style={{ height: `${Math.max(4, (Number(h.total) / maxHour) * 100)}%`, background: Number(h.total) === maxHour ? "var(--color-bright)" : "var(--color-ink-2)" }}
                      title={`${hourLabel(h.hour)}: ${money(h.total)}`}
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-1 md:gap-2">
                {report.hours.map((h, i) => <span key={h.hour} className="min-w-0 flex-1 text-center text-[10px] md:text-[11px] font-semibold text-muted">{report.hours.length > 10 && i % 2 ? "" : hourLabel(h.hour)}</span>)}
              </div>
              </>
            )}
          </Card>

          <Card title="Top selling items">
            {report.top_items.length === 0 ? (
              <Empty />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="font-normal py-1">Item</th>
                    <th className="font-normal py-1 text-right">Qty</th>
                    <th className="font-normal py-1 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {report.top_items.map((i) => (
                    <tr key={i.name} className="border-t border-sand">
                      <td className="py-2.5 font-semibold">{i.name}</td>
                      <td className="py-2.5 text-right font-bold">{i.qty}</td>
                      <td className="py-2.5 text-right">{money(i.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Shifts">
            {report.shifts.length === 0 && <p className="text-sm text-muted">No shift was opened this day.</p>}
            {report.shifts.map((s) => (
              <div key={s.id} className="flex flex-wrap justify-between gap-2 text-sm py-1.5 border-t border-line first:border-0">
                <span>
                  {timeOf(s.opened_at)} – {s.closed_at ? timeOf(s.closed_at) : "open now"}
                </span>
                {s.status === "closed" ? (
                  <span>
                    Expected {money(s.expected_cash)} · Counted {money(s.counted_cash)} ·{" "}
                    <strong className={Number(s.difference) < 0 ? "text-nonveg" : Number(s.difference) > 0 ? "text-blue-700" : "text-ok"}>
                      {Number(s.difference) === 0 ? "Matched" : `${Number(s.difference) > 0 ? "+" : ""}${money(s.difference)}`}
                    </strong>
                  </span>
                ) : (
                  <span className="text-muted">Opening cash {money(s.opening_cash)}</span>
                )}
              </div>
            ))}
          </Card>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => enqueue(`/print/day/${day}?auto=1`)} className="no-print flex items-center gap-2 h-12 px-4 rounded-2xl bg-white border border-line font-bold text-sm mc-tap">
              <Printer size={17} aria-hidden /> Receipt printer
            </button>
            <DownloadBar name={`day-report-${day}`} rows={exportRows} />
          </div>
        </>
      )}
      {frame}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-[24px] p-4 md:p-5 flex flex-col gap-2 min-w-0 ${strong ? "bg-sidebar text-sidebar-fg" : "bg-white"}`}>
      <div className={`text-[13px] font-semibold ${strong ? "opacity-75" : "text-muted"}`}>{label}</div>
      <div className="text-[22px] md:text-[28px] leading-tight font-bold tracking-[-0.02em] truncate">{value}</div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mc-rise bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span className="font-semibold text-ink-2">{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="h-2.5 rounded-full bg-sand overflow-hidden">
        <div className="h-full bg-bright rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

function Empty() {
  return <p className="text-sm text-muted">No sales yet.</p>;
}
