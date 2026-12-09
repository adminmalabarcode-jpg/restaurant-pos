"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { SAMPLE_DOCTORS, rupees } from "@/lib/clinic";
import { DoctorAvatar, Page, PageHead, Pill, SampleNote, Section, Stat, Tabs, btnLine } from "@/components/clinic/ui";

const REV = { d1: { amt: 184000, pts: 142, lab: 21000 }, d2: { amt: 151000, pts: 88, lab: 33500 }, d3: { amt: 97000, pts: 176, lab: 4000 } } as Record<string, { amt: number; pts: number; lab: number }>;
const PCT: Record<string, number> = { d1: 0.4, d2: 0.5, d3: 0 };

export default function ClinicReportsPage() {
  const { toast } = useNotify();
  const [period, setPeriod] = useState<"today" | "week" | "month">("month");
  const total = Object.values(REV).reduce((s, r) => s + r.amt, 0);
  const max = Math.max(...Object.values(REV).map((r) => r.amt));

  return (
    <Page wide>
      <PageHead title="Reports" sub="Owner only">
        <Tabs label="Period" value={period} onChange={setPeriod} items={[["today", "Today"], ["week", "Week"], ["month", "Month"]]} />
        <button onClick={() => toast("Excel file downloading…", "info")} className={btnLine}><Download size={16} aria-hidden /> Export</button>
      </PageHead>
      <SampleNote what="reports" />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Collected" value={rupees(total)} note="+12% vs last month" tone="text-ok" />
        <Stat label="Patients seen" value="406" note="118 new · 288 returning" />
        <Stat label="Online bookings" value="31%" note="of all appointments" />
        <Stat label="No-shows" value="14" note="Reminders sent to all" />
        <Stat label="Dues pending" value={rupees(58500)} note="23 treatment balances" tone="text-warn-ink" />
      </div>

      <div className="flex flex-wrap gap-4 items-start">
        <Section title="Revenue by doctor" className="flex-[1_1_420px] min-w-0">
          {SAMPLE_DOCTORS.map((d) => {
            const r = REV[d.id];
            return (
              <div key={d.id} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <DoctorAvatar d={d} size={28} />
                  <span className="font-bold flex-1">{d.name}</span>
                  <span className="text-muted">{rupees(r.amt)} · {r.pts} patients</span>
                </div>
                <div className="h-3 rounded-full bg-sand overflow-hidden"><div className="h-3 rounded-full" style={{ width: `${(r.amt / max) * 100}%`, background: d.ink }} /></div>
              </div>
            );
          })}
        </Section>
        <Section title="Top procedures" className="flex-[1_1_340px] min-w-0">
          {[["Consultation", 312], ["Scaling & polishing", 64], ["Root canal", 38], ["Filling", 57], ["Braces adjustment", 41]].map(([n, c]) => (
            <div key={n} className="flex justify-between py-1.5 border-t border-line text-sm"><span>{n}</span><span className="text-muted">{c}</span></div>
          ))}
        </Section>
      </div>

      <Section title="Doctor share · payout for this month" right={<span className="text-xs text-muted">Lab cost taken out first where the rule says so</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted">
                <th scope="col" className="py-2">Doctor</th><th scope="col" className="py-2">Rule</th><th scope="col" className="py-2 text-right">Billed</th><th scope="col" className="py-2 text-right">Lab cost</th><th scope="col" className="py-2 text-right">Share</th><th scope="col" className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_DOCTORS.map((d) => {
                const r = REV[d.id];
                const share = PCT[d.id] * (r.amt - (d.id === "d2" ? r.lab : 0));
                return (
                  <tr key={d.id} className="border-t border-line">
                    <td className="py-2.5 font-bold">{d.name}</td>
                    <td className="py-2.5 text-muted">{d.share}</td>
                    <td className="py-2.5 text-right">{rupees(r.amt)}</td>
                    <td className="py-2.5 text-right">{rupees(r.lab)}</td>
                    <td className="py-2.5 text-right font-extrabold">{share ? rupees(share) : "—"}</td>
                    <td className="py-2.5">{share ? <Pill cls="bg-warn-soft text-warn-ink">To pay</Pill> : <Pill>No share</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
