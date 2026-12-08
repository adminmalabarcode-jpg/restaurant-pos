"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FileSignature, ImageIcon, Lock, Upload } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { SAMPLE_PATIENTS, clinicOf, rupees } from "@/lib/clinic";
import { Page, Pill, SampleNote, Section, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";

type Tab = "overview" | "visits" | "files" | "bills" | "consent";

const VISITS = [
  { t: "RCT sitting 1 · 36", d: "08 Dec · Dr. Sana Kareem", dot: "bg-brand", notes: "Access opening, canals located. Temporary filling placed.", tags: ["Rx · 3 medicines", "Bill ₹3,358"] },
  { t: "Consultation", d: "01 Dec · Dr. Sana Kareem", dot: "bg-brand", notes: "Pain lower left. IOPA X-ray: deep caries 36 reaching pulp. Plan: RCT + crown.", tags: ["IOPA X-ray", "Consent signed"] },
  { t: "Braces wire change", d: "14 Nov · Dr. Rahul Nair", dot: "bg-[#6B5BD2]", notes: "Upper wire changed. Next adjustment in 4 weeks.", tags: ["Ortho stage 5 of 12"] },
  { t: "Scaling & polishing", d: "02 Sep · Dr. Arun Menon", dot: "bg-muted", notes: "Mild gingivitis. Recall set for 6 months.", tags: ["Recall · Mar"] },
  { t: "First visit", d: "12 Mar 2025 · Dr. Rahul Nair", dot: "bg-muted", notes: "Walk-in. Ortho assessment, photos and OPG taken.", tags: ["OPG", "Photos ×6"] },
];

export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const { can, settings } = useStaff();
  const addons = clinicOf(settings).addons;
  const p = SAMPLE_PATIENTS.find((x) => x.id === id) ?? SAMPLE_PATIENTS[0];
  const [tab, setTab] = useState<Tab>("overview");
  const medical = can("clinical");

  return (
    <Page>
      <header className={`${card} p-4 flex flex-wrap items-center gap-4`}>
        <span className="size-14 rounded-full bg-[#FBE6CF] text-[#8A4307] grid place-items-center font-extrabold text-lg">{p.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>
        <div className="flex-[1_1_240px] min-w-0">
          <h1 className="font-display text-2xl font-extrabold">{p.name}</h1>
          <div className="text-sm text-muted">{p.sex} · {p.age} yrs · {p.code} · +91 {p.phone} · Patient since {p.since}</div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {p.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy: {p.allergy}</Pill>}
            {p.alert && <Pill cls="bg-warn-soft text-warn-ink">Medical alert: {p.alert}</Pill>}
            {p.balance > 0 && <Pill cls="bg-brand-soft text-brand">Balance {rupees(p.balance)}</Pill>}
          </div>
        </div>
        <div className="flex gap-2">
          <Link href="/clinic/appointments" className={btnLine}>Book visit</Link>
          <Link href={`/clinic/billing?patient=${p.id}`} className={btnMain}>New bill</Link>
        </div>
      </header>

      <SampleNote what="patient records" />

      <Tabs label="Patient sections" value={tab} onChange={setTab} items={[["overview", "Overview"], ["visits", `Visits (${VISITS.length})`], ["files", "X-rays & photos"], ["bills", "Bills & payments"], ...(addons.consent ? ([["consent", "Consent forms"]] as [Tab, string][]) : [])]} />

      {!medical && (tab === "overview" || tab === "visits" || tab === "files") ? (
        <div className={`${card} p-6 flex items-center gap-3 text-muted`}>
          <Lock size={20} aria-hidden /> Medical notes are only for doctors and clinical staff. Ask the owner for &ldquo;Medical records&rdquo; rights.
        </div>
      ) : (
        <div className="flex flex-wrap gap-4 items-start">
          {(tab === "overview" || tab === "visits") && (
            <Section title="Visit timeline" className="flex-[999_1_480px] min-w-0">
              <ol>
                {VISITS.map((v) => (
                  <li key={v.t + v.d} className="flex gap-3">
                    <div className="flex flex-col items-center w-3.5 shrink-0">
                      <span className={`size-3 rounded-full mt-1 ${v.dot}`} />
                      <span className="flex-1 w-0.5 bg-line" />
                    </div>
                    <div className="flex-1 min-w-0 pb-5">
                      <div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{v.t}</span><span className="text-xs text-muted">{v.d}</span></div>
                      <p className="text-sm text-ink-2 mt-1">{v.notes}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2">{v.tags.map((g) => <Pill key={g}>{g}</Pill>)}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
          )}

          {(tab === "overview" || tab === "bills") && (
            <Section title="Active treatment · RCT + crown (36)" className="flex-[1_1_340px] min-w-0">
              <div className="flex justify-between text-xs text-muted"><span>Stage 1 of 4 done</span><span>Paid ₹3,500 of ₹12,500</span></div>
              <div className="h-2 rounded-full bg-sand overflow-hidden"><div className="h-2 w-[28%] bg-brand" /></div>
              {[["RCT sitting 1", "Done", "bg-emerald-100 text-emerald-800"], ["RCT sitting 2", "Next · 15 Dec", "bg-warn-soft text-warn-ink"], ["RCT sitting 3 & obturation", "Planned", "bg-sand text-ink-2"], ["Crown fitting", "Planned", "bg-sand text-ink-2"]].map(([n, s, c]) => (
                <div key={n} className="flex justify-between items-center text-sm py-1.5 border-t border-line"><span>{n}</span><Pill cls={c}>{s}</Pill></div>
              ))}
              <p className="text-xs text-muted">The patient pays per stage. The balance shows at the front desk on every visit.</p>
            </Section>
          )}

          {(tab === "overview" || tab === "files") && (
            <Section title="X-rays & photos" right={<button className="text-sm font-bold text-brand inline-flex items-center gap-1"><Upload size={14} aria-hidden /> Upload</button>} className="flex-[1_1_340px] min-w-0">
              <div className="grid grid-cols-3 gap-2">
                {["IOPA · 01 Dec", "OPG · Mar", "Smile photo"].map((f) => (
                  <div key={f} className="aspect-square rounded-xl bg-[#1B2C33] text-[#A9BCC2] text-[11px] p-2 flex flex-col justify-between"><ImageIcon size={18} aria-hidden />{f}</div>
                ))}
              </div>
            </Section>
          )}

          {tab === "bills" && (
            <Section title="Bills" className="flex-[999_1_480px] min-w-0">
              {[["SDC/24-25/0931", "08 Dec", "₹3,358", "UPI"], ["SDC/24-25/0874", "01 Dec", "₹750", "Cash"], ["SDC/24-25/0611", "14 Nov", "₹800", "Card"]].map(([n, d, a, m]) => (
                <div key={n} className="flex justify-between items-center py-2 border-t border-line text-sm"><span><span className="font-semibold">{n}</span><span className="block text-xs text-muted">{d} · {m}</span></span><span className="font-bold">{a}</span></div>
              ))}
            </Section>
          )}

          {tab === "consent" && (
            <Section title="Consent forms" className="flex-[999_1_480px] min-w-0">
              <div className="flex items-center gap-3 rounded-xl bg-brand-soft p-3 text-sm">
                <FileSignature size={20} className="text-brand" aria-hidden />
                <span className="flex-1">RCT &amp; crown · signed 01 Dec on the front-desk tablet</span>
                <button className="font-bold text-brand">View PDF</button>
              </div>
              <button className={btnLine}>Send a new form to sign</button>
            </Section>
          )}
        </div>
      )}
    </Page>
  );
}
