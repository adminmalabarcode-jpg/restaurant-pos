"use client";

import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { csvLine, downloadText } from "@/lib/csv";
import { Page, PageHead, Stat, btnLine, card } from "@/components/clinic/ui";
import { shareText, todayIn, type ShareRule } from "@/lib/clinic-data";

type Doc = { id: string; name: string; specialty: string; share_rule: ShareRule; share_value: number; patients: number; free_followups: number; consult: number; procedures: number; tests: number; total: number; share: number };
type Report = {
  patients_seen: number; new_patients: number; collected: number; bills: number; unpaid: number; unpaid_bills: number;
  exempt: number; taxable: number; tax: number; discount: number; methods: Record<string, number>;
  doctors: Doc[]; share_total: number;
  dispensed: number; bought_outside: number; top_medicines: { name: string; qty: number; amount: number }[];
  lab_ordered: number; lab_results: number; lab_waiting: number; lab_outside: number;
};
type Range = "today" | "month" | "last" | "custom";

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", credit: "Khata", other: "Other" };

export default function ClinicReportsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const today = todayIn(restaurant.time_zone);
  const [range, setRange] = useState<Range>("month");
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const [r, setR] = useState<Report | null>(null);

  function pick(k: Range) {
    setRange(k);
    if (k === "today") { setFrom(today); setTo(today); }
    if (k === "month") { setFrom(today.slice(0, 8) + "01"); setTo(today); }
    if (k === "last") {
      const d = new Date(today + "T00:00:00Z");
      const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
      setFrom(first.toISOString().slice(0, 10));
      setTo(last.toISOString().slice(0, 10));
    }
  }

  const load = useCallback(async () => {
    if (from > to) return;
    setR(null);
    const { data, error } = await supabase.rpc("clinic_report", { p_rid: restaurant.id, p_from: from, p_to: to });
    if (error) return toast(errorText(error), "error");
    setR(data as Report);
  }, [supabase, restaurant.id, from, to, toast]);
  useEffect(() => {
    load();
  }, [load]);

  function csv() {
    if (!r) return;
    const rows = [
      csvLine(["Clinic report", restaurant.name, `${from} to ${to}`]),
      csvLine([]),
      csvLine(["Doctor", "Specialty", "Patients", "Free follow-ups", "Consultation", "Procedures", "Tests", "Total", "Share rule", "Share"]),
      ...r.doctors.map((d) => csvLine([d.name, d.specialty, d.patients, d.free_followups, d.consult, d.procedures, d.tests, d.total, shareText(d), d.share])),
      csvLine([]),
      csvLine(["Patients seen", r.patients_seen]),
      csvLine(["New patients", r.new_patients]),
      csvLine(["Collected", r.collected]),
      csvLine(["Exempt services", r.exempt]),
      csvLine(["Taxable (medicines)", r.taxable]),
      csvLine(["GST", r.tax]),
      csvLine(["Discounts", r.discount]),
      ...Object.entries(r.methods).map(([k, v]) => csvLine([`Paid by ${METHOD[k] ?? k}`, v])),
      csvLine(["Unpaid (open bills now)", r.unpaid]),
      csvLine(["Doctor share due", r.share_total]),
    ];
    downloadText(`clinic-report-${from}-to-${to}.csv`, rows.join("\n"));
  }

  if (!can("reports")) {
    return (
      <Page>
        <PageHead title="Clinic reports" sub="You do not have permission to see reports." />
      </Page>
    );
  }

  return (
    <Page wide>
      <PageHead title="Clinic reports" sub="Worked out from paid bills, tokens, dispensing and lab orders for the dates you pick.">
        <button onClick={csv} disabled={!r} className={btnLine}><Download size={15} aria-hidden /> CSV</button>
      </PageHead>

      <div className="flex flex-wrap items-end gap-2">
        {([["today", "Today"], ["month", "This month"], ["last", "Last month"], ["custom", "Custom"]] as [Range, string][]).map(([k, l]) => (
          <button key={k} aria-pressed={range === k} onClick={() => pick(k)} className={`min-h-10 px-4 rounded-full text-sm font-bold ${range === k ? "bg-[#161616] text-white" : "bg-white"}`}>{l}</button>
        ))}
        {range === "custom" && (
          <>
            <label className="text-xs font-semibold text-muted flex flex-col gap-1">From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="min-h-10 rounded-xl border border-line px-2 bg-white text-ink" /></label>
            <label className="text-xs font-semibold text-muted flex flex-col gap-1">To<input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="min-h-10 rounded-xl border border-line px-2 bg-white text-ink" /></label>
          </>
        )}
      </div>

      {!r ? (
        <p className="text-sm text-muted">Working it out…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Stat label="Patients seen" value={String(r.patients_seen)} note="tokens marked done" />
            <Stat label="New patients" value={String(r.new_patients)} note="registered" />
            <Stat label="Collected" value={money(r.collected)} note={`${r.bills} paid bills`} />
            <Stat label="Unpaid now" value={money(r.unpaid)} note={`${r.unpaid_bills} open bills`} tone={r.unpaid > 0 ? "text-[#c2410c]" : "text-muted"} />
            <Stat label="Doctor share due" value={money(r.share_total)} note="by each doctor's rule" />
          </div>

          <section className={`${card} overflow-hidden`}>
            <h2 className="px-5 pt-4 pb-2 font-bold">Doctor-wise</h2>
            {r.doctors.length === 0 ? (
              <p className="px-5 pb-4 text-sm text-muted">No doctors yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="text-xs text-muted text-right">
                      <th scope="col" className="text-left px-5 py-2">Doctor</th><th scope="col">Patients</th><th scope="col">Free follow-ups</th><th scope="col">Consultation</th><th scope="col">Procedures</th><th scope="col">Tests</th><th scope="col">Total</th><th scope="col">Share rule</th><th scope="col" className="pr-5">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.doctors.map((d) => (
                      <tr key={d.id} className="border-t border-line text-right">
                        <td className="text-left px-5 py-3"><b>{d.name}</b><div className="text-xs text-muted">{d.specialty}</div></td>
                        <td>{d.patients}</td>
                        <td>{d.free_followups}</td>
                        <td>{money(Number(d.consult))}</td>
                        <td>{money(Number(d.procedures))}</td>
                        <td>{money(Number(d.tests))}</td>
                        <td className="font-bold">{money(Number(d.total))}</td>
                        <td className="text-xs">{shareText(d)}</td>
                        <td className="pr-5 font-bold">{money(Number(d.share))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="px-5 py-3 text-xs text-muted border-t border-line">Only paid bills count. Share rules are set on each doctor&apos;s page. “% after lab cost” leaves out tests.</p>
          </section>

          <div className="grid md:grid-cols-3 gap-3">
            <section className={`${card} p-5 flex flex-col gap-2 text-sm`}>
              <h2 className="font-bold">Collection</h2>
              <Line k="Services (exempt)" v={money(Number(r.exempt))} />
              <Line k="Medicines (taxable)" v={money(Number(r.taxable))} />
              <Line k="GST" v={money(Number(r.tax))} />
              <Line k="Discounts" v={money(Number(r.discount))} />
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-line">
                {Object.keys(r.methods).length === 0 ? <span className="text-xs text-muted">No payments in these dates.</span> : Object.entries(r.methods).map(([k, v]) => (
                  <span key={k} className="text-xs font-bold bg-sand rounded-full px-2.5 py-1">{METHOD[k] ?? k} {money(Number(v))}</span>
                ))}
              </div>
            </section>
            <section className={`${card} p-5 flex flex-col gap-2 text-sm`}>
              <h2 className="font-bold">Pharmacy</h2>
              <Line k="Prescriptions given" v={String(r.dispensed)} />
              <Line k="Lines bought outside" v={String(r.bought_outside)} />
              <div className="text-xs text-muted pt-1">Top medicines (paid bills)</div>
              {r.top_medicines.length === 0 ? <span className="text-xs text-muted">None yet.</span> : r.top_medicines.map((m) => (
                <Line key={m.name} k={`${m.name} × ${Number(m.qty)}`} v={money(Number(m.amount))} />
              ))}
            </section>
            <section className={`${card} p-5 flex flex-col gap-2 text-sm`}>
              <h2 className="font-bold">Lab</h2>
              <Line k="Tests ordered" v={String(r.lab_ordered)} />
              <Line k="Results given" v={String(r.lab_results)} />
              <Line k="Still waiting (now)" v={String(r.lab_waiting)} />
              <Line k="Sent to outside labs" v={String(r.lab_outside)} />
            </section>
          </div>
        </>
      )}
    </Page>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className="font-semibold">{v}</span></div>;
}
