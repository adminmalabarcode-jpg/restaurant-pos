"use client";

import { useLabTests } from "@/lib/lab";
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Printer, Stethoscope, Trash2 } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { CLINIC_CATEGORIES, LOWER_TEETH, TOOTH_MARKS, UPPER_TEETH, clinicOf, type ToothMark } from "@/lib/clinic";
import { TOKEN_SELECT, ageText, todayIn, useDoctors, type PatientRow, type RxLine, type TokenRow, type VisitRow } from "@/lib/clinic-data";
import { PatientPicker } from "@/components/clinic/PatientPicker";
import { Empty, Page, Pill, Section, Tabs, btnLine, btnMain, card, field, labelCls } from "@/components/clinic/ui";

type Fields = Record<string, string>;

export default function ConsultPage() {
  return (
    <Suspense>
      <Consult />
    </Suspense>
  );
}

function Consult() {
  const { settings, restaurant, userId, can } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const tokenId = params.get("token");
  const patientParam = params.get("patient");
  const { doctors } = useDoctors(restaurant.id);
  const cats = clinicOf(settings).categories;

  const [token, setToken] = useState<TokenRow | null>(null);
  const [patient, setPatient] = useState<PatientRow | null | undefined>(undefined);
  const [last, setLast] = useState<VisitRow | null>(null);
  const [doctorId, setDoctorId] = useState("");
  const [complaint, setComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState<string[]>([]);
  const [dx, setDx] = useState("");
  const [vitals, setVitals] = useState<Fields>({});
  const [panel, setPanelFields] = useState<Fields>({});
  const [chart, setChart] = useState<Record<string, ToothMark>>({});
  const [notes, setNotes] = useState("");
  const [rx, setRx] = useState<RxLine[]>([]);
  const [nextVisit, setNextVisit] = useState("");
  const [nextNote, setNextNote] = useState("");
  const [busy, setBusy] = useState(false);
  const lab = useLabTests(restaurant.id);
  const [tests, setTests] = useState<string[]>([]);

  const panels = useMemo(() => {
    const list: [string, string][] = cats.map((c) => [c, CLINIC_CATEGORIES.find((x) => x.key === c)?.label ?? c]);
    if (!cats.includes("general")) list.push(["general", "Vitals"]);
    return list;
  }, [cats]);
  const [tab, setTab] = useState<string>("");
  const activeTab = tab || panels[0]?.[0] || "general";

  useEffect(() => {
    let alive = true;
    (async () => {
      let pid = patientParam;
      if (tokenId) {
        const { data } = await supabase.from("clinic_tokens").select(TOKEN_SELECT).eq("id", tokenId).maybeSingle();
        if (!alive) return;
        const t = data as unknown as TokenRow | null;
        setToken(t);
        if (t) { pid = t.patient_id; setDoctorId(t.doctor_id); setComplaint(t.reason === "Online booking" ? "" : t.reason); }
      }
      if (!pid) return setPatient(null);
      const [{ data: p }, { data: v }] = await Promise.all([
        supabase.from("clinic_patients").select("*").eq("id", pid).maybeSingle(),
        supabase.from("clinic_visits").select("*").eq("patient_id", pid).order("created_at", { ascending: false }).limit(1),
      ]);
      if (!alive) return;
      setPatient((p as PatientRow | null) ?? null);
      const lv = ((v ?? [])[0] as VisitRow | undefined) ?? null;
      setLast(lv);
      if (lv?.chart) setChart(lv.chart as Record<string, ToothMark>);
    })();
    return () => { alive = false; };
  }, [supabase, tokenId, patientParam]);

  useEffect(() => {
    if (doctorId || !doctors?.length) return;
    setDoctorId((doctors.find((d) => d.user_id === userId) ?? doctors[0]).id);
  }, [doctors, doctorId, userId]);

  async function save(print: boolean) {
    if (!patient) return;
    if (!can("prescribe")) return toast("Only doctors can save a consultation.", "error");
    setBusy(true);
    const { data: saved, error } = await supabase.from("clinic_visits").insert({
      restaurant_id: restaurant.id,
      patient_id: patient.id,
      doctor_id: doctorId || null,
      token_id: token?.id ?? null,
      complaint: complaint.trim(),
      diagnosis,
      vitals,
      chart,
      panel,
      rx: rx.filter((r) => r.drug.trim()),
      notes: notes.trim(),
      next_visit: nextVisit || null,
      next_note: nextNote.trim(),
    }).select("id").single();
    if (error) { setBusy(false); return toast(errorText(error), "error"); }
    if (tests.length) {
      const { error: tErr } = await supabase.rpc("clinic_order_tests", { p_patient: patient.id, p_visit: (saved as { id: string }).id, p_doctor: doctorId || null, p_items: tests });
      if (tErr) toast(`Consult saved, but the tests were not ordered: ${errorText(tErr)}`, "error");
    }
    if (token && token.status !== "done") await supabase.from("clinic_tokens").update({ status: "done", done_at: new Date().toISOString() }).eq("id", token.id);
    setBusy(false);
    toast(`Saved for ${patient.name}`);
    if (print) window.print();
    // Someone who can bill goes straight to the bill for this visit; a doctor goes back to the queue.
    if (can("billing") && !token) router.push(`/clinic/billing?patient=${patient.id}&visit=${(saved as { id: string }).id}`);
    else router.push(token ? "/clinic/doctor" : `/clinic/patients/${patient.id}`);
  }

  const addDays = (n: number) => setNextVisit(todayIn(restaurant.time_zone, n));

  if (patient === undefined) return <Page><div className={`${card} p-6 text-muted`}>Loading…</div></Page>;
  if (patient === null)
    return (
      <Page>
        <div className={`${card} p-5 max-w-lg w-full mx-auto flex flex-col gap-3`}>
          <h1 className="font-display text-xl font-extrabold">Start a consultation</h1>
          <p className="text-sm text-muted">Pick the patient. To consult from the queue, use “Start consult” on My patients.</p>
          <PatientPicker restaurantId={restaurant.id} onPick={(p) => router.replace(`/clinic/consult?patient=${p.id}`)} />
        </div>
      </Page>
    );

  return (
    <Page wide>
      <header className={`${card} p-4 flex flex-wrap items-center gap-4 print:shadow-none`}>
        <Link href={token ? "/clinic/doctor" : `/clinic/patients/${patient.id}`} className="text-sm font-bold text-brand print:hidden">← Back</Link>
        <div className="flex-[1_1_240px] min-w-0">
          <h1 className="font-display text-xl font-extrabold">{patient.name} <span className="text-sm font-medium text-muted">· {[ageText(patient), patient.code].filter(Boolean).join(" · ")}</span></h1>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {patient.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy: {patient.allergy}</Pill>}
            {patient.alert && <Pill cls="bg-warn-soft text-warn-ink">{patient.alert}</Pill>}
            {token && <Pill>Token {token.token}</Pill>}
            {last && <Pill>Last visit {new Date(last.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}{last.diagnosis[0] ? ` · ${last.diagnosis[0]}` : ""}</Pill>}
          </div>
        </div>
        <label className="text-sm font-semibold text-ink-2 print:hidden">
          <span className="sr-only">Doctor</span>
          <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={`${field} w-56`}>
            {(doctors ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button onClick={() => save(true)} disabled={busy} className={btnLine}><Printer size={16} aria-hidden /> Save &amp; print Rx</button>
          <button onClick={() => save(false)} disabled={busy} className={btnMain}>{busy ? "Saving…" : "Finish consult"}</button>
        </div>
      </header>

      <div className="flex flex-wrap gap-4 items-start">
        <section aria-label="Specialty panel" className={`${card} p-4 md:p-5 flex-[999_1_640px] min-w-0 flex flex-col gap-4 print:hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs label="Specialty" value={activeTab} onChange={setTab} items={panels} />
            <span className="text-xs text-muted">Panels follow the clinic&apos;s categories</span>
          </div>
          {activeTab === "dental" && <ToothChart marks={chart} onChange={setChart} />}
          {activeTab === "general" && (
            <>
              <h3 className="font-bold">Vitals</h3>
              <Grid value={vitals} onChange={setVitals} fields={["BP", "Pulse", "Temp °F", "SpO₂ %", "Weight kg", "Height cm", "Sugar mg/dL", "Resp. rate"]} />
            </>
          )}
          {activeTab === "eye" && (
            <>
              <h3 className="font-bold">Visual acuity &amp; refraction</h3>
              <Grid value={panel} onChange={setPanelFields} fields={["OD vision", "OD sphere", "OD cylinder", "OD axis", "OS vision", "OS sphere", "OS cylinder", "OS axis", "Near add", "IOP right", "IOP left", "PD mm"]} />
            </>
          )}
          {activeTab === "peds" && (
            <>
              <h3 className="font-bold">Growth &amp; vaccines</h3>
              <Grid value={panel} onChange={setPanelFields} fields={["Weight kg", "Height cm", "Head circ. cm", "Percentile", "Vaccine given", "Next vaccine due"]} />
            </>
          )}
          {activeTab === "gyn" && (
            <>
              <h3 className="font-bold">Pregnancy</h3>
              <Grid value={panel} onChange={setPanelFields} fields={["LMP", "EDD", "Weeks", "G P L A", "Fundal height", "FHR"]} />
            </>
          )}
          {!["dental", "general", "eye", "peds", "gyn"].includes(activeTab) && (
            <>
              <h3 className="font-bold">{CLINIC_CATEGORIES.find((c) => c.key === activeTab)?.label}</h3>
              <Grid value={panel} onChange={setPanelFields} fields={CLINIC_CATEGORIES.find((c) => c.key === activeTab)?.tools ?? []} />
            </>
          )}
          <label className={labelCls}>Examination notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={`${field} py-2`} maxLength={4000} /></label>
        </section>

        <aside className="flex-[1_1_340px] min-w-0 flex flex-col gap-4">
          <Section title="Complaint & diagnosis">
            <label className={labelCls}>Chief complaint<textarea value={complaint} onChange={(e) => setComplaint(e.target.value)} rows={2} className={`${field} py-2`} maxLength={2000} /></label>
            <div className="flex flex-wrap gap-1.5">
              {diagnosis.map((d) => (
                <button key={d} onClick={() => setDiagnosis(diagnosis.filter((x) => x !== d))} className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-[#E2EEEE] text-[#084F4F]" aria-label={`Remove ${d}`}>{d} ×</button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); if (dx.trim() && !diagnosis.includes(dx.trim())) setDiagnosis([...diagnosis, dx.trim()]); setDx(""); }} className="flex gap-2 print:hidden">
              <label className="sr-only" htmlFor="dx">Add diagnosis</label>
              <input id="dx" value={dx} onChange={(e) => setDx(e.target.value)} placeholder="Add diagnosis" className={field} maxLength={120} />
              <button className={btnLine} aria-label="Add diagnosis"><Plus size={16} /></button>
            </form>
          </Section>

          <Section title="Prescription">
            {rx.length === 0 && <p className="text-sm text-muted">No medicines yet.</p>}
            {rx.map((r, i) => (
              <div key={i} className="rounded-xl ring-1 ring-line p-3 flex flex-col gap-2">
                <div className="flex gap-2 items-center">
                  <input aria-label="Medicine" value={r.drug} placeholder="Medicine and strength" onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, drug: e.target.value } : x)))} className={`${field} font-semibold`} />
                  <button aria-label="Remove medicine" onClick={() => setRx(rx.filter((_, j) => j !== i))} className="size-11 shrink-0 grid place-items-center rounded-xl hover:bg-sand text-muted print:hidden"><Trash2 size={16} /></button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input aria-label="Dose" value={r.dose} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, dose: e.target.value } : x)))} className={`${field} text-sm min-h-9`} />
                  <input aria-label="Days" value={r.days} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, days: e.target.value } : x)))} className={`${field} text-sm min-h-9`} />
                  <input aria-label="When" value={r.when} onChange={(e) => setRx(rx.map((x, j) => (j === i ? { ...x, when: e.target.value } : x)))} className={`${field} text-sm min-h-9`} />
                </div>
              </div>
            ))}
            <div className="flex gap-2 print:hidden">
              <button onClick={() => setRx([...rx, { drug: "", dose: "1-0-1", days: "3 days", when: "After food" }])} className={`${btnLine} flex-1`}><Plus size={16} aria-hidden /> Add medicine</button>
              {last && last.rx.length > 0 && <button onClick={() => setRx(last.rx)} className={btnLine}>Repeat last</button>}
            </div>
          </Section>

          {lab.testItems.length > 0 && (
            <Section title="Order tests">
              <div className="flex flex-wrap gap-1.5">
                {lab.testItems.map((t) => {
                  const on = tests.includes(t.id);
                  return (
                    <button key={t.id} aria-pressed={on} onClick={() => setTests(on ? tests.filter((x) => x !== t.id) : [...tests, t.id])}
                      className={`h-9 px-3 rounded-full text-xs font-bold ${on ? "bg-[#f97316] text-[#161616]" : "bg-sand"}`}>
                      {t.name}
                    </button>
                  );
                })}
              </div>
              {tests.length > 0 && <p className="text-xs text-muted">Sent to the lab and added to the bill when you save.</p>}
            </Section>
          )}

          <section aria-label="Next visit" className="rounded-[20px] bg-[#0E1B22] text-white p-4 flex flex-col gap-2.5 print:hidden">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Next visit</div>
            <div className="flex flex-wrap gap-2">
              {([["+3 days", 3], ["+1 week", 7], ["+2 weeks", 14], ["+6 months", 182]] as [string, number][]).map(([l, n]) => (
                <button key={l} onClick={() => addDays(n)} className={`min-h-10 px-3 rounded-xl text-sm ${nextVisit === todayIn(restaurant.time_zone, n) ? "bg-[#2BB3AE] text-[#062626] font-bold" : "ring-1 ring-white/25"}`}>{l}</button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="date" aria-label="Next visit date" value={nextVisit} onChange={(e) => setNextVisit(e.target.value)} className="min-h-10 rounded-xl bg-white/10 px-3 text-sm text-white [color-scheme:dark]" />
              <input aria-label="For" value={nextNote} onChange={(e) => setNextNote(e.target.value)} placeholder="For: RCT sitting 2" className="min-h-10 rounded-xl bg-white/10 px-3 text-sm text-white placeholder:text-white/50" maxLength={200} />
            </div>
            <div className="text-xs text-[#A9BCC2]">Shows in Appointments under “Next visits this week”.</div>
          </section>
        </aside>
      </div>
      {!doctors?.length && <div className={card}><Empty icon={Stethoscope} text="Add a doctor in Doctors first." /></div>}
    </Page>
  );
}

function Grid({ fields, value, onChange }: { fields: string[]; value: Fields; onChange: (v: Fields) => void }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {fields.map((l) => (
        <label key={l} className={labelCls}>{l}<input value={value[l] ?? ""} onChange={(e) => onChange({ ...value, [l]: e.target.value })} className={field} maxLength={60} /></label>
      ))}
    </div>
  );
}

function ToothChart({ marks, onChange }: { marks: Record<string, ToothMark>; onChange: (m: Record<string, ToothMark>) => void }) {
  const [tool, setTool] = useState<ToothMark>("caries");
  const mark = (n: number) => {
    const next = { ...marks };
    if (next[n] === tool) delete next[n];
    else next[n] = tool;
    onChange(next);
  };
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
  const plan = Object.entries(marks).sort(([a], [b]) => Number(a) - Number(b));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-muted">Marking:</span>
        {(["caries", "filled", "rct", "crown", "missing"] as ToothMark[]).map((k) => (
          <button key={k} onClick={() => setTool(k)} aria-pressed={tool === k} className={`inline-flex items-center gap-1.5 min-h-9 px-3 rounded-full text-sm font-bold bg-white ring-2 ${tool === k ? "ring-ink" : "ring-line"}`}>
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
          <div className="text-[11px] font-bold tracking-wider text-muted">LOWER · FDI numbering · tap a tooth to mark, tap again to clear</div>
        </div>
      </div>
      {plan.length > 0 && (
        <div>
          <h3 className="font-bold mb-1">Treatment plan</h3>
          <ul className="text-sm">
            {plan.map(([n, m]) => (
              <li key={n} className="flex justify-between py-2 border-t border-line"><span><b className="text-brand">{n}</b> · {TOOTH_MARKS[m].procedure}</span><span className="text-muted">{TOOTH_MARKS[m].label}</span></li>
            ))}
          </ul>
          <p className="text-xs text-muted mt-1">The chart is kept with this visit and opens again next time.</p>
        </div>
      )}
    </>
  );
}
