"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, Printer, Trash2 } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { CLINIC_CATEGORIES, LOWER_TEETH, SAMPLE_PATIENTS, SAMPLE_RX, TOOTH_MARKS, UPPER_TEETH, clinicOf, type Rx, type ToothMark } from "@/lib/clinic";
import { Page, Pill, SampleNote, Section, Tabs, btnLine, btnMain, card, field, labelCls } from "@/components/clinic/ui";

export default function ConsultPage() {
  return (
    <Suspense>
      <Consult />
    </Suspense>
  );
}

function Consult() {
  const { settings } = useStaff();
  const { toast } = useNotify();
  const params = useSearchParams();
  const patient = SAMPLE_PATIENTS.find((p) => p.id === params.get("patient")) ?? SAMPLE_PATIENTS[0];
  const token = params.get("token") ?? "D-08";
  const cats = clinicOf(settings).categories;
  const panels = useMemo(() => {
    const list: [string, string][] = cats.map((c) => [c, CLINIC_CATEGORIES.find((x) => x.key === c)?.label ?? c]);
    if (!cats.includes("general")) list.push(["general", "Vitals"]);
    return list;
  }, [cats]);
  const [panel, setPanel] = useState<string>(panels[0][0]);
  const [rx, setRx] = useState<Rx[]>(SAMPLE_RX);
  const [complaint, setComplaint] = useState("Pain on lower left while chewing, 4 days");
  const [diagnosis, setDiagnosis] = useState<string[]>(["Irreversible pulpitis · 36", "Caries · 26"]);
  const [dx, setDx] = useState("");

  return (
    <Page wide>
      <header className={`${card} p-4 flex flex-wrap items-center gap-4`}>
        <Link href="/clinic/doctor" className="text-sm font-bold text-brand">← Queue</Link>
        <span className="size-12 rounded-full bg-[#FBE6CF] text-[#8A4307] grid place-items-center font-extrabold">
          {patient.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
        </span>
        <div className="flex-[1_1_240px] min-w-0">
          <h1 className="font-display text-xl font-extrabold">
            {patient.name} <span className="text-sm font-medium text-muted">· {patient.sex} · {patient.age} yrs · {patient.code}</span>
          </h1>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {patient.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy: {patient.allergy}</Pill>}
            {patient.alert && <Pill cls="bg-warn-soft text-warn-ink">{patient.alert}</Pill>}
            <Pill>Token {token} · Visit {patient.visits}</Pill>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/clinic/patients/${patient.id}`} className={btnLine}>History</Link>
          <button onClick={() => toast("Prescription sent to the printer.")} className={btnLine}><Printer size={16} aria-hidden /> Print Rx</button>
          <Link href={`/clinic/billing?patient=${patient.id}`} className={btnMain}>Finish &amp; send to billing</Link>
        </div>
      </header>

      <SampleNote what="consultations" />

      <div className="flex flex-wrap gap-4 items-start">
        <section aria-label="Specialty panel" className={`${card} p-4 md:p-5 flex-[999_1_640px] min-w-0 flex flex-col gap-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs label="Specialty" value={panel} onChange={setPanel} items={panels} />
            <span className="text-xs text-muted">Panels follow the clinic&apos;s categories</span>
          </div>
          {panel === "dental" && <ToothChart />}
          {panel === "eye" && <EyePanel />}
          {panel === "peds" && <PedsPanel />}
          {panel === "gyn" && <GynPanel />}
          {panel === "general" && <Vitals />}
          {!["dental", "eye", "peds", "gyn", "general"].includes(panel) && <OtherPanel cat={panel} />}
        </section>

        <aside className="flex-[1_1_340px] min-w-0 flex flex-col gap-4">
          <Section title="Complaint & diagnosis">
            <label className={labelCls}>
              Chief complaint
              <textarea value={complaint} onChange={(e) => setComplaint(e.target.value)} rows={2} className={`${field} py-2`} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {diagnosis.map((d) => (
                <button key={d} onClick={() => setDiagnosis(diagnosis.filter((x) => x !== d))} className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-[#E2EEEE] text-[#084F4F]" aria-label={`Remove ${d}`}>
                  {d} ×
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (dx.trim()) setDiagnosis([...diagnosis, dx.trim()]);
                setDx("");
              }}
              className="flex gap-2"
            >
              <label className="sr-only" htmlFor="dx">Add diagnosis</label>
              <input id="dx" value={dx} onChange={(e) => setDx(e.target.value)} placeholder="Add diagnosis" className={field} />
              <button className={btnLine} aria-label="Add diagnosis"><Plus size={16} /></button>
            </form>
          </Section>

          <Section title="Prescription" right={<button onClick={() => toast("Templates: RCT, extraction, scaling…", "info")} className="text-xs font-bold text-brand">Use template</button>}>
            {rx.map((r, i) => (
              <div key={i} className="rounded-xl ring-1 ring-line p-3 flex flex-col gap-2">
                <div className="flex gap-2 items-center">
                  <input aria-label="Medicine" value={r.drug} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, drug: e.target.value } : x)))} className={`${field} font-semibold`} />
                  <button aria-label="Remove medicine" onClick={() => setRx(rx.filter((_, j) => j !== i))} className="size-11 grid place-items-center rounded-xl hover:bg-sand text-muted"><Trash2 size={16} /></button>
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Pill>{r.dose}</Pill><Pill>{r.days}</Pill><Pill>{r.when}</Pill>
                </div>
              </div>
            ))}
            <button onClick={() => setRx([...rx, { drug: "", dose: "1-0-1", days: "3 days", when: "After food" }])} className={`${btnLine} w-full`}>
              <Plus size={16} aria-hidden /> Add medicine
            </button>
            <p className="text-xs text-muted">Prints with Malayalam timing. Goes to the pharmacy when it is switched on.</p>
          </Section>

          <section aria-label="Next visit" className="rounded-[20px] bg-[#0E1B22] text-white p-4 flex flex-col gap-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Next visit</div>
            <div className="font-bold">RCT sitting 2 · 36</div>
            <div className="flex flex-wrap gap-2">
              {["+3 days", "+1 week", "Pick date"].map((l, i) => (
                <button key={l} onClick={() => toast(`Next visit: ${l}`)} className={`min-h-10 px-3 rounded-xl text-sm ${i === 1 ? "bg-[#2BB3AE] text-[#062626] font-bold" : "ring-1 ring-white/25"}`}>{l}</button>
              ))}
            </div>
            <div className="text-xs text-[#A9BCC2]">WhatsApp reminder goes 1 day before.</div>
          </section>
        </aside>
      </div>
    </Page>
  );
}

function ToothChart() {
  const [tool, setTool] = useState<ToothMark>("caries");
  const [marks, setMarks] = useState<Record<number, ToothMark>>({ 26: "caries", 36: "rct", 46: "filled", 18: "missing", 11: "crown" });
  const mark = (n: number) => setMarks((m) => {
    const next = { ...m };
    if (next[n] === tool) delete next[n];
    else next[n] = tool;
    return next;
  });
  const row = (teeth: number[], upper: boolean) => (
    <div className="flex gap-1">
      {teeth.map((n, i) => {
        const st = TOOTH_MARKS[marks[n] ?? "healthy"];
        return (
          <button key={n} onClick={() => mark(n)} aria-label={`Tooth ${n}: ${st.label}`} className={`w-10 flex flex-col items-center gap-1 ${i === 8 ? "ml-3" : ""}`}>
            {upper && <span className="text-[11px] font-bold text-muted">{n}</span>}
            <span className={`w-9 h-11 ring-2 grid place-items-center text-[10px] font-extrabold ${upper ? "rounded-t-[10px] rounded-b-[14px]" : "rounded-t-[14px] rounded-b-[10px]"} ${st.cls}`}>{st.code}</span>
            {!upper && <span className="text-[11px] font-bold text-muted">{n}</span>}
          </button>
        );
      })}
    </div>
  );
  const plan = Object.entries(marks).map(([n, m]) => ({ tooth: n, what: TOOTH_MARKS[m].procedure, m }));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-muted">Marking:</span>
        {(Object.keys(TOOTH_MARKS) as (ToothMark | "healthy")[]).filter((k) => k !== "healthy").map((k) => (
          <button key={k} onClick={() => setTool(k as ToothMark)} aria-pressed={tool === k} className={`inline-flex items-center gap-1.5 min-h-9 px-3 rounded-full text-sm font-bold bg-white ring-2 ${tool === k ? "ring-ink" : "ring-line"}`}>
            <span className={`size-3 rounded ring-1 ${TOOTH_MARKS[k].cls}`} />{TOOTH_MARKS[k].label}
          </button>
        ))}
      </div>
      <div className="rounded-2xl bg-sand p-4 overflow-x-auto">
        <div className="min-w-[700px] flex flex-col items-center gap-2.5">
          <div className="text-[11px] font-bold tracking-wider text-muted">UPPER · patient&apos;s right ← → left</div>
          {row(UPPER_TEETH, true)}
          <div className="w-[92%] h-px bg-line" />
          {row(LOWER_TEETH, false)}
          <div className="text-[11px] font-bold tracking-wider text-muted">LOWER · FDI numbering · tap a tooth to mark</div>
        </div>
      </div>
      <div>
        <div className="flex items-baseline justify-between mb-1"><h3 className="font-bold">Treatment plan</h3><span className="text-xs text-muted">Built from the chart</span></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th scope="col" className="py-2">Tooth</th><th scope="col" className="py-2">Procedure</th><th scope="col" className="py-2">Stage</th><th scope="col" className="py-2 text-right">Fee</th></tr></thead>
            <tbody>
              {plan.map((p) => (
                <tr key={p.tooth} className="border-t border-line">
                  <td className="py-2.5 font-bold text-brand">{p.tooth}</td>
                  <td className="py-2.5">{p.what}</td>
                  <td className="py-2.5"><Pill cls={p.m === "rct" ? "bg-warn-soft text-warn-ink" : p.m === "crown" ? "bg-emerald-100 text-emerald-800" : "bg-sand text-ink-2"}>{p.m === "rct" ? "Sitting 1 of 3" : p.m === "crown" ? "Done" : "Planned"}</Pill></td>
                  <td className="py-2.5 text-right text-muted">From price list</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Grid({ fields }: { fields: [string, string][] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {fields.map(([l, v]) => (
        <label key={l} className={labelCls}>{l}<input defaultValue={v} className={field} /></label>
      ))}
    </div>
  );
}

function Vitals() {
  return (
    <>
      <h3 className="font-bold">Vitals</h3>
      <Grid fields={[["BP (mmHg)", "118/76"], ["Pulse (/min)", "78"], ["Temp (°F)", "98.4"], ["SpO₂ (%)", "98"], ["Weight (kg)", "56"], ["Height (cm)", "160"], ["Sugar (mg/dL)", ""], ["Resp. rate", "16"]]} />
      <label className={labelCls}>Examination notes<textarea rows={4} className={`${field} py-2`} placeholder="General examination, systemic findings" /></label>
    </>
  );
}

function EyePanel() {
  const eye = (side: string) => (
    <div className="rounded-2xl ring-1 ring-line p-3 flex flex-col gap-2">
      <div className="font-bold">{side}</div>
      <Grid fields={[["Vision (unaided)", "6/12"], ["Sphere", "-1.25"], ["Cylinder", "-0.50"], ["Axis", "180"]]} />
    </div>
  );
  return (
    <>
      <h3 className="font-bold">Visual acuity &amp; refraction</h3>
      <div className="grid md:grid-cols-2 gap-3">{eye("Right eye (OD)")}{eye("Left eye (OS)")}</div>
      <Grid fields={[["Near add", "+1.00"], ["IOP right", "16"], ["IOP left", "15"], ["PD (mm)", "62"]]} />
      <p className="text-xs text-muted">Prints as a spectacle prescription for the optician.</p>
    </>
  );
}

function PedsPanel() {
  return (
    <>
      <h3 className="font-bold">Growth</h3>
      <Grid fields={[["Weight (kg)", "14.2"], ["Height (cm)", "96"], ["Head circ. (cm)", "48"], ["Percentile", "50th"]]} />
      <h3 className="font-bold">Vaccinations</h3>
      <ul className="grid sm:grid-cols-2 gap-2">
        {[["DTP booster 1", "Given 12 Oct"], ["MMR 2", "Due 15 Dec"], ["Typhoid", "Due Jan"], ["Hepatitis A 2", "Due Mar"]].map(([v, s]) => (
          <li key={v} className="flex justify-between rounded-xl ring-1 ring-line px-3 py-2 text-sm"><span>{v}</span><span className={s.startsWith("Given") ? "text-ok font-bold" : "text-warn-ink font-bold"}>{s}</span></li>
        ))}
      </ul>
    </>
  );
}

function GynPanel() {
  return (
    <>
      <h3 className="font-bold">Pregnancy tracker</h3>
      <Grid fields={[["LMP", "2026-05-02"], ["EDD", "2027-02-06"], ["Weeks", "31 + 2"], ["G P L A", "G2 P1 L1 A0"]]} />
      <label className={labelCls}>Scan findings<textarea rows={3} className={`${field} py-2`} placeholder="Growth scan, liquor, placenta" /></label>
    </>
  );
}

function OtherPanel({ cat }: { cat: string }) {
  const c = CLINIC_CATEGORIES.find((x) => x.key === cat);
  return (
    <>
      <h3 className="font-bold">{c?.label}</h3>
      <ul className="flex flex-col gap-2">
        {c?.tools.map((t) => <li key={t} className="rounded-xl ring-1 ring-line px-3 py-2.5 text-sm">{t}</li>)}
      </ul>
      <label className={labelCls}>Findings<textarea rows={4} className={`${field} py-2`} /></label>
    </>
  );
}
