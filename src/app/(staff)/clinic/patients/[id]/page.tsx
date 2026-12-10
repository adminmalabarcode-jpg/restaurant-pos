"use client";

import { LabResultCard } from "@/components/clinic/LabBits";
import { LAB_SELECT, type LabOrder } from "@/lib/lab";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CalendarPlus, Lock, Pencil, Stethoscope } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { TOKEN_LABEL, TOKEN_SELECT, ageText, clock12, niceDate, todayIn, useDoctors, type PatientRow, type TokenRow, type VisitRow } from "@/lib/clinic-data";
import { TOOTH_MARKS } from "@/lib/clinic";
import { Sheet } from "@/components/Sheet";
import { TokenSheet } from "@/components/clinic/TokenSheet";
import { Empty, Page, Pill, Section, Tabs, btnLine, btnMain, card, field, labelCls } from "@/components/clinic/ui";

type Tab = "visits" | "tokens" | "lab";

export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const today = todayIn(restaurant.time_zone);
  const { doctors } = useDoctors(restaurant.id, true);
  const [p, setP] = useState<PatientRow | null | undefined>(undefined);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [tab, setTab] = useState<Tab>("visits");
  const [editing, setEditing] = useState(false);
  const [booking, setBooking] = useState(false);
  const medical = can("clinical") || can("prescribe");
  const labOk = medical || can("lab");
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const loadLabs = useCallback(() => {
    if (!labOk) return;
    supabase.from("lab_orders").select(LAB_SELECT).eq("patient_id", id).neq("status", "cancelled").order("ordered_at", { ascending: false }).limit(100)
      .then(({ data }: { data: unknown }) => setLabs((data ?? []) as LabOrder[]));
  }, [supabase, id, labOk]);
  useEffect(() => {
    loadLabs();
  }, [loadLabs]);

  const load = useCallback(async () => {
    const [pp, tt, vv] = await Promise.all([
      supabase.from("clinic_patients").select("*").eq("id", id).maybeSingle(),
      supabase.from("clinic_tokens").select(TOKEN_SELECT).eq("patient_id", id).order("day", { ascending: false }).order("seq", { ascending: false }).limit(50),
      medical ? supabase.from("clinic_visits").select("*").eq("patient_id", id).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    ]);
    setP((pp.data as PatientRow | null) ?? null);
    setTokens((tt.data ?? []) as unknown as TokenRow[]);
    setVisits((vv.data ?? []) as VisitRow[]);
  }, [supabase, id, medical]);
  useEffect(() => {
    load();
  }, [load]);

  if (p === undefined) return <Page><div className={`${card} p-6 text-muted`}>Loading…</div></Page>;
  if (p === null) return <Page><div className={card}><Empty icon={Stethoscope} text="Patient not found." /></div></Page>;

  const docName = (did: string | null) => doctors?.find((d) => d.id === did)?.name ?? "";
  const upcoming = tokens.filter((t) => t.day >= today && !["done", "cancelled", "noshow"].includes(t.status));
  const chart = visits.find((v) => Object.keys(v.chart ?? {}).length > 0)?.chart ?? {};

  return (
    <Page>
      <header className={`${card} p-4 flex flex-wrap items-center gap-4`}>
        <span className="size-14 rounded-full bg-[#FBE6CF] text-[#8A4307] grid place-items-center font-extrabold text-lg">{p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>
        <div className="flex-[1_1_240px] min-w-0">
          <h1 className="font-display text-2xl font-extrabold">{p.name}</h1>
          <div className="text-sm text-muted">{[p.code, ageText(p), p.phone, `since ${new Date(p.created_at).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`].filter(Boolean).join(" · ")}</div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {p.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy: {p.allergy}</Pill>}
            {p.alert && <Pill cls="bg-warn-soft text-warn-ink">Medical alert: {p.alert}</Pill>}
            <Pill>{visits.length} visits</Pill>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setEditing(true)} className={btnLine}><Pencil size={15} aria-hidden /> Edit</button>
          <button onClick={() => setBooking(true)} disabled={!doctors?.length} className={btnLine}><CalendarPlus size={15} aria-hidden /> Book visit</button>
          {can("billing") && <Link href={`/clinic/billing?patient=${p.id}`} className={btnLine}>Bill</Link>}
          {can("prescribe") && <Link href={`/clinic/consult?patient=${p.id}`} className={btnMain}><Stethoscope size={16} aria-hidden /> Consult</Link>}
        </div>
      </header>

      {upcoming.length > 0 && (
        <div className="rounded-2xl bg-brand-soft px-4 py-3 text-sm">
          <b>Coming up:</b> {upcoming.map((t) => `${niceDate(t.day)} ${t.slot ? clock12(t.slot) : "walk-in"} · ${docName(t.doctor_id)} (${t.token})`).join(" · ")}
        </div>
      )}

      <Tabs label="Patient sections" value={tab} onChange={setTab} items={[["visits", `Visits (${visits.length})`], ["tokens", `Tokens & appointments (${tokens.length})`], ...(labOk ? ([["lab", `Lab (${labs.length})`]] as [Tab, string][]) : [])]} />

      {tab === "lab" && (
        <div className={`${card} p-4 grid gap-3 md:grid-cols-2`}>
          {labs.length === 0 ? <p className="text-sm text-muted">No tests ordered yet.</p> : labs.map((r) => <LabResultCard key={r.id} r={r} canSee={can("clinical")} onSeen={loadLabs} />)}
        </div>
      )}

      {tab === "visits" && (!medical ? (
        <div className={`${card} p-6 flex items-center gap-3 text-muted`}><Lock size={20} aria-hidden /> Medical notes are only for doctors and clinical staff.</div>
      ) : (
        <div className="flex flex-wrap gap-4 items-start">
          <Section title="Visit timeline" className="flex-[999_1_480px] min-w-0">
            {visits.length === 0 && <p className="text-sm text-muted">No consultations yet.</p>}
            <ol>
              {visits.map((v, i) => (
                <li key={v.id} className="flex gap-3">
                  <div className="flex flex-col items-center w-3.5 shrink-0">
                    <span className={`size-3 rounded-full mt-1 ${i === 0 ? "bg-brand" : "bg-muted"}`} />
                    <span className="flex-1 w-0.5 bg-line" />
                  </div>
                  <div className="flex-1 min-w-0 pb-5">
                    <div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{v.diagnosis.join(", ") || v.complaint || "Consultation"}</span><span className="text-xs text-muted">{new Date(v.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} · {docName(v.doctor_id)}</span></div>
                    {v.complaint && <p className="text-sm text-ink-2 mt-1">{v.complaint}</p>}
                    {v.notes && <p className="text-sm text-ink-2 mt-1">{v.notes}</p>}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {v.rx.length > 0 && <Pill>Rx · {v.rx.map((r) => r.drug).filter(Boolean).join(", ")}</Pill>}
                      {Object.entries(v.vitals ?? {}).filter(([, x]) => x).slice(0, 3).map(([k, x]) => <Pill key={k}>{k} {x}</Pill>)}
                      {v.next_visit && <Pill cls="bg-brand-soft text-brand">Next: {niceDate(v.next_visit)}{v.next_note ? ` · ${v.next_note}` : ""}</Pill>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
          {Object.keys(chart).length > 0 && (
            <Section title="Tooth chart (latest)" className="flex-[1_1_300px] min-w-0">
              {Object.entries(chart).map(([n, m]) => (
                <div key={n} className="flex justify-between text-sm py-1.5 border-t border-line"><span className="font-bold text-brand">{n}</span><span>{TOOTH_MARKS[m as keyof typeof TOOTH_MARKS]?.label ?? m}</span></div>
              ))}
            </Section>
          )}
        </div>
      ))}

      {tab === "tokens" && (
        <div className={`${card} overflow-x-auto`}>
          {tokens.length === 0 ? <Empty icon={CalendarPlus} text="No tokens yet." /> : (
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-muted bg-sand/60"><th scope="col" className="px-4 py-2.5">Day</th><th scope="col" className="py-2.5">Token</th><th scope="col" className="py-2.5">Doctor</th><th scope="col" className="py-2.5">Time</th><th scope="col" className="px-4 py-2.5">Status</th></tr></thead>
              <tbody>
                {tokens.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="px-4 py-2.5">{niceDate(t.day)}</td>
                    <td className="py-2.5 font-bold">{t.token}</td>
                    <td className="py-2.5">{docName(t.doctor_id)}</td>
                    <td className="py-2.5 text-muted">{t.slot ? clock12(t.slot) : "Walk-in"}{t.source === "online" ? " · online" : ""}</td>
                    <td className="px-4 py-2.5"><span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TOKEN_LABEL[t.status].cls}`}>{TOKEN_LABEL[t.status].label}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {editing && <EditPatient p={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); toast("Saved"); }} />}
      {booking && doctors && (
        <TokenSheet restaurantId={restaurant.id} doctors={doctors.filter((d) => d.active)} day={today} today={today} mode="appointment" taken={[]} presetPatient={p} onClose={() => setBooking(false)} onDone={() => { setBooking(false); load(); }} />
      )}
    </Page>
  );
}

function EditPatient({ p, onClose, onSaved }: { p: PatientRow; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [f, setF] = useState({ name: p.name, phone: p.phone ?? "", sex: p.sex ?? "", age: p.age_years?.toString() ?? "", allergy: p.allergy, alert: p.alert, notes: p.notes });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    if (!f.name.trim()) return toast("Enter a name.", "error");
    const age = f.age.trim() ? Number(f.age) : null;
    if (age != null && (!Number.isInteger(age) || age < 0 || age > 130)) return toast("Age must be 0 to 130.", "error");
    setBusy(true);
    const { error } = await supabase.from("clinic_patients").update({ name: f.name.trim(), phone: f.phone.trim() || null, sex: f.sex || null, age_years: age, allergy: f.allergy.trim(), alert: f.alert.trim(), notes: f.notes.trim() }).eq("id", p.id);
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    onSaved();
  }
  return (
    <Sheet title={`Edit ${p.code}`} onClose={onClose}>
      <label className={labelCls}>Name<input value={f.name} onChange={set("name")} className={field} maxLength={80} /></label>
      <div className="grid grid-cols-3 gap-2">
        <label className={`${labelCls} col-span-1`}>Mobile<input value={f.phone} onChange={set("phone")} inputMode="tel" className={field} /></label>
        <label className={labelCls}>Sex<select value={f.sex} onChange={set("sex")} className={field}><option value="">—</option><option value="F">F</option><option value="M">M</option><option value="O">Other</option></select></label>
        <label className={labelCls}>Age<input value={f.age} onChange={set("age")} inputMode="numeric" className={field} /></label>
      </div>
      <label className={labelCls}>Allergy<input value={f.allergy} onChange={set("allergy")} className={field} maxLength={200} /></label>
      <label className={labelCls}>Medical alert<input value={f.alert} onChange={set("alert")} className={field} maxLength={200} /></label>
      <label className={labelCls}>Notes<textarea value={f.notes} onChange={set("notes")} rows={3} className={`${field} py-2`} maxLength={2000} /></label>
      <button onClick={save} disabled={busy} className={btnMain}>{busy ? "Saving…" : "Save"}</button>
    </Sheet>
  );
}
