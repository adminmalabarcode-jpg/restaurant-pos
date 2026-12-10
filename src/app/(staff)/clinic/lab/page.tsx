"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, Paperclip, Plus, Printer, Trash2 } from "lucide-react";
import { WhatsAppResult } from "@/components/clinic/LabBits";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { Page, PageHead, Pill, Tabs, btnLine, btnMain, card, field, labelCls } from "@/components/clinic/ui";
import { Sheet } from "@/components/Sheet";
import { PatientPicker } from "@/components/clinic/PatientPicker";
import { useDoctors, type PatientRow } from "@/lib/clinic-data";
import { LAB_SELECT, LAB_STATUS, flagOf, rangeText, useLabTests, type LabOrder, type LabParam, type LabResult, type LabStatus } from "@/lib/lab";
import type { MenuItem } from "@/lib/types";

type Tab = "ordered" | "sample" | "sent" | "result" | "tests";

export default function LabPage() {
  const { restaurant, can } = useStaff();
  const supabase = supabaseBrowser();
  const [tab, setTab] = useState<Tab>("ordered");
  const [rows, setRows] = useState<LabOrder[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [entering, setEntering] = useState<LabOrder | null>(null);
  const [ordering, setOrdering] = useState(false);
  const lab = useLabTests(restaurant.id);
  const allowed = can("lab") || can("clinical");

  const load = useCallback(async () => {
    const { data } = await supabase.from("lab_orders").select(LAB_SELECT).eq("restaurant_id", restaurant.id).in("status", ["ordered", "sample", "sent", "result"]).order("ordered_at", { ascending: false }).limit(500);
    const all = (data ?? []) as unknown as LabOrder[];
    const c: Record<string, number> = {};
    for (const r of all) c[r.status] = (c[r.status] ?? 0) + 1;
    setCounts(c);
    setRows(all);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
    const ch = supabase.channel(`lab-${restaurant.id}`).on("postgres_changes", { event: "*", schema: "public", table: "lab_orders", filter: `restaurant_id=eq.${restaurant.id}` }, () => load()).subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, supabase, restaurant.id]);

  if (!allowed && !can("billing")) {
    return (
      <Page>
        <PageHead title="Lab" sub="You do not have permission to use the lab." />
      </Page>
    );
  }

  const shown = (rows ?? []).filter((r) => r.status === tab);

  return (
    <Page wide>
      <PageHead title="Lab" sub="Tests the doctor orders in the consult come here. Each moves Ordered → Sample taken → Result in → Seen by doctor.">
        <button onClick={() => setOrdering(true)} className={btnMain}><Plus size={16} aria-hidden /> Order a test</button>
      </PageHead>
      <Tabs
        value={tab}
        onChange={setTab}
        label="Lab"
        items={[
          ["ordered", `Ordered${counts.ordered ? ` · ${counts.ordered}` : ""}`],
          ["sample", `Sample taken${counts.sample ? ` · ${counts.sample}` : ""}`],
          ["sent", `Sent outside${counts.sent ? ` · ${counts.sent}` : ""}`],
          ["result", `Results in${counts.result ? ` · ${counts.result}` : ""}`],
          ["tests", "Tests list"],
        ]}
      />
      {tab === "tests" ? (
        <TestsList lab={lab} />
      ) : rows === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className={`${card} p-6 text-sm text-muted`}>{tab === "result" ? "No results waiting for the doctor." : "Nothing here."}</p>
      ) : (
        <section className={`${card} overflow-hidden`}>
          <ul className="divide-y divide-line">
            {shown.map((r) => (
              <Row key={r.id} r={r} allowed={allowed} onEnter={() => setEntering(r)} onDone={load} />
            ))}
          </ul>
          <p className="px-4 py-3 text-xs text-muted border-t border-line">Ordering a test adds it to the patient&apos;s unpaid bill straight away, so it is charged even if the result comes later.</p>
        </section>
      )}
      {entering && (
        <ResultSheet
          order={entering}
          params={entering.item_id ? lab.tests[entering.item_id]?.params ?? [] : []}
          onClose={() => setEntering(null)}
          onDone={() => {
            setEntering(null);
            load();
          }}
        />
      )}
      {ordering && (
        <OrderSheet
          tests={lab.testItems}
          onClose={() => setOrdering(false)}
          onDone={() => {
            setOrdering(false);
            load();
          }}
        />
      )}
    </Page>
  );
}

function Row({ r, allowed, onEnter, onDone }: { r: LabOrder; allowed: boolean; onEnter: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  async function move(status: LabStatus) {
    const { error } = await supabase.rpc("lab_update", { p_id: r.id, p_patch: { status } });
    if (error) return toast(errorText(error), "error");
    onDone();
  }
  async function cancel() {
    const ok = await confirm({ title: `Cancel ${r.name} for ${r.patient?.name}?`, body: "The test stays on the bill until you remove it there.", confirmLabel: "Cancel test", danger: true });
    if (ok) move("cancelled");
  }
  const time = new Date(r.ordered_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <li className="px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
      <div className="flex-1 min-w-[160px]">
        <div className="font-semibold">{r.patient?.name}</div>
        <div className="text-xs text-muted">{r.patient?.code} · {time}</div>
      </div>
      <div className="flex-1 min-w-[160px]">
        <div className="font-semibold">{r.name}</div>
        <div className="text-xs text-muted">{r.doctor?.name ?? "—"} · {r.where_done === "outside" ? `Outside${r.lab_name ? ` · ${r.lab_name}` : ""}` : "In clinic"}</div>
      </div>
      <Pill cls={LAB_STATUS[r.status].cls}>{LAB_STATUS[r.status].label}</Pill>
      {allowed && (
        <div className="flex gap-1.5">
          {r.status === "ordered" && (r.where_done === "outside" ? <button onClick={() => move("sent")} className={btnLine}>Sent to lab</button> : <button onClick={() => move("sample")} className={btnLine}>Sample taken</button>)}
          {(r.status === "sample" || r.status === "sent") && <button onClick={onEnter} className={btnMain}>{r.where_done === "outside" ? "Attach report" : "Enter result"}</button>}
          {r.status === "result" && (
            <>
              <a href={`/print/lab/${r.id}`} target="_blank" rel="noreferrer" className={btnLine} aria-label="Print report"><Printer size={15} /></a>
              <WhatsAppResult r={r} />
              <button onClick={onEnter} className={btnLine}>Edit</button>
            </>
          )}
          {r.status !== "result" && <button onClick={cancel} aria-label={`Cancel ${r.name}`} className="size-10 grid place-items-center rounded-full hover:bg-sand text-muted"><Trash2 size={15} /></button>}
        </div>
      )}
    </li>
  );
}

function ResultSheet({ order, params, onClose, onDone }: { order: LabOrder; params: LabParam[]; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const start: LabResult[] = params.length
    ? params.map((p) => {
        const had = order.results.find((x) => x.name === p.name);
        return { name: p.name, unit: p.unit, low: p.low, high: p.high, value: had?.value ?? "", flag: had?.flag ?? "" };
      })
    : order.results.length
      ? order.results
      : [{ name: "Result", value: "", flag: "" }];
  const [results, setResults] = useState<LabResult[]>(start);
  const [note, setNote] = useState(order.note);
  const [file, setFile] = useState<string | null>(order.file_path);
  const [busy, setBusy] = useState(false);

  async function upload(f: File | undefined) {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast("The file is over 10 MB.", "error");
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
    const path = `${restaurant.id}/${order.patient_id}/${crypto.randomUUID()}.${ext}`;
    setBusy(true);
    const { error } = await supabase.storage.from("lab-reports").upload(path, f, { contentType: f.type || undefined });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    setFile(path);
    toast("Report attached");
  }

  async function save() {
    const filled = results.filter((r) => r.value.trim()).map((r) => ({ ...r, flag: flagOf(r.value, r.low, r.high) }));
    if (!filled.length && !file) return toast("Enter a result or attach the report.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("lab_update", { p_id: order.id, p_patch: { status: "result", results: filled, note: note.trim(), file_path: file } });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Result saved · ${order.doctor?.name ?? "the doctor"} sees it under New results`);
    onDone();
  }

  async function viewFile() {
    if (!file) return;
    const w = window.open("", "_blank");
    const { data } = await supabase.storage.from("lab-reports").createSignedUrl(file, 300);
    if (data?.signedUrl && w) w.location.href = data.signedUrl;
    else w?.close();
  }

  return (
    <Sheet title={`Result · ${order.name}`} onClose={onClose}>
      <p className="text-sm text-muted -mt-2">{order.patient?.name} · {order.patient?.code}</p>
      <div className="flex flex-col gap-2">
        {results.map((r, i) => {
          const flag = flagOf(r.value, r.low, r.high);
          return (
            <div key={i} className="flex items-end gap-2">
              <label className="flex-1 flex flex-col gap-1 text-xs font-semibold text-muted">
                {params.length ? r.name : "Name"}
                {params.length ? null : <input value={r.name} onChange={(e) => setResults(results.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={field} />}
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                Result {r.unit ? `(${r.unit})` : ""}
                <input value={r.value} onChange={(e) => setResults(results.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                  className={`${field} w-32 ${flag ? "ring-2 ring-[#dc2626] text-[#9b1c1c] font-bold" : ""}`} />
              </label>
              <div className="w-24 text-xs pb-3">
                <span className="text-muted">{rangeText(r)}</span> {flag && <b className="text-[#9b1c1c]">{flag}</b>}
              </div>
            </div>
          );
        })}
        {!params.length && (
          <button onClick={() => setResults([...results, { name: "", value: "", flag: "" }])} className="self-start text-xs font-bold underline text-muted">+ Another value</button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <label className={`${btnLine} cursor-pointer`}>
          <Paperclip size={15} aria-hidden /> {file ? "Replace report" : "Attach report photo or PDF"}
          <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {file && <button onClick={viewFile} className="text-sm font-bold underline flex items-center gap-1"><FileText size={14} aria-hidden /> View attached</button>}
      </div>
      <label className={labelCls}>Note<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={`${field} py-2`} maxLength={1000} /></label>
      <button disabled={busy} onClick={save} className={`${btnMain} min-h-12 rounded-full`}>{busy ? "Saving…" : `Save result · tell ${order.doctor?.name ?? "the doctor"}`}</button>
    </Sheet>
  );
}

function OrderSheet({ tests, onClose, onDone }: { tests: MenuItem[]; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const doctors = useDoctors(restaurant.id).doctors ?? [];
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [doctorId, setDoctorId] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!patient) return toast("Pick the patient.", "error");
    if (!picked.length) return toast("Pick at least one test.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("clinic_order_tests", { p_patient: patient.id, p_visit: null, p_doctor: doctorId || null, p_items: picked });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${picked.length} test${picked.length > 1 ? "s" : ""} ordered · added to bill #${(data as { bill_no: string }).bill_no}`);
    onDone();
  }
  return (
    <Sheet title="Order a test" onClose={onClose}>
      {!patient ? (
        <PatientPicker restaurantId={restaurant.id} onPick={setPatient} />
      ) : (
        <>
          <div className="flex items-center justify-between text-sm"><b>{patient.name} · {patient.code}</b><button onClick={() => setPatient(null)} className="text-xs underline text-muted">Change</button></div>
          {tests.length === 0 ? (
            <p className="text-sm text-muted">No tests yet. Open “Tests list” and mark your test services as tests.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tests.map((t) => {
                const on = picked.includes(t.id);
                return (
                  <button key={t.id} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== t.id) : [...picked, t.id])} className={`h-10 px-3.5 rounded-full text-sm font-bold ${on ? "bg-[#f97316] text-[#161616]" : "bg-sand"}`}>
                    {t.name} · {money(t.price)}
                  </button>
                );
              })}
            </div>
          )}
          <label className={labelCls}>Ordered by
            <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={field}>
              <option value="">No doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <button disabled={busy} onClick={save} className={`${btnMain} min-h-12 rounded-full`}>{busy ? "Ordering…" : "Order and add to bill"}</button>
        </>
      )}
    </Sheet>
  );
}

function TestsList({ lab }: { lab: ReturnType<typeof useLabTests> }) {
  const { can } = useStaff();
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const editable = can("lab") || can("settings");
  const others = lab.serviceItems.filter((i) => !lab.testItems.some((t) => t.id === i.id));
  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-line font-bold">Tests</div>
        {lab.testItems.length === 0 ? (
          <p className="p-4 text-sm text-muted">No tests yet. Pick a service below and mark it as a test.</p>
        ) : (
          <ul className="divide-y divide-line">
            {lab.testItems.map((i) => {
              const t = lab.tests[i.id];
              return (
                <li key={i.id} className="px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
                  <div className="flex-1 min-w-[180px]"><b>{i.name}</b><div className="text-xs text-muted">{money(i.price)} · {t?.where_done === "outside" ? `Outside lab${t.lab_name ? ` · ${t.lab_name}` : ""}` : "In clinic"}</div></div>
                  <div className="flex-[2_1_220px] text-xs text-muted">{t?.params.length ? t.params.map((p) => `${p.name}${p.unit ? ` (${p.unit})` : ""}${rangeText(p) ? ` ${rangeText(p)}` : ""}`).join(" · ") : "Free text result"}</div>
                  {editable && <button onClick={() => setEditing(i)} className={btnLine}>Edit</button>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {editable && others.length > 0 && (
        <section className={`${card} p-4`}>
          <div className="font-bold mb-2">Mark a service as a test</div>
          <div className="flex flex-wrap gap-1.5">
            {others.map((i) => <button key={i.id} onClick={() => setEditing(i)} className="h-9 px-3 rounded-full bg-sand text-sm font-semibold">+ {i.name}</button>)}
          </div>
          <p className="text-xs text-muted mt-2">To add a new test with its price, add a service in Items first.</p>
        </section>
      )}
      {editing && <TestSheet item={editing} current={lab.tests[editing.id]} onClose={() => setEditing(null)} onDone={() => { setEditing(null); lab.reload(); }} />}
    </div>
  );
}

function TestSheet({ item, current, onClose, onDone }: { item: MenuItem; current?: { params: LabParam[]; where_done: "clinic" | "outside"; lab_name: string }; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [params, setParams] = useState<{ name: string; unit: string; low: string; high: string }[]>(
    (current?.params ?? []).map((p) => ({ name: p.name, unit: p.unit, low: p.low == null ? "" : String(p.low), high: p.high == null ? "" : String(p.high) })),
  );
  const [where, setWhere] = useState<"clinic" | "outside">(current?.where_done ?? "clinic");
  const [labName, setLabName] = useState(current?.lab_name ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("lab_save_test", {
      p_item: item.id,
      p_params: params.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), unit: p.unit.trim(), low: p.low === "" ? null : Number(p.low), high: p.high === "" ? null : Number(p.high) })),
      p_where: where,
      p_lab: labName,
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${item.name} saved`);
    onDone();
  }
  return (
    <Sheet title={`Test · ${item.name}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {(["clinic", "outside"] as const).map((w) => (
          <button key={w} aria-pressed={where === w} onClick={() => setWhere(w)} className={`min-h-11 rounded-2xl text-sm font-bold ${where === w ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}>{w === "clinic" ? "Done in clinic" : "Sent to outside lab"}</button>
        ))}
      </div>
      {where === "outside" && <label className={labelCls}>Lab name<input value={labName} onChange={(e) => setLabName(e.target.value)} className={field} /></label>}
      <div className="text-sm font-semibold">Values to enter (leave empty for a free text result)</div>
      {params.map((p, i) => (
        <div key={i} className="grid grid-cols-[1fr_70px_60px_60px_36px] gap-1.5 items-center">
          <input aria-label="Name" placeholder="Name" value={p.name} onChange={(e) => setParams(params.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={field} />
          <input aria-label="Unit" placeholder="Unit" value={p.unit} onChange={(e) => setParams(params.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))} className={field} />
          <input aria-label="Low" placeholder="Low" inputMode="decimal" value={p.low} onChange={(e) => setParams(params.map((x, j) => (j === i ? { ...x, low: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className={field} />
          <input aria-label="High" placeholder="High" inputMode="decimal" value={p.high} onChange={(e) => setParams(params.map((x, j) => (j === i ? { ...x, high: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className={field} />
          <button aria-label="Remove" onClick={() => setParams(params.filter((_, j) => j !== i))} className="size-9 grid place-items-center rounded-lg hover:bg-sand"><Trash2 size={14} /></button>
        </div>
      ))}
      <button onClick={() => setParams([...params, { name: "", unit: "", low: "", high: "" }])} className="self-start text-sm font-bold underline">+ Add a value</button>
      <button disabled={busy} onClick={save} className={`${btnMain} min-h-12 rounded-full`}>{busy ? "Saving…" : "Save test"}</button>
    </Sheet>
  );
}
