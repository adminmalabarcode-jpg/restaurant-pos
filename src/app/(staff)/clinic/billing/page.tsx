"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Printer, Search, Trash2, UserRound } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { loc } from "@/lib/locale";
import { Page, PageHead, Pill, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";
import { PatientPicker } from "@/components/clinic/PatientPicker";
import { SettleDialog, type PaymentInput } from "@/components/pos/SettleDialog";
import { useDoctors, type PatientRow, type VisitRow } from "@/lib/clinic-data";
import type { MenuItem } from "@/lib/types";

type Kind = "consult" | "service" | "medicine" | "test";
type Line = { key: string; item: MenuItem; qty: number; kind: Kind; doctorId: string | null };
type BillRow = { id: string; bill_no: number; status: string; total: number; created_at: string; patient: { name: string; code: string } | null };

const isConsult = (i: MenuItem) => /consult/i.test(i.name);
const kindOf = (i: MenuItem): Kind => (isConsult(i) ? "consult" : (i.hsn ?? "").startsWith("30") || (i.hsn ?? "").startsWith("33") ? "medicine" : "service");
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};

export default function ClinicBillingPage() {
  return (
    <Suspense>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings, can } = useStaff();
  const { toast } = useNotify();
  const params = useSearchParams();
  const [tab, setTab] = useState<"new" | "today" | "unpaid">(() => (params.get("tab") === "unpaid" ? "unpaid" : "new"));
  const doctors = useDoctors(restaurant.id).doctors ?? [];
  const [items, setItems] = useState<MenuItem[]>([]);
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const [visit, setVisit] = useState<VisitRow | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [settle, setSettle] = useState<{ orderId: string; billNo: number; subtotal: number; taxSum: number; label: string } | null>(null);

  useEffect(() => {
    supabase
      .from("menu_items")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .eq("is_available", true)
      .order("name")
      .then(({ data }: { data: MenuItem[] | null }) => setItems((data ?? []).map((i) => ({ ...i, price: Number(i.price) }))));
  }, [supabase, restaurant.id]);

  // Patient and visit from the link (queue, consult, patient record), else picked here.
  useEffect(() => {
    const pid = params.get("patient");
    if (!pid) return;
    supabase.from("clinic_patients").select("*").eq("id", pid).maybeSingle().then(({ data }: { data: PatientRow | null }) => setPatient(data));
  }, [supabase, params]);

  useEffect(() => {
    if (!patient) return setVisit(null);
    const vid = params.get("visit");
    let q = supabase.from("clinic_visits").select("*").eq("patient_id", patient.id);
    q = vid ? q.eq("id", vid) : q.gte("created_at", startOfToday()).order("created_at", { ascending: false }).limit(1);
    q.then(({ data }: { data: VisitRow[] | null }) => setVisit(data?.[0] ?? null));
  }, [supabase, patient, params]);

  const doctorOf = useCallback((id: string | null) => doctors.find((d) => d.id === id) ?? null, [doctors]);

  // Is the consult free (paid consult with this doctor within the follow-up days)? The server decides again on save.
  const checkFree = useCallback(
    async (doctorId: string | null) => {
      if (!patient || !doctorId || free[doctorId] !== undefined) return;
      const { data } = await supabase.rpc("clinic_followup_free", { p_patient: patient.id, p_doctor: doctorId });
      setFree((f) => ({ ...f, [doctorId]: Boolean(data) }));
    },
    [supabase, patient, free],
  );

  function addItem(item: MenuItem, qty = 1, doctorId?: string | null) {
    const kind = kindOf(item);
    const doc = doctorId !== undefined ? doctorId : kind === "medicine" ? null : visit?.doctor_id ?? doctors[0]?.id ?? null;
    if (kind === "consult") checkFree(doc);
    setLines((ls) => {
      const same = ls.find((l) => l.item.id === item.id);
      if (same) return ls.map((l) => (l === same ? { ...l, qty: l.qty + qty } : l));
      return [...ls, { key: crypto.randomUUID(), item, qty, kind, doctorId: doc }];
    });
    setSearch("");
  }

  const consultItem = items.find((i) => i.name.trim().toLowerCase() === "consultation") ?? items.find(isConsult);
  const rxItems = useMemo(() => {
    if (!visit) return [] as { item: MenuItem; drug: string }[];
    return visit.rx
      .map((r) => ({ drug: r.drug, item: items.find((i) => i.name.toLowerCase() === r.drug.trim().toLowerCase()) ?? items.find((i) => r.drug.toLowerCase().startsWith(i.name.split(" ")[0].toLowerCase()) && kindOf(i) === "medicine") }))
      .filter((x): x is { item: MenuItem; drug: string } => !!x.item);
  }, [visit, items]);

  const rateOf = (l: Line) => {
    if (l.kind === "consult") {
      const d = doctorOf(l.doctorId);
      if (l.doctorId && free[l.doctorId]) return 0;
      return d ? Number(d.fee) : Number(l.item.price);
    }
    return Number(l.item.price);
  };
  const gstOf = (l: Line) => (l.item.tax_rate === null || l.item.tax_rate === undefined ? Number(settings.gst_rate) : Number(l.item.tax_rate));
  const t = useMemo(() => {
    let exempt = 0, taxable = 0, tax = 0;
    for (const l of lines) {
      const amt = Math.round(rateOf(l) * l.qty * 100) / 100;
      if (gstOf(l) === 0) exempt += amt;
      else {
        taxable += amt;
        tax += (amt * gstOf(l)) / 100;
      }
    }
    tax = Math.round(tax * 100) / 100;
    return { exempt, taxable, tax, total: Math.round((exempt + taxable + tax) * 100) / 100 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, free, doctors, settings.gst_rate]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return items.filter((i) => i.name.toLowerCase().includes(q) || (i.hsn ?? "").startsWith(q)).slice(0, 8);
  }, [items, search]);

  /** Open the payment screen for a saved bill. */
  async function openPay(orderId: string, billNo: number) {
    const [{ data: o }, { data: its }] = await Promise.all([
      supabase.from("orders").select("subtotal, total").eq("id", orderId).single(),
      supabase.from("order_items").select("line_total, tax_rate").eq("order_id", orderId),
    ]);
    const rows = (its ?? []) as { line_total: number; tax_rate: number }[];
    const rates = Array.from(new Set(rows.map((x) => Number(x.tax_rate)).filter((x) => x > 0)));
    if (Number((o as { total: number } | null)?.total ?? 0) === 0) {
      const { error: e } = await supabase.rpc("settle_order", { p_order_id: orderId, p_payments: [], p_discount: 0, p_benefits: null });
      if (e) return toast(errorText(e), "error");
      toast(`Bill #${billNo} closed · free follow-up`);
      reset();
      return;
    }
    setSettle({
      orderId,
      billNo,
      subtotal: Number((o as { subtotal: number }).subtotal),
      taxSum: rows.reduce((s, x) => s + Number(x.line_total) * Number(x.tax_rate), 0),
      label: rates.length === 1 ? `${loc().taxName} (${rates[0]}%)` : loc().taxName,
    });
  }

  async function save(pay: boolean) {
    if (!patient) return toast("Pick a patient.", "error");
    if (lines.length === 0) return toast("Add at least one line.", "error");
    if (lines.some((l) => l.kind === "consult" && !l.doctorId)) return toast("Pick the doctor for the consultation.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("clinic_save_bill", {
      p_restaurant: restaurant.id,
      p_order_id: null,
      p_patient: patient.id,
      p_visit: visit?.id ?? null,
      p_lines: lines.map((l) => ({ menu_item_id: l.item.id, qty: l.qty, kind: l.kind, doctor_id: l.doctorId })),
    });
    if (error) {
      setBusy(false);
      return toast(errorText(error), "error");
    }
    const r = data as { order_id: string; bill_no: number; free_followup: boolean };
    setBusy(false);
    if (!pay) {
      toast(`Bill #${r.bill_no} saved unpaid. It is under Unpaid.`);
      reset();
      return;
    }
    await openPay(r.order_id, r.bill_no);
  }

  async function confirmSettle(payments: PaymentInput[], discount: number) {
    if (!settle) return;
    const { error } = await supabase.rpc("settle_order", { p_order_id: settle.orderId, p_payments: payments, p_discount: discount, p_benefits: null });
    if (error) throw new Error(errorText(error));
    if (settings.auto_print_bill) window.open(`/print/bill/${settle.orderId}?auto=1`, "_blank");
    toast(`Bill #${settle.billNo} paid`);
    setSettle(null);
    reset();
  }

  function reset() {
    setLines([]);
    setFree({});
    setPatient(null);
    setVisit(null);
    router.replace("/clinic/billing");
  }

  if (!can("billing")) {
    return (
      <Page>
        <PageHead title="Billing" sub="You do not have permission to make bills." />
      </Page>
    );
  }

  return (
    <Page wide>
      <PageHead title={tab === "new" ? "New bill" : tab === "today" ? "Today's bills" : "Unpaid bills"} sub="Opens from the queue after the consult, from the patient's record, or here by searching the patient.">
        {patient && <Link href={`/clinic/patients/${patient.id}`} className={btnLine}>Patient record</Link>}
      </PageHead>
      <Tabs value={tab} onChange={setTab} label="Billing" items={[["new", "New bill"], ["today", "Today's bills"], ["unpaid", "Unpaid"]]} />

      {tab !== "new" ? (
        <BillList unpaidOnly={tab === "unpaid"} onPay={openPay} />
      ) : !patient ? (
        <section className={`${card} p-4 md:p-5 max-w-xl`}>
          <h2 className="font-bold mb-2">Who is the bill for?</h2>
          <PatientPicker restaurantId={restaurant.id} onPick={setPatient} />
        </section>
      ) : (
        <div className="flex flex-wrap gap-4 items-start">
          <aside className={`${card} p-4 flex-[1_1_280px] max-w-sm flex flex-col gap-3`}>
            <div className="flex items-center gap-3">
              <span className="size-11 rounded-full bg-[#fff1e6] text-[#c2410c] grid place-items-center" aria-hidden><UserRound size={20} /></span>
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate">{patient.name}</div>
                <div className="text-xs text-muted">{patient.code}{patient.phone ? ` · ${patient.phone}` : ""}</div>
              </div>
              <button onClick={reset} className="text-xs font-bold underline text-muted">Change</button>
            </div>
            {visit ? (
              <div className="rounded-2xl bg-sand px-3.5 py-3 text-sm">
                <div className="font-bold">Today&apos;s visit</div>
                <div className="text-muted">{doctorOf(visit.doctor_id)?.name ?? "No doctor"}</div>
                {visit.complaint && <div className="mt-1">{visit.complaint}{visit.diagnosis.length ? ` · ${visit.diagnosis.join(", ")}` : ""}</div>}
                {visit.rx.length > 0 && <div className="text-muted">Rx: {visit.rx.length} medicine{visit.rx.length > 1 ? "s" : ""}</div>}
              </div>
            ) : (
              <p className="text-xs text-muted">No consult saved today. Add lines by searching.</p>
            )}
            <div className="text-[11px] font-extrabold tracking-wider text-muted">TAP TO ADD</div>
            <div className="flex flex-wrap gap-1.5">
              {consultItem && (
                <button onClick={() => addItem(consultItem, 1, visit?.doctor_id ?? doctors[0]?.id ?? null)} className="h-9 px-3 rounded-full bg-[#161616] text-white text-xs font-bold">
                  + Consultation
                </button>
              )}
              {rxItems.map((r) => (
                <button key={r.item.id} onClick={() => addItem(r.item, 1, null)} className="h-9 px-3 rounded-full bg-sand text-xs font-bold">
                  + {r.item.name}
                </button>
              ))}
            </div>
            {lines.some((l) => l.kind === "consult" && l.doctorId && free[l.doctorId]) && (
              <p className="rounded-xl bg-[#ecfdf3] text-[#166534] px-3 py-2 text-xs font-semibold">
                Follow-up is free: a paid consult with this doctor was within their follow-up days.
              </p>
            )}
          </aside>

          <section className={`${card} p-4 md:p-5 flex-[999_1_520px] min-w-0 flex flex-col gap-3`}>
            <div className="relative">
              <label className="flex items-center gap-2 min-h-12 px-4 rounded-full bg-sand">
                <Search size={16} className="text-muted" aria-hidden />
                <span className="sr-only">Add a line</span>
                <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && matches[0]) addItem(matches[0]); }}
                  placeholder="Add a service, procedure, test or medicine" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
              </label>
              {search.trim() && (
                <ul className="absolute z-10 left-0 right-0 mt-1 bg-white rounded-2xl shadow-xl border border-line overflow-hidden">
                  {matches.length === 0 ? (
                    <li className="px-4 py-3 text-sm text-muted">Not in your list. Add it in Items first (with its SAC/HSN and GST).</li>
                  ) : (
                    matches.map((i) => (
                      <li key={i.id}>
                        <button onClick={() => addItem(i)} className="w-full text-left px-4 py-3 hover:bg-sand flex justify-between gap-3">
                          <span className="font-semibold">{i.name}</span>
                          <span className="text-xs text-muted">{money(Number(i.price))} · {Number(i.tax_rate ?? 0) ? `${i.tax_rate}%` : "Exempt"}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
            {lines.length === 0 ? (
              <p className="text-sm text-muted py-6 text-center">Add the consultation, procedures, tests and medicines.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th scope="col" className="py-2">Item</th><th scope="col">SAC / HSN</th><th scope="col" className="text-right">Qty</th><th scope="col" className="text-right">Rate</th><th scope="col">GST</th><th scope="col" className="text-right">Amount</th><th scope="col" />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => {
                      const rate = rateOf(l);
                      return (
                        <tr key={l.key} className="border-t border-line align-top">
                          <td className="py-2.5 pr-2">
                            <div className="font-semibold">{l.item.name}</div>
                            {l.kind !== "medicine" && doctors.length > 0 && (
                              <select aria-label={`Doctor for ${l.item.name}`} value={l.doctorId ?? ""} onChange={(e) => { const v = e.target.value || null; setLines(lines.map((x) => (x.key === l.key ? { ...x, doctorId: v } : x))); if (l.kind === "consult") checkFree(v); }}
                                className="mt-1 text-xs rounded-lg border border-line px-1.5 py-1 bg-white">
                                <option value="">No doctor</option>
                                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                              </select>
                            )}
                          </td>
                          <td className="py-2.5 text-muted">{l.item.hsn ?? ""}</td>
                          <td className="py-2.5 text-right">
                            <input aria-label={`Quantity of ${l.item.name}`} inputMode="numeric" value={l.qty} onChange={(e) => setLines(lines.map((x) => (x.key === l.key ? { ...x, qty: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) } : x)))}
                              className="w-14 min-h-9 rounded-lg border border-line text-right px-2" />
                          </td>
                          <td className="py-2.5 text-right">{l.kind === "consult" && rate === 0 ? <span className="text-[#166534] font-bold">Free</span> : money(rate)}</td>
                          <td className="py-2.5"><Pill>{gstOf(l) ? `${gstOf(l)}%` : "Exempt"}</Pill></td>
                          <td className="py-2.5 text-right font-bold">{money(Math.round(rate * l.qty * 100) / 100)}</td>
                          <td className="py-2 text-right"><button aria-label={`Remove ${l.item.name}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} className="size-9 grid place-items-center rounded-lg hover:bg-sand text-muted"><Trash2 size={15} /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-muted">Each line keeps its doctor, for doctor-wise collection and share in Reports. Medicine batch and stock come with the Pharmacy step.</p>
          </section>

          <aside className={`${card} p-4 md:p-5 flex-[1_1_300px] max-w-sm flex flex-col gap-2 text-sm`}>
            <Row k="Exempt services" v={money(t.exempt)} />
            <Row k="Taxable" v={money(t.taxable)} />
            <Row k={loc().taxName} v={money(t.tax)} />
            <div className="h-px bg-line my-1" />
            <div className="flex items-baseline justify-between"><span className="font-bold">Total</span><span className="font-display text-3xl font-extrabold">{money(t.total)}</span></div>
            <p className="text-xs text-muted">Discount and the payment method are chosen on the next screen.</p>
            <button disabled={busy || lines.length === 0} onClick={() => save(true)} className={`${btnMain} min-h-12 rounded-full`}>{busy ? "Saving…" : t.total === 0 && lines.length ? "Close bill (free)" : `Take ${money(t.total)}`}</button>
            <button disabled={busy || lines.length === 0} onClick={() => save(false)} className={`${btnLine} min-h-11 rounded-full`}>Save unpaid (pay later)</button>
          </aside>
        </div>
      )}

      {settle && (
        <SettleDialog
          title={`Bill #${settle.billNo}${patient ? ` · ${patient.name}` : ""}`}
          orderId={settle.orderId}
          serverMath
          subtotal={settle.subtotal}
          deliveryFee={0}
          taxSum={settle.taxSum}
          gstLabel={settle.label}
          allowDiscount={can("discount")}
          onClose={() => { setSettle(null); toast("The bill is saved unpaid. Take payment from Unpaid.", "info"); reset(); }}
          onConfirm={confirmSettle}
        />
      )}
    </Page>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="text-muted">{k}</span><span>{v}</span></div>;
}

function BillList({ unpaidOnly, onPay }: { unpaidOnly: boolean; onPay: (id: string, no: number) => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [rows, setRows] = useState<BillRow[] | null>(null);
  useEffect(() => {
    let q = supabase.from("orders").select("id, bill_no, status, total, created_at, patient:clinic_patients(name, code)").eq("restaurant_id", restaurant.id).not("patient_id", "is", null);
    q = unpaidOnly ? q.eq("status", "open") : q.gte("created_at", startOfToday());
    q.order("created_at", { ascending: false }).limit(200).then(({ data }: { data: unknown }) => setRows((data ?? []) as BillRow[]));
  }, [supabase, restaurant.id, unpaidOnly]);
  if (!rows) return <p className="text-muted text-sm">Loading…</p>;
  if (!rows.length) return <p className={`${card} p-6 text-muted text-sm`}>{unpaidOnly ? "No unpaid bills." : "No clinic bills yet today."}</p>;
  const sum = rows.filter((r) => r.status === "settled").reduce((s, r) => s + Number(r.total), 0);
  return (
    <section className={`${card} overflow-hidden`}>
      {!unpaidOnly && <div className="px-4 py-3 text-sm border-b border-line"><b>{money(sum)}</b> collected · {rows.length} bills</div>}
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="px-4 py-3 flex items-center gap-3 text-sm">
            <span className="w-16 font-bold">#{r.bill_no}</span>
            <span className="flex-1 min-w-0 truncate">{r.patient?.name ?? "Patient"} <span className="text-muted">· {r.patient?.code}</span></span>
            <Pill cls={r.status === "settled" ? "bg-[#ecfdf3] text-[#166534]" : r.status === "open" ? "bg-[#fff1e6] text-[#c2410c]" : "bg-sand text-muted"}>{r.status === "settled" ? "Paid" : r.status === "open" ? "Unpaid" : r.status}</Pill>
            <span className="w-24 text-right font-bold">{money(Number(r.total))}</span>
            {r.status === "open" ? (
              <button onClick={() => onPay(r.id, r.bill_no)} className={btnLine}>Take payment</button>
            ) : (
              <a href={`/print/bill/${r.id}`} target="_blank" rel="noreferrer" aria-label={`Print bill ${r.bill_no}`} className="size-10 grid place-items-center rounded-full hover:bg-sand"><Printer size={16} /></a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
