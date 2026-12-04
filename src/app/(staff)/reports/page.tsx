"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, prettyDay, shiftDate, timeOf, todayLocal } from "@/lib/format";
import { ORDER_TYPE_LABEL, type OrderType } from "@/lib/types";
import { hourLabel, METHOD_LABEL, type DayReport } from "@/lib/report-types";
import { usePrintQueue } from "@/components/PrintQueue";

export default function ReportsPage() {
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

  async function downloadCsv() {
    const { data, error } = await supabase.rpc("day_bills", { p_restaurant: restaurant.id, p_day: day });
    if (error) return setError(errorText(error));
    const rows = (data ?? []) as Record<string, string | number | null>[];
    const head = ["Bill no", "Time", "Type", "Table", "Subtotal", "Discount", loc().taxName, "Delivery", "Total", "Paid by"];
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = rows.map((r) =>
      [
        r.bill_no,
        timeOf(r.settled_at as string),
        ORDER_TYPE_LABEL[r.order_type as OrderType] ?? r.order_type,
        r.table_code,
        r.subtotal,
        r.discount,
        r.tax,
        r.delivery_fee,
        r.total,
        r.paid_by,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sales-${day}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!allowed) {
    return <p className="p-6 text-muted">You do not have permission to see reports. Ask the owner.</p>;
  }

  const t = report?.totals;
  const payTotal = report ? Object.values(report.payments).reduce((s, v) => s + Number(v), 0) : 0;
  const maxHour = report ? Math.max(1, ...report.hours.map((h) => Number(h.total))) : 1;

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Day-end report</h1>
        <div className="flex items-center gap-2">
          <button aria-label="Previous day" onClick={() => setDay(shiftDate(day, -1))} className="size-11 grid place-items-center rounded-xl border border-line bg-white">
            <ChevronLeft size={18} />
          </button>
          <input
            type="date"
            aria-label="Report date"
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="min-h-11 rounded-xl border border-line bg-white px-3"
          />
          <button
            aria-label="Next day"
            disabled={day >= today}
            onClick={() => setDay(shiftDate(day, 1))}
            className="size-11 grid place-items-center rounded-xl border border-line bg-white disabled:opacity-40"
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
            <div className="bg-brand-soft border border-brand-line rounded-2xl p-3 text-sm">
              <strong>{report.open_now.bills} bill{report.open_now.bills === 1 ? " is" : "s are"} still open</strong> ({money(report.open_now.total)}).
              Settle or cancel them before closing the day.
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
              <div className="flex items-end gap-1.5 h-40 overflow-x-auto pt-2">
                {report.hours.map((h) => (
                  <div key={h.hour} className="flex flex-col items-center gap-1 min-w-9 h-full justify-end">
                    <span className="text-[10px] text-muted">{h.bills}</span>
                    <div
                      className="w-7 rounded-t-md bg-brand"
                      style={{ height: `${Math.max(4, (Number(h.total) / maxHour) * 100)}%` }}
                      title={`${hourLabel(h.hour)}: ${money(h.total)}`}
                    />
                    <span className="text-[11px] text-muted">{hourLabel(h.hour)}</span>
                  </div>
                ))}
              </div>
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
                    <tr key={i.name} className="border-t border-line">
                      <td className="py-1.5">{i.name}</td>
                      <td className="py-1.5 text-right font-semibold">{i.qty}</td>
                      <td className="py-1.5 text-right">{money(i.amount)}</td>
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
            <button onClick={() => enqueue(`/print/day/${day}?auto=1`)} className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-ink text-white font-semibold">
              <Printer size={18} /> Print day report
            </button>
            <button onClick={downloadCsv} className="flex items-center gap-2 min-h-11 px-4 rounded-xl border border-ink font-semibold">
              <Download size={18} /> Download bills (CSV)
            </button>
          </div>
        </>
      )}
      {frame}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ${strong ? "bg-ink text-white" : "bg-white border border-line"}`}>
      <div className={`text-xs ${strong ? "text-orange-200" : "text-muted"}`}>{label}</div>
      <div className="font-display text-xl font-bold mt-0.5">{value}</div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="h-2 rounded-full bg-sand overflow-hidden">
        <div className="h-full bg-brand rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

function Empty() {
  return <p className="text-sm text-muted">No sales yet.</p>;
}
