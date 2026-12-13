"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, todayLocal } from "@/lib/format";
import { loc } from "@/lib/locale";
import { hourLabel, METHOD_LABEL } from "@/lib/report-types";
import { DownloadBar } from "@/components/reports/DownloadBar";
import type { Cell } from "@/lib/xlsx";

export type PeriodMode = "week" | "month" | "quarter" | "year" | "custom";
type Group = "hour" | "day" | "month" | "quarter" | "year";

interface PeriodData {
  totals: { bills: number; subtotal: number; discount: number; tax: number; total: number; avg_bill: number };
  previous: { bills: number; total: number };
  payments: Record<string, number>;
  top_items: { name: string; unit: string | null; qty: number; amount: number }[];
  categories: { name: string; qty: number; amount: number }[];
  profit: { sales_with_cost: number; cost: number; sales_without_cost: number };
  buckets: { k: string; bills: number; sales: number; purchases: number }[];
  purchases: { bills: number; total: number; paid: number };
  suppliers: { name: string; bills: number; total: number }[];
  returns: { count: number; total: number };
  cancelled: { bills: number; total: number };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
const parts = (s: string) => s.split("-").map(Number) as [number, number, number];
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

/** Start and end of the period that contains `anchor`, `step` periods away. */
function rangeOf(mode: PeriodMode, anchor: string, step: number, fy: boolean): [string, string] {
  const [y, m, d] = parts(anchor);
  if (mode === "week") {
    const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday first
    const start = d - wd + step * 7;
    return [iso(y, m - 1, start), iso(y, m - 1, start + 6)];
  }
  if (mode === "month") return [iso(y, m - 1 + step, 1), iso(y, m + step, 0)];
  if (mode === "quarter") {
    const q = Math.floor((m - 1) / 3) + step;
    return [iso(y, q * 3, 1), iso(y, q * 3 + 3, 0)];
  }
  // year: calendar year, or April–March financial year
  if (fy) {
    const sy = (m >= 4 ? y : y - 1) + step;
    return [iso(sy, 3, 1), iso(sy + 1, 2, 31)];
  }
  return [iso(y + step, 0, 1), iso(y + step, 11, 31)];
}

function autoGroup(mode: PeriodMode, from: string, to: string): Group {
  if (mode === "week" || mode === "month") return "day";
  if (mode === "quarter" || mode === "year") return "month";
  const n = daysBetween(from, to);
  return n <= 1 ? "hour" : n <= 62 ? "day" : n <= 730 ? "month" : "quarter";
}

function label(k: string, g: Group, short = false) {
  if (g === "hour") return hourLabel(Number(k));
  if (g === "day") {
    const [y, m, d] = parts(k);
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return short ? `${d}` : `${wd} ${d} ${MONTHS[m - 1]}`;
  }
  if (g === "month") {
    const [y, m] = parts(k);
    return short ? MONTHS[m - 1] : `${MONTHS[m - 1]} ${y}`;
  }
  if (g === "quarter") {
    const [y, q] = k.split("-Q").map(Number);
    return `${MONTHS[(q - 1) * 3]}–${MONTHS[(q - 1) * 3 + 2]}${short ? "" : ` ${y}`}`;
  }
  return k;
}

/** Every bucket in the range, so empty days still show as zero. */
function allKeys(g: Group, from: string, to: string, have: string[]): string[] {
  const out: string[] = [];
  if (g === "hour") {
    if (!have.length) return [];
    const hs = have.map(Number);
    for (let h = Math.min(...hs); h <= Math.max(...hs); h++) out.push(pad(h));
    return out;
  }
  const [fy, fm, fd] = parts(from);
  const [ty, tm] = parts(to);
  if (g === "day") {
    const n = daysBetween(from, to);
    if (n > 400) return have;
    for (let i = 0; i < n; i++) out.push(iso(fy, fm - 1, fd + i));
    return out;
  }
  if (g === "month") {
    let y = fy;
    let m = fm;
    while (y < ty || (y === ty && m <= tm)) {
      out.push(`${y}-${pad(m)}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return out;
  }
  if (g === "quarter") {
    let y = fy;
    let q = Math.ceil(fm / 3);
    const tq = Math.ceil(tm / 3);
    while (y < ty || (y === ty && q <= tq)) {
      out.push(`${y}-Q${q}`);
      q += 1;
      if (q > 4) {
        q = 1;
        y += 1;
      }
    }
    return out;
  }
  for (let y = fy; y <= ty; y++) out.push(String(y));
  return out;
}

export function PeriodReport({ mode, bar }: { mode: PeriodMode; bar: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const today = todayLocal();
  const india = loc().code !== "AE";
  const [step, setStep] = useState(0);
  const [fy, setFy] = useState(india);
  const [custom, setCustom] = useState<[string, string]>([iso(...([parts(today)[0], parts(today)[1] - 1, 1] as [number, number, number])), today]);
  const [byHour, setByHour] = useState(false);
  const [data, setData] = useState<PeriodData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => setStep(0), [mode]);

  const [from, to] = mode === "custom" ? custom : rangeOf(mode, today, step, fy);
  const group: Group = byHour ? "hour" : autoGroup(mode, from, to);

  const load = useCallback(async () => {
    if (!from || !to || to < from) return;
    setLoading(true);
    const { data, error } = await supabase.rpc("period_report", { p_restaurant: restaurant.id, p_from: from, p_to: to, p_group: group });
    if (error) {
      setError(errorText(error));
      setData(null);
    } else {
      setError("");
      setData(data as PeriodData);
    }
    setLoading(false);
  }, [supabase, restaurant.id, from, to, group]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const map = new Map(data.buckets.map((b) => [b.k, b]));
    return allKeys(group, from, to, data.buckets.map((b) => b.k)).map((k) => ({
      k,
      bills: Number(map.get(k)?.bills ?? 0),
      sales: Number(map.get(k)?.sales ?? 0),
      purchases: Number(map.get(k)?.purchases ?? 0),
    }));
  }, [data, group, from, to]);

  const title =
    mode === "week" ? `${label(from, "day")} – ${label(to, "day")}`
    : mode === "month" ? label(from.slice(0, 7), "month")
    : mode === "quarter" ? `${label(`${from.slice(0, 4)}-Q${Math.ceil(parts(from)[1] / 3)}`, "quarter")}`
    : mode === "year" ? (fy ? `FY ${from.slice(0, 4)}–${to.slice(2, 4)} (Apr–Mar)` : from.slice(0, 4))
    : `${label(from, "day")} – ${label(to, "day")}`;

  const t = data?.totals;
  const prev = Number(data?.previous.total ?? 0);
  const change = prev > 0 && t ? ((Number(t.total) - prev) / prev) * 100 : null;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.sales, r.purchases)));
  const best = rows.reduce((b, r) => (r.sales > b.sales ? r : b), { k: "", sales: 0, bills: 0, purchases: 0 });
  const profit = data ? Number(data.profit.sales_with_cost) - Number(data.profit.cost) : 0;
  const margin = data && Number(data.profit.sales_with_cost) > 0 ? (profit / Number(data.profit.sales_with_cost)) * 100 : null;
  const payTotal = data ? Object.values(data.payments).reduce((s, v) => s + Number(v), 0) : 0;
  const catTotal = data ? data.categories.reduce((s, c) => s + Number(c.amount), 0) : 0;
  const future = mode !== "custom" && to >= today;

  function exportRows(): Cell[][] {
    if (!data) return [];
    const t = data.totals;
    return [
      [`Report ${from} to ${to}`],
      ["Net sales", Number(t.total)],
      ["Bills", Number(t.bills)],
      ["Average bill", Number(t.avg_bill)],
      ["Discounts", Number(t.discount)],
      [loc().taxName, Number(t.tax)],
      [],
      ["Period", "Bills", "Sales", "Purchases"],
      ...rows.map((r) => [label(r.k, group), r.bills, r.sales, r.purchases]),
      [],
      ["Paid by", "Amount"],
      ...Object.entries(data.payments).map(([m, v]) => [METHOD_LABEL[m] ?? m, Number(v)]),
      [],
      ["Item", "Qty", "Unit", "Amount"],
      ...data.top_items.map((i) => [i.name, Number(i.qty), i.unit, Number(i.amount)]),
      [],
      ["Category", "Qty", "Amount"],
      ...data.categories.map((c) => [c.name, Number(c.qty), Number(c.amount)]),
    ];
  }

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      {bar}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label="From" value={custom[0]} max={custom[1]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} className="min-h-11 rounded-full bg-white px-4 font-semibold" />
            <span className="text-muted">to</span>
            <input type="date" aria-label="To" value={custom[1]} min={custom[0]} max={today} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} className="min-h-11 rounded-full bg-white px-4 font-semibold" />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button aria-label="Previous" onClick={() => setStep(step - 1)} className="size-11 grid place-items-center rounded-full bg-white"><ChevronLeft size={18} /></button>
            <span className="min-w-[150px] text-center font-bold">{title}</span>
            <button aria-label="Next" disabled={future} onClick={() => setStep(step + 1)} className="size-11 grid place-items-center rounded-full bg-white disabled:opacity-40"><ChevronRight size={18} /></button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {mode === "year" && india && (
            <button onClick={() => setFy(!fy)} className="min-h-10 px-4 rounded-full bg-white text-sm font-bold">{fy ? "Show Jan–Dec" : "Show Apr–Mar"}</button>
          )}
          <button aria-pressed={byHour} onClick={() => setByHour(!byHour)} className={`min-h-10 px-4 rounded-full text-sm font-bold ${byHour ? "bg-ink text-white" : "bg-white"}`}>
            By hour of day
          </button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
      {loading && !data && <p className="text-muted">Loading report…</p>}

      {data && t && (
        <div className={`flex flex-col gap-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Net sales" value={money(t.total)} dark chip={change === null ? undefined : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(0)}% vs before`} good={change !== null && change >= 0} />
            <Kpi label="Bills" value={String(t.bills)} sub={`Average ${money(t.avg_bill)}`} />
            <Kpi label="Gross profit (est.)" value={margin === null ? "—" : money(profit)} sub={margin === null ? "Add cost prices to see profit" : `${margin.toFixed(1)}% margin`} />
            <Kpi label="Purchases" value={money(data.purchases.total)} sub={`${data.purchases.bills} bills · unpaid ${money(Number(data.purchases.total) - Number(data.purchases.paid))}`} />
            <Kpi label={`${loc().taxName} collected`} value={money(t.tax)} />
            <Kpi label="Discounts" value={money(t.discount)} />
            <Kpi label="Returns" value={money(data.returns.total)} sub={`${data.returns.count} credit notes`} />
            <Kpi label="Cancelled bills" value={`${data.cancelled.bills}`} sub={money(data.cancelled.total)} />
          </div>

          <section className="bg-white rounded-[24px] p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">{group === "hour" ? "Sales by hour of day" : group === "day" ? "Sales by day" : group === "month" ? "Sales by month" : group === "quarter" ? "Sales by quarter" : "Sales by year"}</h2>
              <div className="flex items-center gap-3 text-xs font-semibold text-muted">
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-ink-2" /> Sales</span>
                {Number(data.purchases.total) > 0 && <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[#fdba74]" /> Purchases</span>}
              </div>
            </div>
            {rows.length === 0 || Number(t.total) + Number(data.purchases.total) === 0 ? (
              <p className="text-sm text-muted">No sales in this period.</p>
            ) : (
              <>
                {best.sales > 0 && <p className="text-sm text-muted -mt-1">Best: <strong className="text-ink">{label(best.k, group)}</strong> · {money(best.sales)}</p>}
                <div>
                  <div className={`flex items-end h-52 border-b border-line ${rows.length > 20 ? "gap-0.5" : "gap-1.5"}`}>
                    {rows.map((r) => (
                      <div key={r.k} className="flex-1 min-w-0 h-full flex items-end justify-center gap-0.5" title={`${label(r.k, group)}: sales ${money(r.sales)}${r.purchases ? `, purchases ${money(r.purchases)}` : ""}`}>
                        <div className="w-full max-w-9 rounded-t-[6px]" style={{ height: `${r.sales ? Math.max(2, (r.sales / max) * 100) : 0}%`, background: r.k === best.k ? "var(--color-bright)" : "var(--color-ink-2)" }} />
                        {Number(data.purchases.total) > 0 && <div className="w-1/3 max-w-3 rounded-t-[4px] bg-[#fdba74]" style={{ height: `${r.purchases ? Math.max(2, (r.purchases / max) * 100) : 0}%` }} />}
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-1.5 pt-1.5">
                    {rows.map((r, i) => (
                      <span key={r.k} className="flex-1 min-w-0 text-center text-[10px] font-semibold text-muted">
                        {rows.length > 16 && i % Math.ceil(rows.length / 12) !== 0 ? "" : label(r.k, group, true)}
                      </span>
                    ))}
                  </div>
                </div>
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold text-ink-2">Show as table</summary>
                  <table className="w-full mt-2">
                    <thead>
                      <tr className="text-left text-muted text-xs">
                        <th className="font-semibold py-1">Period</th>
                        <th className="font-semibold py-1 text-right">Bills</th>
                        <th className="font-semibold py-1 text-right">Sales</th>
                        <th className="font-semibold py-1 text-right">Purchases</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.filter((r) => r.sales || r.purchases).map((r) => (
                        <tr key={r.k} className="border-t border-sand">
                          <td className="py-2 font-semibold">{label(r.k, group)}</td>
                          <td className="py-2 text-right">{r.bills}</td>
                          <td className="py-2 text-right font-bold">{money(r.sales)}</td>
                          <td className="py-2 text-right">{r.purchases ? money(r.purchases) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            )}
          </section>

          <div className="grid md:grid-cols-2 gap-3">
            <Card title="Sales by category">
              {data.categories.length === 0 && <Empty />}
              {data.categories.map((c) => (
                <Bar key={c.name} label={c.name} value={money(c.amount)} pct={catTotal ? (Number(c.amount) / catTotal) * 100 : 0} />
              ))}
            </Card>
            <Card title="Money received">
              {payTotal === 0 && <Empty />}
              {Object.entries(data.payments).map(([m, amt]) => (
                <Bar key={m} label={METHOD_LABEL[m] ?? m} value={money(amt)} pct={(Number(amt) / payTotal) * 100} />
              ))}
            </Card>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <Card title="Top products">
              {data.top_items.length === 0 ? (
                <Empty />
              ) : (
                <ul className="flex flex-col divide-y divide-sand">
                  {data.top_items.map((i, n) => (
                    <li key={i.name} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="size-7 rounded-full bg-sand grid place-items-center text-xs font-bold shrink-0">{n + 1}</span>
                      <span className="flex-1 min-w-0 font-semibold truncate">{i.name}</span>
                      <span className="text-muted whitespace-nowrap">{Number(i.qty)} {i.unit && i.unit !== "nos" ? i.unit : ""}</span>
                      <strong className="w-24 text-right whitespace-nowrap">{money(i.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Bought from">
              {data.suppliers.length === 0 ? (
                <p className="text-sm text-muted">No purchases in this period.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-sand">
                  {data.suppliers.map((s) => (
                    <li key={s.name} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="flex-1 min-w-0 font-semibold truncate">{s.name}</span>
                      <span className="text-muted whitespace-nowrap">{s.bills} bills</span>
                      <strong className="w-24 text-right whitespace-nowrap">{money(s.total)}</strong>
                    </li>
                  ))}
                </ul>
              )}
              {Number(data.profit.sales_without_cost) > 0 && (
                <p className="text-xs text-muted pt-2 border-t border-sand">
                  Profit leaves out {money(data.profit.sales_without_cost)} of sales from products without a cost price. It uses today&apos;s cost prices.
                </p>
              )}
            </Card>
          </div>

          <div>
            <DownloadBar name={`report-${from}-to-${to}`} rows={exportRows} />
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, chip, good, dark }: { label: string; value: string; sub?: string; chip?: string; good?: boolean; dark?: boolean }) {
  return (
    <div className={`rounded-[24px] p-4 md:p-5 flex flex-col gap-1.5 min-w-0 ${dark ? "bg-sidebar text-sidebar-fg" : "bg-white"}`}>
      <div className={`text-[13px] font-semibold ${dark ? "opacity-75" : "text-muted"}`}>{label}</div>
      <div className="text-[22px] md:text-[26px] leading-tight font-bold tracking-[-0.02em] truncate">{value}</div>
      {chip && <span className={`self-start text-xs font-bold rounded-full px-2.5 py-1 ${good ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEE2E2] text-[#991B1B]"}`}>{chip}</span>}
      {sub && <div className={`text-xs ${dark ? "opacity-75" : "text-muted"} truncate`}>{sub}</div>}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-[24px] p-5 flex flex-col gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-2 text-sm">
        <span className="font-semibold text-ink-2 truncate">{label}</span>
        <strong className="whitespace-nowrap">{value}</strong>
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
